import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useContainer } from '../context/ContainerContext';
import { useCredentials } from './useCredentials';
import { toast } from '@/components/ui';
import {
  hasImportedTranscriptProfile,
  isDemoModeActive,
  isValidCourseName,
  preferShiftCompatible,
  resolveCourseIdFromCatalog,
  resolveCurriculumByAdmissionYear,
  shiftFamilyFromSigaaToken,
} from '@/core';
import type {
  StudentAcademicProfile,
  FlowchartData,
  CurriculumStructure,
  IGradeRepository,
} from '@/core';

const myCourseListeners = new Set<() => void>();

export function notifyMyCourseListeners() {
  myCourseListeners.forEach((fn) => fn());
}

/** Resolve o course_id no catálogo com desambiguação de turno. */
export async function resolveCourseIdForProfile(
  profile: StudentAcademicProfile,
  gradeRepo: IGradeRepository,
): Promise<string | null> {
  if (!profile.courseName) return null;
  try {
    const catalog = (await gradeRepo.getCoursesCatalog?.()) || [];
    return resolveCourseIdFromCatalog(catalog, profile.courseName, profile.shift);
  } catch (e) {
    console.warn('[useMyCourse] Não foi possível resolver o curso no catálogo:', e);
    return null;
  }
}

let cachedCurricula: CurriculumStructure[] | null = null;
let cachedCurriculaScope: string | null = null;
let cachedProfile: StudentAcademicProfile | null | undefined;
let cachedSelectedCurriculum: CurriculumStructure | null = null;
let myCourseCacheGeneration = 0;

export function getMyCourseCacheGeneration(): number {
  return myCourseCacheGeneration;
}

export function resetMyCourseCache() {
  cachedProfile = null;
  cachedCurricula = null;
  cachedCurriculaScope = null;
  cachedSelectedCurriculum = null;
  myCourseCacheGeneration += 1;
  notifyMyCourseListeners();
}

export function useMyCourse() {
  const { useCases, repos } = useContainer();
  const { allCredentials } = useCredentials();

  const [profile, setProfile] = useState<StudentAcademicProfile | null>(() => cachedProfile ?? null);
  const [allCurricula, setAllCurricula] = useState<CurriculumStructure[]>(() => cachedCurricula ?? []);
  const [selectedCurriculum, setSelectedCurriculum] = useState<CurriculumStructure | null>(
    () => cachedSelectedCurriculum,
  );
  const [isLoading, setIsLoading] = useState<boolean>(() => cachedProfile === undefined);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadData = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    try {
      const currentProfile = await useCases.manageAcademicProfile.getProfile();
      if (!mountedRef.current || requestId !== requestIdRef.current) return;

      // Baixa matrizes específicas do curso quando logado
      let curricula: CurriculumStructure[] = [];
      let curriculaScope: string | null = null;
      if (currentProfile) {
        const courseId = await resolveCourseIdForProfile(currentProfile, repos.gradeRepo);
        if (courseId) {
          if (cachedCurricula && cachedCurriculaScope === courseId) {
            curricula = cachedCurricula;
            curriculaScope = courseId;
          } else {
            curricula = await useCases.manageAcademicProfile.getCurriculaForCourse(courseId);
            curriculaScope = curricula.length > 0 ? courseId : null;
          }
        }
      }
      if (curricula.length === 0 && (currentProfile?.curriculumId || currentProfile?.curriculumCode)) {
        const direct = await useCases.manageAcademicProfile.findCurriculumByIdOrCode(
          currentProfile.curriculumId,
          currentProfile.curriculumCode,
        );
        if (direct) {
          curricula = [direct];
          curriculaScope = `DIRECT:${direct.id}`;
        }
      }
      if (curricula.length === 0) {
        curricula =
          cachedCurriculaScope === 'ALL' && cachedCurricula
            ? cachedCurricula
            : await useCases.manageAcademicProfile.listCurriculumSummaries();
        curriculaScope = 'ALL';
      }

      // Fallback: busca apenas matrizes do prefixo no Rust (~20 KB vs ~26 MB)
      const curriculumPrefix = currentProfile?.curriculumCode?.match(/^(\d{3,5})\//)?.[1];
      if (
        curriculaScope !== 'ALL' &&
        curriculumPrefix &&
        curricula.length > 0 &&
        !curricula.some((c) => c.code.startsWith(curriculumPrefix))
      ) {
        try {
          const prefixMatches = await useCases.manageAcademicProfile.findCurriculaByPrefix(
            curriculumPrefix,
          );
          if (prefixMatches.length > 0) {
            curricula = prefixMatches;
            curriculaScope = `PREFIX:${curriculumPrefix}`;
          }
        } catch (e) {
          console.warn('[useMyCourse] Auto-cura por prefixo falhou:', e);
        }
      }

      cachedCurricula = curricula;
      cachedCurriculaScope = curriculaScope;
      cachedProfile = currentProfile;
      if (!mountedRef.current || requestId !== requestIdRef.current) return;
      setAllCurricula(curricula);

      if (currentProfile && curricula.length > 0) {
        let healed = false;

        // Auto-migração: garante nativeCurriculumCode para perfis oficiais sincronizados
        if (currentProfile.matricula && !currentProfile.nativeCurriculumCode) {
          if (!currentProfile.userSelectedCurriculumCode) {
            currentProfile.nativeCurriculumCode = currentProfile.curriculumCode;
            currentProfile.nativeCourseName = currentProfile.courseName;
            currentProfile.nativeCurriculumId = currentProfile.curriculumId;
            healed = true;
          }
        }

        // Recupera nomes oficiais para disciplinas sem nome
        const missingNameItems = currentProfile.completedDisciplines.filter(
          (cd) => !cd.name || cd.name === cd.code,
        );

        if (missingNameItems.length > 0) {
          const { sharedDisciplineNameMap } = await import(
            '@/core/infrastructure/in-memory-academic-profile.repo'
          );

          for (const cd of missingNameItems) {
            const cachedName = sharedDisciplineNameMap.get(cd.code);
            if (cachedName) {
              cd.name = cachedName;
              healed = true;
            }
          }

          const stillUnresolved = new Set(
            currentProfile.completedDisciplines
              .filter((cd) => !cd.name || cd.name === cd.code)
              .map((cd) => cd.code),
          );

          if (stillUnresolved.size > 0) {
            const catalogNameMap = new Map<string, string>();
            for (const c of curricula) {
              for (const list of [
                c.mandatoryDisciplines,
                c.electiveDisciplines,
                c.complementaryDisciplines,
              ]) {
                if (!list) continue;
                for (const d of list) {
                  if (d.code && d.name && stillUnresolved.has(d.code)) {
                    catalogNameMap.set(d.code, d.name);
                    stillUnresolved.delete(d.code);
                    if (stillUnresolved.size === 0) break;
                  }
                }
                if (stillUnresolved.size === 0) break;
              }
              if (stillUnresolved.size === 0) break;
            }

            for (const cd of currentProfile.completedDisciplines) {
              if (!cd.name || cd.name === cd.code) {
                const realName = catalogNameMap.get(cd.code);
                if (realName) {
                  cd.name = realName;
                  healed = true;
                }
              }
            }
          }
        }

        const stillMissingCodes = currentProfile.completedDisciplines
          .filter((cd) => !cd.name || cd.name === cd.code)
          .map((cd) => cd.code);
        if (stillMissingCodes.length > 0) {
          try {
            const resolvedMap =
              await useCases.manageAcademicProfile.resolveDisciplineNames(stillMissingCodes);
            for (const cd of currentProfile.completedDisciplines) {
              if (!cd.name || cd.name === cd.code) {
                const realName =
                  resolvedMap[cd.code.toUpperCase()] ?? resolvedMap[cd.code];
                if (realName) {
                  cd.name = realName;
                  healed = true;
                }
              }
            }
          } catch {}
        }

        if (healed) {
          await useCases.manageAcademicProfile.saveProfile(currentProfile);
          if (!mountedRef.current || requestId !== requestIdRef.current) return;
        }

        setProfile(currentProfile);

        // Resolução de matriz com prioridade para seleção manual
        let matched: CurriculumStructure | undefined;

        if (currentProfile.userSelectedCurriculumCode) {
          matched = curricula.find(
            (c) =>
              c.code === currentProfile.userSelectedCurriculumCode ||
              (currentProfile.userSelectedCurriculumId && c.id === currentProfile.userSelectedCurriculumId)
          );
        }

        if (!matched) {
          if (currentProfile.curriculumCode) {
            matched = curricula.find((c) => c.code === currentProfile.curriculumCode);
          }

          if (matched && currentProfile.chTotalCurriculo) {
            const prefix = currentProfile.curriculumCode!.split('/')[0];
            const byHours = curricula.find(
              (c) => c.code.startsWith(`${prefix}/`) && c.totalHours === currentProfile.chTotalCurriculo,
            );
            if (byHours && matched.totalHours !== currentProfile.chTotalCurriculo) {
              matched = byHours;
            }
          }

          if (!matched && currentProfile.curriculumCode) {
            const prefix = currentProfile.curriculumCode.split('/')[0];
            const candidates = preferShiftCompatible(
              curricula.filter((c) => c.code.startsWith(`${prefix}/`) || c.code.startsWith(prefix)),
              shiftFamilyFromSigaaToken(currentProfile.shift)
            );

            if (currentProfile.chTotalCurriculo) {
              matched = candidates.find((c) => c.totalHours === currentProfile.chTotalCurriculo);
            }

            if (!matched && currentProfile.admissionYear) {
              matched = resolveCurriculumByAdmissionYear(candidates, currentProfile.admissionYear);
            }

            if (!matched) {
              matched =
                candidates.find((c) => c.status === 'Ativa') ||
                candidates[0];
            }
          }

          if (!matched && currentProfile.courseName) {
            const normCourse = currentProfile.courseName.toUpperCase().trim();
            const byName = preferShiftCompatible(
              curricula.filter((c) => c.courseName.toUpperCase().includes(normCourse)),
              shiftFamilyFromSigaaToken(currentProfile.shift)
            );
            if (currentProfile.chTotalCurriculo) {
              matched = byName.find((c) => c.totalHours === currentProfile.chTotalCurriculo);
            }
            if (!matched && currentProfile.admissionYear) {
              matched = resolveCurriculumByAdmissionYear(byName, currentProfile.admissionYear);
            }
            if (!matched) {
              matched = byName.find((c) => c.status === 'Ativa') || byName[0];
            }
          }
        }

        let finalSelected = matched || curricula[0];
        if (
          finalSelected &&
          (finalSelected.isSummaryOnly || finalSelected.mandatoryDisciplines.length === 0)
        ) {
          const hydrated = await useCases.manageAcademicProfile.findCurriculumByIdOrCode(
            finalSelected.id,
            finalSelected.code,
          );
          if (hydrated) {
            finalSelected = hydrated;
          }
        }
        if (
          finalSelected &&
          isValidCourseName(finalSelected.courseName) &&
          (!currentProfile.curriculumCode || finalSelected.code === currentProfile.curriculumCode)
        ) {
          let healedCourseName = false;
          if (!isValidCourseName(currentProfile.courseName)) {
            currentProfile.courseName = finalSelected.courseName;
            healedCourseName = true;
          }
          if (
            currentProfile.nativeCourseName &&
            !isValidCourseName(currentProfile.nativeCourseName)
          ) {
            currentProfile.nativeCourseName = finalSelected.courseName;
            healedCourseName = true;
          }
          if (healedCourseName) {
            await useCases.manageAcademicProfile.saveProfile(currentProfile);
            if (!mountedRef.current || requestId !== requestIdRef.current) return;
            cachedProfile = currentProfile;
            setProfile(currentProfile);
          }
        }
        cachedSelectedCurriculum = finalSelected;
        if (!mountedRef.current || requestId !== requestIdRef.current) return;
        setSelectedCurriculum(cachedSelectedCurriculum);
      } else {
        if (!mountedRef.current || requestId !== requestIdRef.current) return;
        setProfile(currentProfile);
        cachedSelectedCurriculum = null;
        setSelectedCurriculum(null);
      }
    } catch (e) {
      if (!mountedRef.current || requestId !== requestIdRef.current) return;
      console.error('[useMyCourse] Erro ao carregar dados:', e);
      toast.add({
        title: 'Erro ao carregar dados',
        description: 'Não foi possível carregar a matriz curricular.',
        type: 'error',
      });
    } finally {
      if (mountedRef.current && requestId === requestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, [useCases, repos]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadData();
    });

    const listener = () => {
      void loadData();
    };
    myCourseListeners.add(listener);

    return () => {
      active = false;
      myCourseListeners.delete(listener);
    };
  }, [loadData]);

  const activeCurriculum = useMemo(() => {
    if (profile?.customCurriculum) {
      return profile.customCurriculum;
    }
    return selectedCurriculum;
  }, [profile?.customCurriculum, selectedCurriculum]);

  const flowchartData: FlowchartData | null = useMemo(() => {
    if (!activeCurriculum || !profile) return null;
    return useCases.getFlowchart.execute(activeCurriculum, profile, allCurricula);
  }, [activeCurriculum, profile, allCurricula, useCases]);

  const disciplineNames: Map<string, string> = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of allCurricula) {
      for (const d of [
        ...(c.mandatoryDisciplines || []),
        ...(c.electiveDisciplines || []),
        ...(c.complementaryDisciplines || []),
      ]) {
        if (!map.has(d.code)) map.set(d.code, d.name);
      }
    }
    if (activeCurriculum) {
      for (const d of [
        ...(activeCurriculum.mandatoryDisciplines || []),
        ...(activeCurriculum.electiveDisciplines || []),
        ...(activeCurriculum.complementaryDisciplines || []),
      ]) {
        map.set(d.code, d.name);
      }
    }
    for (const d of profile?.completedDisciplines || []) {
      if (d.name && d.name !== d.code) map.set(d.code, d.name);
    }
    return map;
  }, [allCurricula, activeCurriculum, profile]);

  const toggleDiscipline = useCallback(async (code: string, isEffectivelyCompleted?: boolean) => {
    try {
      const updated = await useCases.manageAcademicProfile.toggleDiscipline(code, isEffectivelyCompleted);
      cachedProfile = updated;
      setProfile(updated);
      notifyMyCourseListeners();
      toast.add({
        title: 'Disciplina atualizada',
        description: `Status de ${code} atualizado no seu fluxograma.`,
        type: 'info',
        timeout: 2500,
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erro ao alternar disciplina';
      toast.add({
        title: 'Erro',
        description: msg,
        type: 'error',
      });
    }
  }, [useCases]);

  const resetOverrides = useCallback(async () => {
    try {
      const updated = await useCases.manageAcademicProfile.resetManualOverrides();
      cachedProfile = updated;
      setProfile(updated);
      notifyMyCourseListeners();
      toast.add({
        title: 'Marcações redefinidas',
        description: 'Todas as marcações manuais foram desfeitas.',
        type: 'success',
      });
    } catch {
      toast.add({
        title: 'Erro ao redefinir',
        description: 'Não foi possível redefinir as marcações.',
        type: 'error',
      });
    }
  }, [useCases]);

  const syncSigaa = useCallback(async () => {
    const creds = allCredentials.sigaa;
    if (!creds || !creds.matricula || !creds.senha) {
      toast.add({
        title: 'Credenciais do SIGAA não configuradas',
        description: 'Configure sua matrícula e senha nas Configurações para sincronizar.',
        type: 'warning',
      });
      return;
    }

    setIsSyncing(true);
    try {
      const res = await useCases.manageAcademicProfile.syncWithSigaa(creds);
      cachedProfile = res.profile;
      setProfile(res.profile);
      if (res.matchedCurriculum) {
        cachedSelectedCurriculum = res.matchedCurriculum || null;
        setSelectedCurriculum(cachedSelectedCurriculum);
      }
      notifyMyCourseListeners();
      if (res.historyPdfMissing) {
        toast.add({
          title: res.historyBlockedByProcessing
            ? 'Histórico em pausa no SIGAA'
            : 'Histórico parcialmente sincronizado',
          description: res.historyBlockedByProcessing
            ? 'O SIGAA bloqueou a emissão do histórico durante o processamento das matrículas. Seus dados salvos foram mantidos.'
            : 'A emissão de histórico está fora do ar no SIGAA no momento. Os dados básicos foram atualizados, mas o restante só carrega quando o SIGAA voltar a emitir o PDF.',
          type: 'warning',
          timeout: 7000,
        });
      } else {
        toast.add({
          title: 'Histórico sincronizado com sucesso!',
          description: `${res.profile.courseName} (${res.profile.completedDisciplines.length} disciplinas identificadas).`,
          type: 'success',
          timeout: 5000,
        });
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Falha na conexão com o SIGAA';
      toast.add({
        title: 'Falha ao sincronizar histórico',
        description: msg,
        type: 'error',
        timeout: 6000,
      });
    } finally {
      setIsSyncing(false);
    }
  }, [allCredentials.sigaa, useCases]);

  const selectCurriculum = useCallback(async (curr: CurriculumStructure) => {
    try {
      // Se veio de `listCurriculumSummaries` (~65 KB), hidrata apenas a matriz escolhida (~150 KB)
      let fullCurr = curr;
      if (curr.isSummaryOnly || curr.mandatoryDisciplines.length === 0) {
        const fetched = await useCases.manageAcademicProfile.findCurriculumByIdOrCode(
          curr.id,
          curr.code,
        );
        if (fetched) {
          fullCurr = fetched;
        }
      }
      const updated = await useCases.manageAcademicProfile.setCurriculum(fullCurr);
      cachedProfile = updated;
      setProfile(updated);
      cachedSelectedCurriculum = fullCurr;
      setSelectedCurriculum(fullCurr);
      notifyMyCourseListeners();
      toast.add({
        title: 'Matriz Curricular alterada',
        description: `${fullCurr.courseName} (${fullCurr.code})`,
        type: 'info',
      });
    } catch {
      toast.add({
        title: 'Erro ao alterar matriz',
        description: 'Não foi possível selecionar esta matriz.',
        type: 'error',
      });
    }
  }, [useCases]);

  const saveCustomCurriculum = useCallback(async (curr: CurriculumStructure): Promise<boolean> => {
    try {
      const updated = await useCases.manageAcademicProfile.saveCustomCurriculum(curr);
      cachedProfile = updated;
      setProfile(updated);
      notifyMyCourseListeners();
      toast.add({
        title: 'Currículo salvo',
        description: 'A matriz personalizada já está em vigor.',
        type: 'success',
      });
      return true;
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erro ao salvar currículo';
      toast.add({
        title: 'Não foi possível salvar',
        description: msg,
        type: 'error',
      });
      return false;
    }
  }, [useCases]);

  const resetCustomCurriculum = useCallback(async () => {
    try {
      const updated = await useCases.manageAcademicProfile.resetCustomCurriculum();
      cachedProfile = updated;
      setProfile(updated);
      notifyMyCourseListeners();
      toast.add({
        title: 'Currículo restaurado',
        description: 'Seu currículo foi restaurado para a matriz original da UnB.',
        type: 'info',
      });
    } catch {
      toast.add({
        title: 'Erro ao restaurar',
        description: 'Não foi possível restaurar a matriz original.',
        type: 'error',
      });
    }
  }, [useCases]);

  const updateIntegralizationPercentage = useCallback(async (percentual?: number): Promise<boolean> => {
    try {
      const updated = await useCases.manageAcademicProfile.updateIntegralizationPercentage(percentual);
      cachedProfile = updated;
      setProfile(updated);
      notifyMyCourseListeners();
      const formatted = updated.percentualIntegralizado
        ?.toFixed(1)
        .replace('.0', '')
        .replace('.', ',');
      toast.add({
        title: percentual === undefined ? 'Integralização restaurada' : 'Integralização atualizada',
        description:
          percentual === undefined
            ? 'O percentual voltou a ser estimado automaticamente pelo histórico.'
            : `Integralização total definida em ${formatted}%.`,
        type: 'success',
        timeout: 3000,
      });
      return true;
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Não foi possível salvar a integralização.';
      toast.add({
        title: 'Erro ao salvar',
        description: msg,
        type: 'error',
      });
      return false;
    }
  }, [useCases]);

  const isConnectedWithTranscript = useMemo(() => {
    if (allCredentials.sigaa || isDemoModeActive()) return false;
    return hasImportedTranscriptProfile(profile);
  }, [allCredentials.sigaa, profile]);

  const loadAllCurricula = useCallback(async (): Promise<CurriculumStructure[]> => {
    try {
      const summaries = await useCases.manageAcademicProfile.listCurriculumSummaries();
      if (summaries.length > 0) {
        cachedCurricula = summaries;
        cachedCurriculaScope = 'ALL';
        setAllCurricula(summaries);
        return summaries;
      }
    } catch (e) {
      console.warn('[useMyCourse] Falha ao carregar catálogo completo de matrizes:', e);
    }
    return allCurricula;
  }, [useCases, allCurricula]);

  const resetToNativeCurriculum = useCallback(async () => {
    const nativeCode = profile?.nativeCurriculumCode || profile?.curriculumCode;
    const nativeCourse = profile?.nativeCourseName || profile?.courseName;
    if (!nativeCode) return;
    try {
      let native = allCurricula.find((c) => c.code === nativeCode);
      if (!native && nativeCourse) {
        const norm = (s: string) =>
          s.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        const normCourse = norm(nativeCourse);
        native = allCurricula.find(
          (c) =>
            norm(c.courseName) === normCourse &&
            c.code.startsWith(nativeCode.split('/')[0])
        );
      }
      if (!native || native.isSummaryOnly || native.mandatoryDisciplines.length === 0) {
        const fetched = await useCases.manageAcademicProfile.findCurriculumByIdOrCode(
          native?.id || profile?.nativeCurriculumId,
          nativeCode,
        );
        if (fetched) {
          native = fetched;
        }
      }
      const updated: StudentAcademicProfile = {
        ...profile!,
        courseName: nativeCourse || profile!.courseName,
        curriculumCode: nativeCode,
        curriculumId: native?.id || profile!.nativeCurriculumId || profile!.curriculumId,
        userSelectedCurriculumCode: undefined,
        userSelectedCurriculumId: undefined,
        userSelectedCourseName: undefined,
        customCurriculum: undefined,
        updatedAt: new Date().toISOString(),
      };
      await useCases.manageAcademicProfile.saveProfile(updated);
      cachedProfile = updated;
      setProfile(updated);
      if (native) {
        cachedSelectedCurriculum = native;
        setSelectedCurriculum(native);
      }
      notifyMyCourseListeners();
      toast.add({
        title: 'Matriz oficial restaurada',
        description: nativeCode,
        type: 'success',
      });
    } catch {
      toast.add({
        title: 'Erro ao restaurar matriz oficial',
        type: 'error',
      });
    }
  }, [profile, allCurricula, useCases]);

  const hoverRelations = useMemo(() => {
    if (!hoveredCode || !flowchartData) {
      return { prereqs: new Set<string>(), postreqs: new Set<string>() };
    }

    const allDiscs: typeof flowchartData.semesters[0]['disciplines'] = [];
    for (const sem of flowchartData.semesters) {
      allDiscs.push(...sem.disciplines);
    }

    const current = allDiscs.find((d) => d.code === hoveredCode);
    const prereqs = new Set(current?.prerequisites || []);
    const postreqs = new Set(current?.unlockedDisciplines || []);

    return { prereqs, postreqs };
  }, [hoveredCode, flowchartData]);

  return {
    profile,
    curriculum: activeCurriculum,
    originalCurriculum: selectedCurriculum,
    hasCustomCurriculum: Boolean(profile?.customCurriculum),
    allCurricula,
    flowchartData,
    disciplineNames,
    isLoading,
    isSyncing,
    hoveredCode,
    setHoveredCode,
    hoverRelations,
    toggleDiscipline,
    resetOverrides,
    saveCustomCurriculum,
    resetCustomCurriculum,
    updateIntegralizationPercentage,
    isConnectedWithTranscript,
    syncSigaa,
    selectCurriculum,
    resetToNativeCurriculum,
    isAlternativeCurriculum: Boolean(flowchartData?.metrics.isAlternativeCurriculum),
    loadAllCurricula,
    reload: loadData,
  };
}
