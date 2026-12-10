import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  RefreshCw,
  Save,
  Send,
  Zap,
} from "lucide-react";
import {
  clearCachedQuestionnaire,
  countAnsweredQuestions,
  countSigaaCommentBytes,
  extractRatingScale,
  fetchSigaaInstitutionalQuestionnaire,
  formatIsoDateBr,
  getCommentTargets,
  getFieldValue,
  MAX_EVALUATION_COMMENT_BYTES,
  readCachedQuestionnaire,
  saveSigaaInstitutionalEvaluationDraft,
  submitSigaaInstitutionalEvaluation,
  updateEvaluationAnswers,
  writeCachedQuestionnaire,
  type EvaluationAnswers,
  type InstitutionalQuestionnaire,
} from "@/core";
import {
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  PageContainer,
  PageHeader,
  Progress,
  Skeleton,
  toast,
} from "@/components/ui";
import { EvaluationQuestionCard } from "@/components/institutional-evaluation/EvaluationQuestionCard";
import { EvaluationCommentField } from "@/components/institutional-evaluation/EvaluationCommentField";
import { EvaluationPreviewStep } from "@/components/institutional-evaluation/EvaluationPreviewStep";
import { ScrollToTopFab } from "@/components/evaluations";
import { useContainer } from "@/context/ContainerContext";
import { useInstitutionalEvaluation } from "@/context/InstitutionalEvaluationContext";
import type { NavTab } from "@/components/Sidebar";
import { cn } from "@/lib/utils";

export interface InstitutionalEvaluationScreenProps {
  onBack: () => void;
  onRegisterLeaveGuard?: (guard: ((nextTab: NavTab) => boolean) | null) => void;
  onConfirmNavigate?: (nextTab: NavTab) => void;
}

const QUICK_FILL_OPTIONS = ["10", "9", "8", "7", "N/A"] as const;

function extractShortCode(classroomLabel: string): string {
  const firstPart = classroomLabel.split(/\s*[-–]\s*/)[0]?.trim();
  return firstPart || classroomLabel;
}

const EvaluationLoadingSkeleton: React.FC = () => (
  <div className="space-y-4">
    <div className="flex items-center gap-2 text-xs font-bold text-neutral-600 px-1">
      <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-ink shrink-0" />
      <span>Conectando ao SIGAA para carregar suas turmas e perguntas...</span>
    </div>
    <div className="lg:flex lg:items-start lg:gap-5 space-y-4 lg:space-y-0">
      <Card className="hidden lg:block w-72 shrink-0 p-4 space-y-3">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-2 w-full" />
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-10 w-full rounded-lg" />
        ))}
      </Card>
      <Card className="flex-1 p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-2">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-3.5 w-28" />
          </div>
          <Skeleton className="h-5 w-12" />
        </div>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="pt-3 border-t-2 border-black/15 space-y-2.5">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-9 w-full rounded-lg" />
          </div>
        ))}
      </Card>
    </div>
  </div>
);

export const InstitutionalEvaluationScreen: React.FC<
  InstitutionalEvaluationScreenProps
> = ({ onBack, onRegisterLeaveGuard, onConfirmNavigate }) => {
  const { repos, useCases } = useContainer();
  const {
    activeEvaluationId,
    primaryPending,
    markAnswered,
    refresh: refreshEvaluations,
  } = useInstitutionalEvaluation();

  const evaluationId = activeEvaluationId ?? primaryPending?.sigaaId ?? null;

  const [disciplineNameByCode, setDisciplineNameByCode] = useState<
    Map<string, string>
  >(() => new Map());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [coursesRes, rawCourses, profile] = await Promise.all([
          useCases.getCourses.getDisciplines().catch(() => null),
          repos.feedRepo.getCourses().catch(() => []),
          repos.academicProfileRepo.getProfile().catch(() => null),
        ]);
        if (cancelled) return;
        const map = new Map<string, string>();
        const register = (code?: string | null, name?: string | null) => {
          const cleanCode = code?.trim().toUpperCase();
          const cleanName = name?.trim();
          if (cleanCode && cleanName && !map.has(cleanCode)) {
            map.set(cleanCode, cleanName);
          }
        };
        for (const d of coursesRes?.disciplines ?? []) {
          register(d.code, d.name);
          register(d.sigaaCourse?.code, d.sigaaCourse?.name || d.name);
        }
        for (const c of rawCourses) {
          register(c.code, c.name);
        }
        for (const d of profile?.completedDisciplines ?? []) {
          register(d.code, d.name);
        }
        setDisciplineNameByCode(map);
      } catch {
        // fallback gracioso para o rótulo do SIGAA
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [repos.academicProfileRepo, repos.feedRepo, useCases.getCourses]);

  const resolveDisciplineName = useCallback(
    (classroomLabel: string): string | undefined => {
      const code = extractShortCode(classroomLabel).toUpperCase();
      return disciplineNameByCode.get(code);
    },
    [disciplineNameByCode],
  );

  const [questionnaire, setQuestionnaire] =
    useState<InstitutionalQuestionnaire | null>(() =>
      evaluationId !== null ? readCachedQuestionnaire(evaluationId) : null,
    );
  const [isLoading, setIsLoading] = useState(
    () =>
      evaluationId !== null && readCachedQuestionnaire(evaluationId) === null,
  );
  const [isSyncingRemote, setIsSyncingRemote] = useState(false);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [alreadyAnswered, setAlreadyAnswered] = useState(false);

  const [stepIndex, setStepIndex] = useState(0);
  const [edits, setEdits] = useState<EvaluationAnswers>({});
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [uncertainSubmit, setUncertainSubmit] = useState(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [submittedConfirmation, setSubmittedConfirmation] = useState<
    string | null
  >(null);

  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [pendingLeaveTab, setPendingLeaveTab] = useState<NavTab | null>(null);
  const [pendingBackConfirm, setPendingBackConfirm] = useState(false);

  const stepHeaderRef = useRef<HTMLDivElement | null>(null);

  const loadQuestionnaire = useCallback(async () => {
    if (evaluationId === null) {
      setIsLoading(false);
      setIsSyncingRemote(false);
      setLoadError("Nenhuma avaliação institucional ativa foi encontrada.");
      return;
    }

    const cached = readCachedQuestionnaire(evaluationId);
    if (cached) {
      setQuestionnaire((prev) => prev ?? cached);
      setIsLoading(false);
    } else {
      setIsLoading(true);
    }

    setIsSyncingRemote(true);
    setSyncWarning(null);
    setLoadError(null);
    setAlreadyAnswered(false);

    try {
      const sigaa = await useCases.getCredentials.getSigaa();
      if (!sigaa?.matricula || !sigaa?.senha) {
        if (!cached) {
          setLoadError(
            "Conecte sua conta do SIGAA para responder à avaliação.",
          );
        } else {
          setSyncWarning(
            "Credenciais do SIGAA indisponíveis para sincronizar.",
          );
        }
        return;
      }
      const fresh = await fetchSigaaInstitutionalQuestionnaire(
        sigaa.matricula,
        sigaa.senha,
        evaluationId,
      );
      writeCachedQuestionnaire(fresh);
      setQuestionnaire(fresh);
      // Preserva respostas que o aluno já clicou enquanto o SIGAA sincronizava em segundo plano
      setEdits((prev) => updateEvaluationAnswers(fresh, {}, prev));
      setSubmitError(null);
      setUncertainSubmit(false);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Não foi possível carregar o questionário.";
      if (message.startsWith("ALREADY_ANSWERED:")) {
        clearCachedQuestionnaire(evaluationId);
        setAlreadyAnswered(true);
        markAnswered(evaluationId);
      } else if (cached) {
        setSyncWarning(
          "Não foi possível sincronizar com o SIGAA agora. Suas respostas locais estão preservadas.",
        );
      } else {
        setLoadError(message);
      }
    } finally {
      setIsLoading(false);
      setIsSyncingRemote(false);
    }
  }, [evaluationId, markAnswered, useCases.getCredentials]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadQuestionnaire();
    });
    return () => {
      active = false;
    };
  }, [loadQuestionnaire]);

  const totalTargets = questionnaire?.targets.length ?? 0;
  const isPreviewStep = questionnaire !== null && stepIndex >= totalTargets;
  const currentTarget =
    questionnaire && !isPreviewStep ? questionnaire.targets[stepIndex] : null;

  const hasEdits = Object.keys(edits).length > 0;

  const { totalQuestions, answeredQuestionsCount, hasCommentOverflow } =
    useMemo(() => {
      if (!questionnaire) {
        return {
          totalQuestions: 0,
          answeredQuestionsCount: 0,
          hasCommentOverflow: false,
        };
      }
      const allQuestions = questionnaire.targets.flatMap((t) => t.questions);
      const answered = allQuestions.filter(
        (q) => getFieldValue(edits, q.field, q.answer) !== "",
      ).length;
      const overflow = questionnaire.comments.some((c) => {
        const text = getFieldValue(edits, c.field, c.text);
        return countSigaaCommentBytes(text) > MAX_EVALUATION_COMMENT_BYTES;
      });
      return {
        totalQuestions: allQuestions.length,
        answeredQuestionsCount: answered,
        hasCommentOverflow: overflow,
      };
    }, [questionnaire, edits]);

  const isComplete =
    totalQuestions > 0 && answeredQuestionsCount === totalQuestions;
  const progressPercent =
    totalQuestions > 0
      ? Math.round((answeredQuestionsCount / totalQuestions) * 100)
      : 0;

  const commentMapping = useMemo(() => {
    if (!questionnaire) return [];
    return questionnaire.comments.map((comment) => ({
      comment,
      targets: getCommentTargets(comment, questionnaire.targets),
    }));
  }, [questionnaire]);

  const currentTargetComments = useMemo(() => {
    if (!currentTarget) return [];
    return commentMapping
      .filter((item) => item.targets.includes(currentTarget))
      .map((item) => item.comment);
  }, [commentMapping, currentTarget]);

  const generalComments = useMemo(
    () =>
      commentMapping
        .filter((item) => item.targets.length === 0)
        .map((item) => item.comment),
    [commentMapping],
  );

  // Índice da primeira pergunta com escala 0-10 na etapa atual (para exibir legenda uma única vez)
  const firstScaleQuestionIndex = useMemo(() => {
    if (!currentTarget) return -1;
    return currentTarget.questions.findIndex(
      (q) => extractRatingScale(q) !== undefined,
    );
  }, [currentTarget]);

  const hasScaleQuestionsInCurrentTarget = firstScaleQuestionIndex >= 0;

  // Guarda de saída para alterações não salvas
  useEffect(() => {
    if (!onRegisterLeaveGuard) return;
    if (!hasEdits || submittedConfirmation || alreadyAnswered) {
      onRegisterLeaveGuard(null);
      return;
    }
    onRegisterLeaveGuard((nextTab) => {
      setPendingLeaveTab(nextTab);
      return false;
    });
    return () => {
      onRegisterLeaveGuard(null);
    };
  }, [hasEdits, submittedConfirmation, alreadyAnswered, onRegisterLeaveGuard]);

  const handleBackClick = () => {
    if (hasEdits && !submittedConfirmation && !alreadyAnswered) {
      setPendingBackConfirm(true);
      return;
    }
    onBack();
  };

  const handleAnswerChange = useCallback((patch: EvaluationAnswers) => {
    setQuestionnaire((current) => {
      if (!current) return current;
      setEdits((prev) => updateEvaluationAnswers(current, prev, patch));
      return current;
    });
  }, []);

  const handleQuickFillTarget = (
    label: (typeof QUICK_FILL_OPTIONS)[number],
  ) => {
    if (!currentTarget || isBusy) return;
    const patch: EvaluationAnswers = {};
    for (const q of currentTarget.questions) {
      const scale = extractRatingScale(q);
      if (!scale) continue;
      if (label === "N/A") {
        patch[q.field] = scale.notApplicable.value;
      } else {
        const match = scale.numbers.find((c) => c.label === label);
        if (match) patch[q.field] = match.value;
      }
    }
    if (Object.keys(patch).length > 0) {
      handleAnswerChange(patch);
    }
  };

  const navigateStep = (nextStep: number) => {
    const clamped = Math.max(0, Math.min(nextStep, totalTargets));
    setStepIndex(clamped);
    const destTarget = questionnaire?.targets[clamped];
    const shouldScrollTop =
      !destTarget || countAnsweredQuestions(destTarget, edits) === 0;
    if (shouldScrollTop) {
      document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" });
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    queueMicrotask(() => {
      stepHeaderRef.current?.focus({ preventScroll: true });
    });
  };

  const handleSaveDraft = async () => {
    if (!questionnaire || !hasEdits || hasCommentOverflow) return;
    setIsSavingDraft(true);
    setSubmitError(null);
    try {
      const sigaa = await useCases.getCredentials.getSigaa();
      if (!sigaa?.matricula || !sigaa?.senha) {
        throw new Error("Credenciais do SIGAA indisponíveis.");
      }
      const updated = await saveSigaaInstitutionalEvaluationDraft(
        sigaa.matricula,
        sigaa.senha,
        questionnaire.evaluation.sigaaId,
        edits,
      );
      writeCachedQuestionnaire(updated);
      setQuestionnaire(updated);
      setEdits({});
      toast.add({
        type: "success",
        title: "Rascunho salvo no SIGAA",
        description: "Você pode continuar de onde parou quando quiser.",
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message.replace(/^UNCONFIRMED:\s*/, "")
          : "Não foi possível salvar o rascunho no SIGAA.";
      toast.add({
        type: "error",
        title: "Erro ao salvar rascunho",
        description: msg,
      });
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleConfirmSubmit = async () => {
    if (!questionnaire || !isComplete || hasCommentOverflow) return;
    setConfirmSubmitOpen(false);
    setIsSubmitting(true);
    setSubmitError(null);
    setUncertainSubmit(false);
    try {
      const sigaa = await useCases.getCredentials.getSigaa();
      if (!sigaa?.matricula || !sigaa?.senha) {
        throw new Error("Credenciais do SIGAA indisponíveis.");
      }
      const result = await submitSigaaInstitutionalEvaluation(
        sigaa.matricula,
        sigaa.senha,
        questionnaire.evaluation.sigaaId,
        edits,
      );
      setEdits({});
      setSubmittedConfirmation(result.confirmation);
      markAnswered(questionnaire.evaluation.sigaaId);
      void refreshEvaluations(true);
    } catch (err) {
      const rawMsg =
        err instanceof Error
          ? err.message
          : "Não foi possível confirmar o envio no SIGAA.";
      if (rawMsg.startsWith("UNCONFIRMED:")) {
        setUncertainSubmit(true);
        setSubmitError(rawMsg.replace(/^UNCONFIRMED:\s*/, ""));
      } else {
        setSubmitError(rawMsg);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCheckStatus = async () => {
    setIsCheckingStatus(true);
    try {
      await loadQuestionnaire();
      await refreshEvaluations(true);
    } finally {
      setIsCheckingStatus(false);
    }
  };

  const isBusy = isSavingDraft || isSubmitting || isCheckingStatus;

  const currentTargetAnswered = currentTarget
    ? countAnsweredQuestions(currentTarget, edits)
    : 0;

  return (
    <PageContainer className="max-w-5xl pb-5 md:pb-0">
      <PageHeader
        icon={ClipboardCheck}
        title="Avaliação Institucional"
        subtitle={
          questionnaire
            ? `${questionnaire.evaluation.semester} · até ${formatIsoDateBr(questionnaire.evaluation.responseEndsOn)}`
            : undefined
        }
        onBack={handleBackClick}
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleBackClick}
          >
            <ArrowLeft className="w-4 h-4 stroke-[2.5]" />
            <span>Voltar</span>
          </Button>
        }
      />

      {isLoading ? (
        <EvaluationLoadingSkeleton />
      ) : submittedConfirmation || alreadyAnswered ? (
        <Card className="max-w-xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 shrink-0 rounded-lg bg-neo-green border-2 border-ink flex items-center justify-center shadow-neo-sm">
              <CheckCircle2 className="w-5 h-5 stroke-[2.5] text-ink" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-extrabold text-black">
                Avaliação Institucional concluída
              </h2>
              <p className="text-xs font-medium text-neutral-700 leading-relaxed">
                {submittedConfirmation ??
                  "O SIGAA confirmou que esta avaliação institucional já foi respondida e registrada."}
              </p>
            </div>
          </div>
          <div className="pt-1">
            <Button type="button" variant="primary" size="md" onClick={onBack}>
              <span>Voltar para o início</span>
            </Button>
          </div>
        </Card>
      ) : loadError || !questionnaire ? (
        <Card className="max-w-xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 shrink-0 rounded-lg bg-pastel-red border-2 border-ink flex items-center justify-center">
              <AlertTriangle className="w-5 h-5 stroke-[2.5] text-ink-error" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-extrabold text-black">
                Não foi possível abrir a avaliação
              </h2>
              <p className="text-xs font-medium text-neutral-700 leading-relaxed">
                {loadError ?? "Questionário indisponível no momento."}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={() => void loadQuestionnaire()}
            >
              <RefreshCw className="w-4 h-4 stroke-[2.5]" />
              <span>Tentar novamente</span>
            </Button>
            <Button type="button" variant="outline" size="md" onClick={onBack}>
              <span>Voltar</span>
            </Button>
          </div>
        </Card>
      ) : (
        <div className="space-y-4 lg:space-y-0 lg:flex lg:items-start lg:gap-5">
          {/* Mobile: card neo-brutalista com progresso + pills roláveis sem scrollbar */}
          <Card className="lg:hidden p-0 overflow-hidden">
            <div className="px-4 pt-3.5 pb-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-extrabold text-black">
                  Turmas ({totalTargets})
                </span>
                <span className="font-bold text-neutral-500 tabular-nums">
                  {answeredQuestionsCount}/{totalQuestions}
                </span>
              </div>
              <Progress value={progressPercent} />
            </div>

            <nav
              aria-label="Etapas da avaliação"
              className="flex items-center gap-2 overflow-x-auto px-4 pt-1 pb-3.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {questionnaire.targets.map((target, idx) => {
                const answered = countAnsweredQuestions(target, edits);
                const done = answered === target.questions.length;
                const active = stepIndex === idx;
                const pillLabel =
                  resolveDisciplineName(target.classroomLabel) ??
                  extractShortCode(target.classroomLabel);
                return (
                  <button
                    key={`${target.classroomSigaaId}-${target.instructor}-${idx}`}
                    type="button"
                    disabled={isBusy}
                    onClick={() => navigateStep(idx)}
                    aria-current={active ? "step" : undefined}
                    className={cn(
                      "shrink-0 inline-flex items-center gap-1.5 rounded-full border-2 border-ink px-3 py-1.5 text-xs font-extrabold shadow-[2px_2px_0px_0px_var(--neo-shadow)] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-[transform,box-shadow,background-color,color] duration-100 cursor-pointer whitespace-nowrap",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neo-blue",
                      active
                        ? "bg-neo-blue text-white"
                        : "bg-paper text-black hover:bg-neutral-100",
                    )}
                  >
                    {done && (
                      <Check
                        className={cn(
                          "w-3.5 h-3.5 stroke-[3] shrink-0",
                          active ? "text-white" : "text-ink-success",
                        )}
                        aria-hidden="true"
                      />
                    )}
                    <span className="max-w-[140px] truncate">{pillLabel}</span>
                  </button>
                );
              })}

              <button
                type="button"
                disabled={isBusy}
                onClick={() => navigateStep(totalTargets)}
                aria-current={isPreviewStep ? "step" : undefined}
                className={cn(
                  "shrink-0 inline-flex items-center gap-1.5 rounded-full border-2 border-ink px-3 py-1.5 text-xs font-extrabold shadow-[2px_2px_0px_0px_var(--neo-shadow)] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-[transform,box-shadow,background-color,color] duration-100 cursor-pointer whitespace-nowrap",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neo-blue",
                  isPreviewStep
                    ? "bg-neo-blue text-white"
                    : "bg-paper text-black hover:bg-neutral-100",
                )}
              >
                <span>Revisão</span>
              </button>
            </nav>
          </Card>

          {/* Desktop: sidebar esquerda sticky com todas as turmas + progresso neo-brutalista */}
          <aside className="hidden lg:block w-72 shrink-0 sticky top-4">
            <Card className="p-0 overflow-hidden">
              <div className="px-4 pt-3.5 pb-2.5 border-b-2 border-black/15 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-extrabold text-black">
                    Turmas ({totalTargets})
                  </span>
                  <span className="font-bold text-neutral-500 tabular-nums">
                    {answeredQuestionsCount}/{totalQuestions}
                  </span>
                </div>
                <Progress value={progressPercent} />
              </div>

              <nav
                aria-label="Etapas da avaliação"
                className="divide-y-2 divide-black/15"
              >
                {questionnaire.targets.map((target, idx) => {
                  const answered = countAnsweredQuestions(target, edits);
                  const done = answered === target.questions.length;
                  const active = stepIndex === idx;
                  const disciplineName = resolveDisciplineName(
                    target.classroomLabel,
                  );
                  return (
                    <button
                      key={`${target.classroomSigaaId}-${target.instructor}-${idx}`}
                      type="button"
                      disabled={isBusy}
                      onClick={() => navigateStep(idx)}
                      aria-current={active ? "step" : undefined}
                      className={cn(
                        "w-full text-left flex items-center gap-3 px-4 py-3 transition-colors cursor-pointer",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-neo-blue",
                        active ? "bg-pastel-blue" : "hover:bg-neutral-100/70",
                      )}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <span
                          className={cn(
                            "block truncate text-xs font-extrabold",
                            active ? "text-blue-ink" : "text-black",
                          )}
                        >
                          {disciplineName ?? target.classroomLabel}
                        </span>
                        <span className="block truncate text-[11px] font-medium text-neutral-500">
                          {target.instructor}
                        </span>
                        {disciplineName && (
                          <span className="block truncate text-[11px] font-semibold text-neutral-500">
                            {target.classroomLabel}
                          </span>
                        )}
                      </div>
                      <div className="shrink-0">
                        {done ? (
                          <CheckCircle2
                            className="w-4 h-4 text-ink-success stroke-[2.25]"
                            aria-label="Concluído"
                          />
                        ) : (
                          <span className="text-[11px] font-bold text-neutral-500 tabular-nums">
                            {answered}/{target.questions.length}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => navigateStep(totalTargets)}
                  aria-current={isPreviewStep ? "step" : undefined}
                  className={cn(
                    "w-full text-left flex items-center justify-between gap-2 px-4 py-3 transition-colors cursor-pointer",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-neo-blue",
                    isPreviewStep
                      ? "bg-pastel-blue"
                      : "hover:bg-neutral-100/70",
                  )}
                >
                  <span
                    className={cn(
                      "text-xs font-extrabold",
                      isPreviewStep ? "text-blue-ink" : "text-black",
                    )}
                  >
                    Revisão e envio
                  </span>
                  {isComplete && (
                    <CheckCircle2
                      className="w-4 h-4 text-ink-success stroke-[2.25]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              </nav>
            </Card>
          </aside>

          {/* Coluna direita: card único unificado da etapa ativa */}
          <div className="flex-1 min-w-0 space-y-4">
            <Card className="p-0 overflow-hidden">
              {currentTarget ? (
                <>
                  {/* Cabeçalho da etapa ativa */}
                  {(() => {
                    const disciplineName = resolveDisciplineName(
                      currentTarget.classroomLabel,
                    );
                    return (
                      <div
                        ref={stepHeaderRef}
                        tabIndex={-1}
                        className="px-4 py-4 sm:px-5 outline-none flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <h2 className="text-base font-extrabold tracking-tight text-black leading-snug">
                            {disciplineName ?? currentTarget.instructor}
                          </h2>
                          <p className="text-xs font-semibold text-neutral-500">
                            {disciplineName
                              ? `${currentTarget.instructor} · ${currentTarget.classroomLabel}`
                              : currentTarget.classroomLabel}
                          </p>
                        </div>
                        <span
                          className={cn(
                            "shrink-0 text-xs font-extrabold tabular-nums pt-0.5",
                            currentTargetAnswered ===
                              currentTarget.questions.length
                              ? "text-ink-success"
                              : "text-neutral-500",
                          )}
                        >
                          {currentTargetAnswered}/
                          {currentTarget.questions.length}
                        </span>
                      </div>
                    );
                  })()}

                  {/* Atalho de preenchimento rápido "Aplicar a todas" */}
                  {hasScaleQuestionsInCurrentTarget && (
                    <div className="px-4 py-3 sm:px-5 border-t-2 border-black/15 bg-pastel-blue flex flex-wrap items-center justify-between gap-2.5">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-black">
                        <Zap
                          className="w-3.5 h-3.5 stroke-[2.5] text-blue-ink shrink-0"
                          aria-hidden="true"
                        />
                        <span>Aplicar a todas:</span>
                      </span>
                      <div className="flex items-center gap-2">
                        {QUICK_FILL_OPTIONS.map((opt) => (
                          <Button
                            key={opt}
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => handleQuickFillTarget(opt)}
                            className="w-11 px-0 tabular-nums"
                          >
                            {opt}
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Lista flat de perguntas separadas por divisores finos */}
                  <fieldset
                    disabled={isBusy}
                    className="border-t-2 border-black/15 py-1 min-w-0"
                  >
                    <legend className="sr-only">
                      Perguntas sobre {currentTarget.instructor}
                    </legend>
                    {currentTarget.questions.map((question, idx) => (
                      <EvaluationQuestionCard
                        key={question.field}
                        question={question}
                        index={idx}
                        value={getFieldValue(
                          edits,
                          question.field,
                          question.answer,
                        )}
                        onChange={handleAnswerChange}
                        disabled={isBusy}
                        showScaleLegend={idx === firstScaleQuestionIndex}
                      />
                    ))}
                  </fieldset>

                  {/* Comentário opcional recolhível */}
                  {currentTargetComments.length > 0 && (
                    <div className="border-t-2 border-black/15 divide-y-2 divide-black/15">
                      {currentTargetComments.map((comment) => (
                        <EvaluationCommentField
                          key={comment.field}
                          comment={comment}
                          target={currentTarget}
                          edits={edits}
                          onChange={handleAnswerChange}
                          disabled={isBusy}
                        />
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div ref={stepHeaderRef} tabIndex={-1} className="outline-none">
                  <EvaluationPreviewStep
                    questionnaire={questionnaire}
                    generalComments={generalComments}
                    edits={edits}
                    onChange={handleAnswerChange}
                    onJumpToTarget={(idx) => navigateStep(idx)}
                    resolveDisciplineName={resolveDisciplineName}
                    disabled={isBusy}
                  />
                </div>
              )}

              {/* Erro de envio / estado incerto */}
              {submitError && (
                <div
                  role="alert"
                  className="border-t-2 border-black/15 bg-pastel-red px-4 py-3.5 sm:px-5 space-y-2.5"
                >
                  <p className="text-xs font-bold text-ink-error leading-relaxed">
                    {submitError}
                  </p>
                  {uncertainSubmit && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleCheckStatus()}
                    >
                      <RefreshCw className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>
                        {isCheckingStatus
                          ? "Consultando SIGAA..."
                          : "Consultar situação no SIGAA"}
                      </span>
                    </Button>
                  )}
                </div>
              )}

              {/* Aviso não-bloqueante caso a revalidação em segundo plano falhe */}
              {syncWarning && !submitError && (
                <div
                  role="status"
                  className="border-t-2 border-black/15 bg-pastel-yellow px-4 py-3 sm:px-5 flex flex-wrap items-center justify-between gap-2"
                >
                  <p className="text-xs font-semibold text-black">
                    {syncWarning}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isSyncingRemote || isBusy}
                    onClick={() => void loadQuestionnaire()}
                  >
                    <RefreshCw className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>Sincronizar</span>
                  </Button>
                </div>
              )}

              {/* Rodapé de ações compacto em 1 única linha */}
              <div className="border-t-2 border-black/15 px-3 py-3.5 sm:px-5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="md"
                    aria-label="Etapa anterior"
                    disabled={isBusy || stepIndex === 0}
                    onClick={() => navigateStep(stepIndex - 1)}
                    className="hidden sm:inline-flex shrink-0 px-4"
                  >
                    <ArrowLeft className="w-4 h-4 stroke-[2.5]" />
                    <span>Anterior</span>
                  </Button>

                  <div className="flex flex-1 sm:flex-none items-center gap-2 min-w-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="md"
                      disabled={
                        isBusy ||
                        isSyncingRemote ||
                        !hasEdits ||
                        hasCommentOverflow ||
                        uncertainSubmit
                      }
                      onClick={() => void handleSaveDraft()}
                      className="flex-1 sm:flex-none shrink-0 px-3 sm:px-4"
                    >
                      <Save className="w-4 h-4 stroke-[2.5]" />
                      <span className="sm:hidden">
                        {isSavingDraft ? "Salvando..." : "Salvar"}
                      </span>
                      <span className="hidden sm:inline">
                        {isSavingDraft ? "Salvando..." : "Salvar rascunho"}
                      </span>
                    </Button>

                    {isPreviewStep ? (
                      <Button
                        type="button"
                        variant="primary"
                        size="md"
                        disabled={
                          isBusy ||
                          isSyncingRemote ||
                          !isComplete ||
                          hasCommentOverflow ||
                          uncertainSubmit
                        }
                        onClick={() => setConfirmSubmitOpen(true)}
                        className="flex-1 sm:flex-none shrink-0 px-3 sm:px-4"
                      >
                        <Send className="w-4 h-4 stroke-[2.5]" />
                        <span className="sm:hidden">
                          {isSubmitting ? "Enviando..." : "Enviar"}
                        </span>
                        <span className="hidden sm:inline">
                          {isSubmitting ? "Enviando..." : "Enviar avaliação"}
                        </span>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="primary"
                        size="md"
                        disabled={isBusy}
                        onClick={() => navigateStep(stepIndex + 1)}
                        className="flex-1 sm:flex-none shrink-0 px-3 sm:px-4"
                      >
                        <span className="sm:hidden">
                          {stepIndex === totalTargets - 1
                            ? "Revisar"
                            : "Próximo"}
                        </span>
                        <span className="hidden sm:inline">
                          {stepIndex === totalTargets - 1
                            ? "Ir para revisão"
                            : "Próximo docente"}
                        </span>
                        <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                      </Button>
                    )}
                  </div>
                </div>

                {isSyncingRemote ? (
                  <p className="inline-flex items-center justify-end gap-1.5 w-full text-[11px] font-medium text-neutral-500">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Sincronizando com o SIGAA...</span>
                  </p>
                ) : hasEdits ? (
                  <p className="text-[11px] font-medium text-neutral-500 text-right">
                    Alterações não salvas no SIGAA
                  </p>
                ) : null}
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* Diálogo de confirmação de envio definitivo */}
      <Dialog open={confirmSubmitOpen} onOpenChange={setConfirmSubmitOpen}>
        <DialogContent showCloseButton={true} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Enviar avaliação institucional?</DialogTitle>
            <DialogDescription>
              Depois de enviada ao SIGAA, a avaliação não poderá mais ser
              editada.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="md"
              onClick={() => setConfirmSubmitOpen(false)}
            >
              <span>Revisar novamente</span>
            </Button>
            <Button
              type="button"
              variant="primary"
              size="md"
              disabled={isBusy}
              onClick={() => void handleConfirmSubmit()}
            >
              <Send className="w-4 h-4 stroke-[2.5]" />
              <span>Confirmar envio</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Diálogo de confirmação ao sair sem salvar */}
      <Dialog
        open={pendingLeaveTab !== null || pendingBackConfirm}
        onOpenChange={(open) => {
          if (!open) {
            setPendingLeaveTab(null);
            setPendingBackConfirm(false);
          }
        }}
      >
        <DialogContent showCloseButton={true} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Sair sem salvar?</DialogTitle>
            <DialogDescription>
              As respostas alteradas que não foram salvas como rascunho serão
              perdidas.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="md"
              onClick={() => {
                setPendingLeaveTab(null);
                setPendingBackConfirm(false);
              }}
            >
              <span>Continuar respondendo</span>
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="md"
              onClick={() => {
                const targetTab = pendingLeaveTab;
                setPendingLeaveTab(null);
                setPendingBackConfirm(false);
                setEdits({});
                onRegisterLeaveGuard?.(null);
                if (targetTab && onConfirmNavigate) {
                  onConfirmNavigate(targetTab);
                } else {
                  onBack();
                }
              }}
            >
              <span>Sair sem salvar</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ScrollToTopFab />
    </PageContainer>
  );
};
