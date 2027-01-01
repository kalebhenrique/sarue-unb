import type {
  Department,
  SemesterOption,
  ScrapedClass,
  ScrapedDiscipline,
  ScrapedProfessor,
  ScheduleOption,
  ScheduleSlot,
  SavedGrade,
} from "../domain/entities/grade";
import { generateAcronyms } from "../domain/utils/grade-acronym";
import type {
  CourseCatalogItem,
  CurriculumStructure,
} from "../domain/entities/course";
import type Database from "@tauri-apps/plugin-sql";
import type {
  ScrapedClass as RawScrapedClass,
  ScrapedDiscipline as RawScrapedDiscipline,
  ScheduleOption as RawScheduleOption,
  ScheduleSlot as RawScheduleSlot,
} from "./bindings";
import type { IGradeRepository } from "../domain/interfaces/grade-repo.interface";
import { decodeHtmlEntitiesText } from "@/lib/utils";
import { InMemoryGradeRepository } from "./in-memory-grade.repo";
import { getDatabase } from "./sqlite-feed.repo";
import { mapCurriculaDtos } from "./mappers/curriculum.mapper";
import { parseSavedGradeClassesJson } from "./persistence-codec";

const inMemorySavedGrades = new Map<string, SavedGrade>();
let inMemoryLatestGrade: SavedGrade | null = null;
let cachedDepartments: Department[] | null = null;
let cachedSemesters: SemesterOption[] | null = null;
let cachedProfessors: ScrapedProfessor[] | null = null;
let cachedProfessorsInflight: Promise<ScrapedProfessor[]> | null = null;
let cachedCoursesCatalog: CourseCatalogItem[] | null = null;
const cachedCurriculaByCourse = new Map<string, CurriculumStructure[]>();
const cachedClassesByScope = new Map<string, ScrapedDiscipline[]>();

function mapRawDisciplines(
  rawDisciplines: RawScrapedDiscipline[],
  fallbackDeptId: string,
): ScrapedDiscipline[] {
  return rawDisciplines.map((d) => {
    const hasNativeAcronym = Boolean(d.acronym);
    const hasNativeAcronyms = Boolean(d.acronyms && d.acronyms.length > 0);
    // Só gera siglas em JS quando o payload estático não trouxe siglas prontas
    const gen =
      hasNativeAcronym && hasNativeAcronyms ? null : generateAcronyms(d.name);
    return {
      code: d.code,
      name: d.name,
      departmentId: d.department_id || fallbackDeptId,
      acronym: d.acronym || gen?.acronym || undefined,
      acronyms: hasNativeAcronyms
        ? d.acronyms
        : gen && gen.acronyms.length > 0
          ? gen.acronyms
          : undefined,
      classes: (d.classes || []).map((c: RawScrapedClass) => ({
        id: c.id,
        disciplineCode: c.discipline_code,
        disciplineName: c.discipline_name,
        classCode: c.class_code,
        teachers: c.teachers || [],
        classroom: c.classroom || "A definir",
        scheduleCode: c.schedule_code,
        scheduleDescription: c.schedule_description ?? undefined,
        dateRange: c.date_range ?? undefined,
        scheduleSlots: (c.schedule_slots || []).map((s: RawScheduleSlot) => ({
          day: s.day,
          dayName: s.day_name,
          shift: s.shift as ScheduleSlot["shift"],
          period: s.period,
          timeRange: s.time_range,
          globalSlotIndex: s.global_slot_index,
        })),
        vacancies: c.vacancies ?? undefined,
        occupied: c.occupied ?? undefined,
      })),
    };
  });
}

export class TauriGradeRepository implements IGradeRepository {
  private fallbackRepo = new InMemoryGradeRepository();

  private async getDb(): Promise<Database | null> {
    const db = await getDatabase();
    if (!db) return null;
    return db;
  }

  async getDepartments(): Promise<Department[]> {
    if (cachedDepartments && cachedDepartments.length > 0) {
      return cachedDepartments;
    }
    try {
      const { commands } = await import("@/core/infrastructure/bindings");
      const response = await commands.getSigaaDepartments();
      if (response.status === "error") {
        throw new Error(response.error);
      }
      if (response.data && response.data.length > 0) {
        cachedDepartments = response.data as Department[];
        return cachedDepartments;
      }
    } catch {
      // Degradação elegante com fallback
    }
    return this.fallbackRepo.getDepartments();
  }

  async getSemesters(): Promise<SemesterOption[]> {
    if (cachedSemesters && cachedSemesters.length > 0) {
      return cachedSemesters;
    }
    try {
      const { commands } = await import("@/core/infrastructure/bindings");
      const response = await commands.getSigaaSemesters();
      if (response.status === "error") {
        throw new Error(response.error);
      }
      if (response.data && response.data.length > 0) {
        cachedSemesters = response.data
          .filter((s) => s.period !== "3")
          .map((s) => ({
            value: s.value,
            year: s.year,
            period: s.period,
            label: s.label,
            isCurrent: s.is_current ?? false,
            ...(s.has_classes != null ? { hasClasses: s.has_classes } : {}),
          }));
        if (cachedSemesters.length > 0) {
          return cachedSemesters;
        }
      }
    } catch {
      // Fallback para o semesters.json embutido no app
    }
    return this.fallbackRepo.getSemesters();
  }

  async getProfessors(): Promise<ScrapedProfessor[]> {
    if (cachedProfessors && cachedProfessors.length > 0) {
      return cachedProfessors;
    }
    if (cachedProfessorsInflight) {
      return cachedProfessorsInflight;
    }
    const request = (async () => {
      try {
        const { commands } = await import("@/core/infrastructure/bindings");
        const response = await commands.getSigaaProfessors();
        if (response.status === "error") {
          throw new Error(response.error);
        }
        if (response.data && response.data.length > 0) {
          cachedProfessors = response.data.map((p) => ({
            id: p.id,
            siape: p.siape ?? undefined,
            name: p.name,
            departmentId: p.department_id,
            departmentName: p.department_name,
            departmentIds: p.department_ids || [],
            disciplineCodes: p.discipline_codes || [],
            photoUrl: p.photo_url ?? undefined,
            sigaaUrl: p.sigaa_url ?? undefined,
            lattesUrl: p.lattes_url ?? undefined,
            email: decodeHtmlEntitiesText(p.email),
            description: decodeHtmlEntitiesText(p.description),
            interests: decodeHtmlEntitiesText(p.interests),
            education: p.education?.map((d) => ({
              level: decodeHtmlEntitiesText(d.level) ?? d.level,
              startYear: decodeHtmlEntitiesText(d.start_year),
              endYear: decodeHtmlEntitiesText(d.end_year),
              course: decodeHtmlEntitiesText(d.course),
              institution: decodeHtmlEntitiesText(d.institution),
            })),
            taughtDisciplines: p.taught_disciplines?.map((t) => ({
              semester: decodeHtmlEntitiesText(t.semester) ?? t.semester,
              code: decodeHtmlEntitiesText(t.code) ?? t.code,
              name: decodeHtmlEntitiesText(t.name),
              occurrences: t.occurrences,
            })),
          }));
          return cachedProfessors;
        }
      } catch {
        // Fallback
      }
      return this.fallbackRepo.getProfessors();
    })();
    cachedProfessorsInflight = request.finally(() => {
      cachedProfessorsInflight = null;
    });
    return cachedProfessorsInflight;
  }

  async getCoursesCatalog(): Promise<CourseCatalogItem[]> {
    if (cachedCoursesCatalog && cachedCoursesCatalog.length > 0) {
      return cachedCoursesCatalog;
    }
    try {
      const { commands } = await import("@/core/infrastructure/bindings");
      const response = await commands.getCoursesCatalog();
      if (response.status === "error") {
        throw new Error(response.error);
      }
      if (response.data && response.data.length > 0) {
        cachedCoursesCatalog = response.data.map((c) => ({
          id: c.id,
          name: c.name,
          degree: c.degree,
          shift: c.shift,
          campus: c.campus,
          modality: c.modality,
          coordinator: c.coordinator ?? undefined,
          curriculaIds: c.curricula_ids || [],
        }));
        return cachedCoursesCatalog;
      }
    } catch {
      // Fallback
    }
    return this.fallbackRepo.getCoursesCatalog();
  }

  async getCourseCurriculum(courseId: string): Promise<CurriculumStructure[]> {
    const cached = cachedCurriculaByCourse.get(courseId);
    if (cached && cached.length > 0) {
      return cached;
    }
    try {
      const { commands } = await import("@/core/infrastructure/bindings");
      const response = await commands.getCourseCurriculum(courseId);
      if (response.status === "error") {
        throw new Error(response.error);
      }
      if (response.data && response.data.length > 0) {
        const mapped = mapCurriculaDtos(response.data);
        cachedCurriculaByCourse.set(courseId, mapped);
        return mapped;
      }
    } catch {
      // Fallback
    }
    return this.fallbackRepo.getCourseCurriculum(courseId);
  }

  async scrapeDepartmentClasses(
    deptId: string,
    year: string,
    period: string,
  ): Promise<ScrapedDiscipline[]> {
    const normDept =
      !deptId || deptId.toUpperCase() === "ALL" || deptId === "*"
        ? "ALL"
        : deptId;
    const scopeKey = `${year}.${period}:${normDept}`;
    const cachedScope = cachedClassesByScope.get(scopeKey);
    if (cachedScope && cachedScope.length > 0) {
      return cachedScope;
    }

    // Se o catálogo completo "ALL" já está na memória JS, filtra localmente sem novo roundtrip IPC
    if (normDept !== "ALL") {
      const allCached = cachedClassesByScope.get(`${year}.${period}:ALL`);
      if (allCached && allCached.length > 0) {
        const filtered = allCached.filter((d) => d.departmentId === normDept);
        if (filtered.length > 0) {
          cachedClassesByScope.set(scopeKey, filtered);
          return filtered;
        }
      }
    }

    try {
      const { commands } = await import("@/core/infrastructure/bindings");
      const response = await commands.scrapeSigaaClasses(deptId, year, period);
      if (response.status === "error") {
        throw new Error(response.error);
      }
      const rawDisciplines = response.data;

      if (rawDisciplines && rawDisciplines.length > 0) {
        const mapped = mapRawDisciplines(rawDisciplines, deptId);
        cachedClassesByScope.set(scopeKey, mapped);
        return mapped;
      }
    } catch {
      // Degradação elegante com fallback
    }
    return this.fallbackRepo.scrapeDepartmentClasses(deptId, year, period);
  }

  async getClassesByCodes(
    codes: string[],
    year: string,
    period: string,
  ): Promise<ScrapedDiscipline[]> {
    const normalized = codes.map((c) => c.trim().toUpperCase()).filter(Boolean);
    if (normalized.length === 0) return [];

    const allCached = cachedClassesByScope.get(`${year}.${period}:ALL`);
    if (allCached && allCached.length > 0) {
      const codeSet = new Set(normalized);
      return allCached.filter((d) => codeSet.has(d.code.trim().toUpperCase()));
    }

    try {
      const { commands } = await import("@/core/infrastructure/bindings");
      const response = await commands.getSigaaClassesByCodes(
        normalized,
        year,
        period,
      );
      if (response.status === "ok" && response.data) {
        return mapRawDisciplines(response.data, "ALL");
      }
    } catch {
      // Fallback para o catálogo em memória
    }

    const all = await this.fallbackRepo.scrapeDepartmentClasses(
      "ALL",
      year,
      period,
    );
    const codeSet = new Set(normalized);
    return all.filter((d) => codeSet.has(d.code.trim().toUpperCase()));
  }

  async searchClasses(
    deptId: string,
    year: string,
    period: string,
    query: string,
  ): Promise<ScrapedDiscipline[]> {
    try {
      const { commands } = await import("@/core/infrastructure/bindings");
      const response = await commands.searchSigaaClasses(
        deptId,
        year,
        period,
        query,
      );
      if (response.status === "ok" && response.data) {
        return mapRawDisciplines(response.data, deptId);
      }
    } catch {
      // Fallback
    }
    return this.scrapeDepartmentClasses(deptId, year, period);
  }

  async checkConflicts(classes: ScrapedClass[]): Promise<string[]> {
    const conflicts: string[] = [];
    const seen = new Set<string>();
    const slotMap = new Map<string, ScrapedClass>();

    for (const c of classes) {
      for (const slot of c.scheduleSlots) {
        const key = `${slot.day}-${slot.globalSlotIndex}`;
        const existing = slotMap.get(key);
        if (existing) {
          if (existing.disciplineCode !== c.disciplineCode) {
            const desc = `Conflito na ${slot.dayName} (${slot.timeRange}) entre ${existing.disciplineCode} (Turma ${existing.classCode}) e ${c.disciplineCode} (Turma ${c.classCode})`;
            if (!seen.has(desc)) {
              seen.add(desc);
              conflicts.push(desc);
            }
          }
        } else {
          slotMap.set(key, c);
        }
      }
    }

    return conflicts;
  }

  async solveSchedules(
    classes: ScrapedClass[],
    preferenceShift?: "M" | "T" | "N",
  ): Promise<ScheduleOption[]> {
    try {
      const { commands } = await import("@/core/infrastructure/bindings");
      const response = await commands.solveSchedules(
        classes.map((c) => ({
          id: c.id,
          discipline_code: c.disciplineCode,
          discipline_name: c.disciplineName,
          class_code: c.classCode,
          teachers: c.teachers,
          classroom: c.classroom,
          schedule_code: c.scheduleCode,
          schedule_description: c.scheduleDescription ?? null,
          date_range: c.dateRange ?? null,
          schedule_slots: c.scheduleSlots.map((s) => ({
            day: s.day,
            day_name: s.dayName,
            shift: s.shift,
            period: s.period,
            time_range: s.timeRange,
            global_slot_index: s.globalSlotIndex,
          })),
          vacancies: c.vacancies ?? null,
          occupied: c.occupied ?? null,
        })),
        preferenceShift ?? null,
      );

      if (response.status === "error") {
        throw new Error(response.error);
      }
      const rawOptions = response.data;

      if (rawOptions && rawOptions.length > 0) {
        return rawOptions.map((opt: RawScheduleOption) => ({
          id: opt.id,
          hasConflict: opt.has_conflict,
          conflicts: opt.conflicts || [],
          score: opt.score || 0,
          classes: (opt.classes || []).map((c: RawScrapedClass) => ({
            id: c.id,
            disciplineCode: c.discipline_code,
            disciplineName: c.discipline_name,
            classCode: c.class_code,
            teachers: c.teachers || [],
            classroom: c.classroom || "A definir",
            scheduleCode: c.schedule_code,
            scheduleDescription: c.schedule_description ?? undefined,
            dateRange: c.date_range ?? undefined,
            scheduleSlots: (c.schedule_slots || []).map(
              (s: RawScheduleSlot) => ({
                day: s.day,
                dayName: s.day_name,
                shift: s.shift as ScheduleSlot["shift"],
                period: s.period,
                timeRange: s.time_range,
                globalSlotIndex: s.global_slot_index,
              }),
            ),
            vacancies: c.vacancies ?? undefined,
            occupied: c.occupied ?? undefined,
          })),
        }));
      }
    } catch (e) {
      console.warn(
        "[TauriGradeRepository] Falha ao resolver grade via Tauri, usando solver local:",
        e,
      );
    }

    return this.fallbackRepo.solveSchedules(classes, preferenceShift);
  }

  async saveGrade(grade: SavedGrade): Promise<void> {
    await this.saveGradesBatch([grade]);
  }

  async saveGradesBatch(grades: SavedGrade[]): Promise<void> {
    if (grades.length === 0) return;
    const db = await this.getDb();
    if (!db) {
      if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
        throw new Error(
          "Banco de dados local indisponível no momento. Tente salvar novamente.",
        );
      }
      for (const grade of grades) {
        inMemorySavedGrades.set(grade.semester, grade);
        inMemoryLatestGrade = grade;
      }
      return;
    }

    const CHUNK_SIZE = 25;
    for (let i = 0; i < grades.length; i += CHUNK_SIZE) {
      const chunk = grades.slice(i, i + CHUNK_SIZE);
      const params: (string | number | null)[] = [];
      const placeholders = chunk
        .map((grade) => {
          const base = params.length;
          params.push(
            grade.id,
            grade.name,
            grade.semester,
            JSON.stringify(grade.selectedClasses),
            grade.updatedAt,
          );
          return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5})`;
        })
        .join(", ");

      await db.execute(
        `INSERT OR REPLACE INTO saved_grades (id, name, semester, data, updated_at) VALUES ${placeholders}`,
        params,
      );
    }

    for (const grade of grades) {
      inMemorySavedGrades.set(grade.semester, grade);
      inMemoryLatestGrade = grade;
    }
  }

  async getSavedGrade(semester?: string): Promise<SavedGrade | null> {
    const db = await this.getDb();
    if (db) {
      try {
        const query = semester
          ? `SELECT id, name, semester, data, updated_at FROM saved_grades WHERE semester = $1 ORDER BY updated_at DESC LIMIT 1`
          : `SELECT id, name, semester, data, updated_at FROM saved_grades ORDER BY updated_at DESC LIMIT 1`;
        const params = semester ? [semester] : [];
        const rows = await db.select<
          {
            id: string;
            name: string;
            semester: string;
            data: string;
            updated_at: string;
          }[]
        >(query, params);
        if (rows && rows.length > 0) {
          const row = rows[0];
          const loaded: SavedGrade = {
            id: row.id,
            name: row.name,
            semester: row.semester,
            selectedClasses: parseSavedGradeClassesJson(row.data),
            updatedAt: row.updated_at,
          };
          inMemorySavedGrades.set(loaded.semester, loaded);
          return loaded;
        }
      } catch (e) {
        console.warn("[TauriGradeRepository] Falha ao ler grade do SQLite:", e);
      }
    }
    if (semester) {
      return inMemorySavedGrades.get(semester) ?? null;
    }
    return inMemoryLatestGrade;
  }

  async clearSavedGrade(semester?: string): Promise<void> {
    if (semester) {
      inMemorySavedGrades.delete(semester);
      if (inMemoryLatestGrade?.semester === semester) {
        inMemoryLatestGrade = null;
      }
    } else {
      inMemorySavedGrades.clear();
      inMemoryLatestGrade = null;
    }
    const db = await this.getDb();
    if (db) {
      try {
        if (semester) {
          await db.execute("DELETE FROM saved_grades WHERE semester = $1", [
            semester,
          ]);
        } else {
          await db.execute("DELETE FROM saved_grades");
        }
      } catch (e) {
        console.warn("[TauriGradeRepository] Falha ao limpar saved_grades:", e);
      }
    }
  }
}
