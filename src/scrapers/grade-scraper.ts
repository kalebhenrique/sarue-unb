import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import {
  CookieJar,
  USER_AGENT,
  decodeHtmlEntities,
  parseScheduleCode,
  parseScheduleField,
  fetchWithRetry,
  type ScheduleSlot,
} from "./utils.ts";

export interface Department {
  id: string;
  name: string;
}

export interface SemesterOption {
  value: string;
  year: string;
  period: string;
  label: string;
  is_current?: boolean;
  has_classes?: boolean;
}

export interface ScraperCalendarHint {
  year: string;
  period: string;
  periodoLetivo?: { fim?: string };
  periodoAulas?: { fim?: string };
}

function getBrasiliaDateIso(refDate: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(refDate);
}

function formatScraperSemesterLabel(year: string, period: string): string {
  return period === "4"
    ? `${year} • Férias de Verão`
    : `${year} • ${period}º semestre`;
}

function getCalendarHintEndIso(cal?: ScraperCalendarHint): string | null {
  return cal?.periodoLetivo?.fim || cal?.periodoAulas?.fim || null;
}

export function filterPublishableSemesters(
  candidates: SemesterOption[],
  semestersSummary: Record<
    string,
    { total_disciplines: number; total_classes: number }
  >,
  calendars: ScraperCalendarHint[] = [],
  refDate: Date = new Date(),
): SemesterOption[] {
  const todayIso = getBrasiliaDateIso(refDate);
  const calByKey = new Map<string, ScraperCalendarHint>();
  for (const cal of calendars) {
    calByKey.set(`${cal.year}-${cal.period}`, cal);
  }

  const currentSem = candidates.find((s) => s.is_current);
  const withClasses = candidates
    .filter((s) => s.period === "1" || s.period === "2" || s.period === "4")
    .filter((s) => (semestersSummary[s.value]?.total_disciplines ?? 0) > 0)
    .map((s) => ({
      ...s,
      label: formatScraperSemesterLabel(s.year, s.period),
      has_classes: true,
    }));

  const activeOnly = withClasses.filter((s) => {
    const cal = calByKey.get(s.value);
    const endIso = getCalendarHintEndIso(cal);
    if (endIso && todayIso > endIso) return false;

    // Descarta semestres regulares anteriores ao semestre corrente (ex.: 2026.1 durante 2026.2)
    if (
      currentSem &&
      s.period !== "4" &&
      !s.is_current &&
      (Number(s.year) < Number(currentSem.year) ||
        (Number(s.year) === Number(currentSem.year) &&
          Number(s.period) < Number(currentSem.period)))
    ) {
      return false;
    }

    return true;
  });

  const result = activeOnly.length > 0 ? activeOnly : withClasses;
  return result.sort(
    (a, b) =>
      Number(a.year) - Number(b.year) || Number(a.period) - Number(b.period),
  );
}

async function loadCalendarHints(outDir: string): Promise<ScraperCalendarHint[]> {
  const localCandidates = [
    path.join(outDir, "calendars.json"),
    path.resolve("public", "data", "calendars.json"),
  ];
  for (const filePath of localCandidates) {
    try {
      const raw = JSON.parse(await fs.readFile(filePath, "utf-8"));
      if (Array.isArray(raw) && raw.length > 0) return raw;
    } catch {}
  }
  try {
    const out = execFileSync("git", ["show", "origin/gh-pages:data/calendars.json"], {
      maxBuffer: 10 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    }).toString("utf-8");
    const raw = JSON.parse(out);
    if (Array.isArray(raw) && raw.length > 0) return raw;
  } catch {}
  return [];
}

export interface ScrapedClass {
  id: string;
  discipline_code: string;
  discipline_name: string;
  class_code: string;
  teachers: string[];
  classroom: string;
  schedule_code: string;
  schedule_description?: string;
  date_range?: string;
  schedule_slots: ScheduleSlot[];
  vacancies?: number;
  occupied?: number;
}

export interface ScrapedDiscipline {
  code: string;
  name: string;
  department_id: string;
  classes: ScrapedClass[];
  acronym?: string;
  acronyms?: string[];
}

export interface ProfessorDegree {
  level: string;
  start_year?: string;
  end_year?: string;
  course?: string;
  institution?: string;
}

export interface ProfessorTaughtDiscipline {
  semester: string;
  code: string;
  name?: string;
  occurrences: number;
}

export interface ScrapedProfessor {
  id: string;
  siape?: string;
  name: string;
  department_id: string;
  department_name: string;
  department_ids: string[];
  discipline_codes: string[];
  photo_url?: string;
  sigaa_url?: string;
  lattes_url?: string;
  email?: string;
  description?: string;
  interests?: string;
  education?: ProfessorDegree[];
  taught_disciplines?: ProfessorTaughtDiscipline[];
}

const STOPWORDS = new Set([
  "de",
  "da",
  "do",
  "das",
  "dos",
  "e",
  "a",
  "o",
  "as",
  "os",
  "em",
  "no",
  "na",
  "nos",
  "nas",
  "para",
  "por",
  "com",
  "sob",
  "sobre",
  "ao",
  "aos",
  "à",
  "às",
]);

const ROMAN_TO_ARABIC: Record<string, string> = {
  I: "1",
  II: "2",
  III: "3",
  IV: "4",
  V: "5",
  VI: "6",
  VII: "7",
  VIII: "8",
  IX: "9",
  X: "10",
};

const ARABIC_TO_ROMAN: Record<string, string> = {
  "1": "I",
  "2": "II",
  "3": "III",
  "4": "IV",
  "5": "V",
  "6": "VI",
  "7": "VII",
  "8": "VIII",
  "9": "IX",
  "10": "X",
};

/**
 * Cria siglas associadas para disciplinas removendo preposições e tratando números/algarismos romanos.
 * Ex: "Cálculo 1" -> { acronym: "C1", acronyms: ["C1", "CI"] }
 *     "Organização e Arquitetura de Computações" -> { acronym: "OAC", acronyms: ["OAC"] }
 *     "Sistemas Digitais" -> { acronym: "SD", acronyms: ["SD"] }
 *     "Introdução a Sociologia" -> { acronym: "IS", acronyms: ["IS"] }
 */
export function generateAcronyms(name: string): {
  acronym: string;
  acronyms: string[];
} {
  const cleaned = name
    .replace(/\s*\(\d+h\).*$/i, "")
    .replace(/[-–—/\\()]/g, " ")
    .trim();

  const tokens = cleaned.split(/\s+/).filter((t) => t.length > 0);
  const filtered = tokens.filter((t) => {
    const norm = t
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    return !STOPWORDS.has(norm);
  });

  if (filtered.length < 2) {
    if (filtered.length === 1 && /^\w+\d+$/i.test(filtered[0])) {
      const ac = filtered[0].toUpperCase();
      return { acronym: ac, acronyms: [ac] };
    }
    return { acronym: "", acronyms: [] };
  }

  const mainLetters: string[] = [];
  const altLetters: string[] = [];

  for (const t of filtered) {
    if (/^\d+$/.test(t)) {
      mainLetters.push(t);
      const roman = ARABIC_TO_ROMAN[t];
      altLetters.push(roman || t);
    } else if (/^(I|II|III|IV|V|VI|VII|VIII|IX|X)$/i.test(t)) {
      const upper = t.toUpperCase();
      const arabic = ROMAN_TO_ARABIC[upper];
      mainLetters.push(arabic || upper);
      altLetters.push(upper);
    } else {
      const ch = t[0]
        .toUpperCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
      if (/[A-Z0-9]/.test(ch)) {
        mainLetters.push(ch);
        altLetters.push(ch);
      }
    }
  }

  const primary = mainLetters.join("");
  const secondary = altLetters.join("");
  const set = new Set<string>();
  if (primary) set.add(primary);
  if (secondary) set.add(secondary);

  return {
    acronym: primary,
    acronyms: Array.from(set),
  };
}

const SIGAA_HOME_URL = "https://sigaa.unb.br/sigaa/public/home.jsf";
const SIGAA_TURMAS_URL =
  "https://sigaa.unb.br/sigaa/public/turmas/listar.jsf?aba=p-ensino";
const SIGAA_POST_URL = "https://sigaa.unb.br/sigaa/public/turmas/listar.jsf";
const SIGAA_DOCENTES_URL =
  "https://sigaa.unb.br/sigaa/public/docente/busca_docentes.jsf?aba=p-academico";
const SIGAA_DOCENTES_POST_URL =
  "https://sigaa.unb.br/sigaa/public/docente/busca_docentes.jsf";

export class GradeScraper {
  private jar = new CookieJar();

  async initSession(): Promise<string> {
    const resHome = await fetchWithRetry(SIGAA_HOME_URL, {
      headers: { "User-Agent": USER_AGENT },
    });
    this.jar.update(resHome.headers);

    const resTurmas = await fetchWithRetry(SIGAA_TURMAS_URL, {
      headers: {
        "User-Agent": USER_AGENT,
        Cookie: this.jar.header(),
        Referer: SIGAA_HOME_URL,
      },
    });
    this.jar.update(resTurmas.headers);
    return resTurmas.text();
  }

  parseDepartments(html: string): Department[] {
    const selectMatch = html.match(
      /<select[^>]+name="formTurma:inputDepto"[^>]*>([\s\S]*?)<\/select>/i,
    );
    if (!selectMatch) return [];

    const optionRegex = /<option[^>]+value="([^"]+)"[^>]*>([^<]+)<\/option>/g;
    const departments: Department[] = [];
    let m: RegExpExecArray | null;

    while ((m = optionRegex.exec(selectMatch[1])) !== null) {
      const id = m[1].trim();
      const name = decodeHtmlEntities(m[2].trim());
      if (id && id !== "0" && name) {
        departments.push({ id, name });
      }
    }

    return departments;
  }

  parseSemesters(
    html: string,
    refDate: Date = new Date(),
    calendars: ScraperCalendarHint[] = [],
  ): SemesterOption[] {
    const anoMatch = html.match(
      /<input[^>]+name="formTurma:inputAno"[^>]+value="([^"]+)"/i,
    );
    const currentYear = anoMatch
      ? anoMatch[1].trim()
      : String(refDate.getFullYear());
    const yNum = parseInt(currentYear, 10) || refDate.getFullYear();

    const periodoMatch = html.match(
      /<select[^>]+name="formTurma:inputPeriodo"[^>]*>([\s\S]*?)<\/select>/i,
    );
    let selectedPeriod = "2";

    if (periodoMatch) {
      const optRegex = /<option[^>]+value="([^"]+)"([^>]*)>([^<]*)<\/option>/g;
      let m: RegExpExecArray | null;
      while ((m = optRegex.exec(periodoMatch[1])) !== null) {
        if (m[2].includes("selected")) {
          selectedPeriod = m[1].trim();
        }
      }
    }

    const validPeriods = new Set(["1", "2", "4"]);
    const semesters: SemesterOption[] = [];

    if (periodoMatch) {
      const optRegex = /<option[^>]+value="([^"]+)"([^>]*)>([^<]*)<\/option>/g;
      let m: RegExpExecArray | null;
      while ((m = optRegex.exec(periodoMatch[1])) !== null) {
        const period = m[1].trim();
        if (!validPeriods.has(period)) continue;
        semesters.push({
          value: `${currentYear}-${period}`,
          year: currentYear,
          period,
          label: formatScraperSemesterLabel(currentYear, period),
          is_current: period === selectedPeriod,
        });
      }
    }

    // Fallback quando o select não é parseável: assume o par atual + próximo regular
    const currentPeriod =
      selectedPeriod === "1" || selectedPeriod === "2" ? selectedPeriod : "2";
    if (semesters.length === 0) {
      semesters.push({
        value: `${currentYear}-${currentPeriod}`,
        year: currentYear,
        period: currentPeriod,
        label: formatScraperSemesterLabel(currentYear, currentPeriod),
        is_current: true,
      });
    } else if (!semesters.some((s) => s.is_current)) {
      const current = semesters.find((s) => s.period === currentPeriod);
      if (current) current.is_current = true;
    }

    // Na virada de ano (SIGAA já em Y.1), o verão (Y-1).4 ainda acontece em Jan–Fev de Y.
    if (currentPeriod === "1") {
      const prevYear = String(yNum - 1);
      const prevSummerKey = `${prevYear}-4`;
      const prevSummerCal = calendars.find(
        (c) => c.year === prevYear && c.period === "4",
      );
      const endIso = getCalendarHintEndIso(prevSummerCal);
      const todayIso = getBrasiliaDateIso(refDate);
      const isPrevSummerActive = endIso
        ? todayIso <= endIso
        : refDate.getMonth() <= 2;

      if (isPrevSummerActive && !semesters.some((s) => s.value === prevSummerKey)) {
        semesters.push({
          value: prevSummerKey,
          year: prevYear,
          period: "4",
          label: formatScraperSemesterLabel(prevYear, "4"),
          is_current: false,
        });
      }
    }

    const nextPeriod: { year: string; period: string } =
      currentPeriod === "1"
        ? { year: currentYear, period: "2" }
        : { year: String(yNum + 1), period: "1" };
    const nextValue = `${nextPeriod.year}-${nextPeriod.period}`;
    if (!semesters.some((s) => s.value === nextValue)) {
      semesters.push({
        value: nextValue,
        year: nextPeriod.year,
        period: nextPeriod.period,
        label: formatScraperSemesterLabel(nextPeriod.year, nextPeriod.period),
        is_current: false,
      });
    }

    return semesters.sort(
      (a, b) =>
        Number(a.year) - Number(b.year) || Number(a.period) - Number(b.period),
    );
  }

  async scrapeDepartment(
    deptId: string,
    year: string,
    period: string,
    initialHtml?: string,
  ): Promise<ScrapedDiscipline[]> {
    let html = initialHtml;
    if (!html) {
      html = await this.initSession();
    }

    const vsMatch = html.match(
      /name="javax\.faces\.ViewState"[^>]*value="([^"]+)"/i,
    );
    const viewState = vsMatch ? vsMatch[1] : "j_id1";

    let btnName = "formTurma:j_id_jsp_1370969402_11";
    const btnMatch =
      html.match(/<input[^>]+name="([^"]+)"[^>]+value="Buscar"/i) ||
      html.match(/<input[^>]+value="Buscar"[^>]+name="([^"]+)"/i);
    if (btnMatch) {
      btnName = btnMatch[1];
    }

    const body = new URLSearchParams({
      formTurma: "formTurma",
      "formTurma:inputNivel": "",
      "formTurma:inputDepto": deptId,
      "formTurma:inputAno": year,
      "formTurma:inputPeriodo": period,
      [btnName]: "Buscar",
      "javax.faces.ViewState": viewState,
    });

    const res = await fetchWithRetry(SIGAA_POST_URL, {
      method: "POST",
      headers: {
        "User-Agent": USER_AGENT,
        Cookie: this.jar.header(),
        Referer: SIGAA_TURMAS_URL,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });
    this.jar.update(res.headers);

    const postHtml = await res.text();
    return this.parseClassesTable(postHtml, deptId);
  }

  parseClassesTable(html: string, deptId: string): ScrapedDiscipline[] {
    const tableMatch = html.match(
      /<table[^>]+class="listagem"[^>]*>([\s\S]*?)<\/table>/i,
    );
    if (!tableMatch) return [];

    const tableHtml = tableMatch[1];
    const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    const disciplines: ScrapedDiscipline[] = [];

    let currentCode = "";
    let currentName = "";
    let currentClasses: ScrapedClass[] = [];

    let rowMatch: RegExpExecArray | null;
    while ((rowMatch = rowRegex.exec(tableHtml)) !== null) {
      const rowContent = rowMatch[1];

      // Título da disciplina
      const titleMatch = rowContent.match(
        /<span[^>]+class="tituloDisciplina"[^>]*>([\s\S]*?)<\/span>/i,
      );
      if (titleMatch) {
        if (currentCode && currentClasses.length > 0) {
          const { acronym, acronyms } = generateAcronyms(currentName);
          disciplines.push({
            code: currentCode,
            name: currentName,
            department_id: deptId,
            classes: currentClasses,
            acronym: acronym || undefined,
            acronyms: acronyms.length > 0 ? acronyms : undefined,
          });
          currentClasses = [];
        }

        const rawTitle = decodeHtmlEntities(titleMatch[1]);
        const cleanTitle = rawTitle.replace(/^[-–—\s]+|[-–—\s]+$/g, "");
        const parts = cleanTitle.split(/\s*[-–—]\s*/);
        if (parts.length >= 2) {
          currentCode = parts[0].trim();
          currentName = parts[1].replace(/\s*\(\d+h\).*$/i, "").trim();
        } else {
          currentCode = cleanTitle.trim();
          currentName = cleanTitle.trim();
        }
        continue;
      }

      // Linha de turma (linhaPar / linhaImpar)
      if (
        rowMatch[0].includes("linhaPar") ||
        rowMatch[0].includes("linhaImpar")
      ) {
        const tdRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
        const tds: string[] = [];
        let tdMatch: RegExpExecArray | null;
        while ((tdMatch = tdRegex.exec(rowContent)) !== null) {
          tds.push(decodeHtmlEntities(tdMatch[1]));
        }

        if (tds.length >= 4) {
          const classCode = tds[0].replace(/<[^>]+>/g, "").trim();
          const teachersRaw = tds[2].replace(/<[^>]+>/g, "").trim();
          const scheduleRaw = tds[3].replace(/<[^>]+>/g, "").trim();

          // No SIGAA:
          // tds[0]: Código da turma
          // tds[1]: Ano-Período
          // tds[2]: Docente
          // tds[3]: Horário (código e horários brutos)
          // tds[4]: Célula auxiliar (devido a colspan="2" no cabeçalho)
          // tds[5]: Qtde Vagas Ofertadas (capacidade total)
          // tds[6]: Qtde Vagas Ocupadas (vagas ocupadas reais)
          // tds[7]: Local
          let vacancies: number | undefined;
          let occupied: number | undefined;
          let classroom = "A definir";

          if (tds.length >= 7) {
            const v5 = parseInt(tds[5].replace(/<[^>]+>/g, "").trim(), 10);
            const v6 = parseInt(tds[6].replace(/<[^>]+>/g, "").trim(), 10);
            if (!isNaN(v5) && !isNaN(v6)) {
              vacancies = v5;
              occupied = v6;
              classroom =
                tds.length >= 8
                  ? tds[7].replace(/<[^>]+>/g, "").trim() || "A definir"
                  : "A definir";
            } else {
              // Fallback caso a tabela não tenha a coluna vazia de colspan
              const v4 = parseInt(tds[4].replace(/<[^>]+>/g, "").trim(), 10);
              const v5Alt = parseInt(tds[5].replace(/<[^>]+>/g, "").trim(), 10);
              if (!isNaN(v4) && !isNaN(v5Alt)) {
                vacancies = v4;
                occupied = v5Alt;
                classroom =
                  tds.length >= 7
                    ? tds[6].replace(/<[^>]+>/g, "").trim() || "A definir"
                    : "A definir";
              }
            }
          }

          // Professores
          const teachers = teachersRaw
            .split(")")
            .map((p) => p.split("(")[0].trim())
            .filter((p) => p.length > 0);

          const { schedule_code, date_range, schedule_description } =
            parseScheduleField(scheduleRaw);
          const schedule_slots = parseScheduleCode(schedule_code);

          const sc: ScrapedClass = {
            id: `${currentCode}-${classCode}`,
            discipline_code: currentCode,
            discipline_name: currentName,
            class_code: classCode,
            teachers: teachers.length > 0 ? teachers : ["A definir"],
            classroom,
            schedule_code,
            schedule_description,
            date_range,
            schedule_slots,
            vacancies: isNaN(vacancies || NaN) ? undefined : vacancies,
            occupied: isNaN(occupied || NaN) ? undefined : occupied,
          };

          currentClasses.push(sc);
        }
      }
    }

    if (currentCode && currentClasses.length > 0) {
      const { acronym, acronyms } = generateAcronyms(currentName);
      disciplines.push({
        code: currentCode,
        name: currentName,
        department_id: deptId,
        classes: currentClasses,
        acronym: acronym || undefined,
        acronyms: acronyms.length > 0 ? acronyms : undefined,
      });
    }

    return disciplines;
  }

  async initDocentesSession(): Promise<string> {
    const resHome = await fetchWithRetry(SIGAA_HOME_URL, {
      headers: { "User-Agent": USER_AGENT },
    });
    this.jar.update(resHome.headers);

    const resDocentes = await fetchWithRetry(SIGAA_DOCENTES_URL, {
      headers: {
        "User-Agent": USER_AGENT,
        Cookie: this.jar.header(),
        Referer: SIGAA_HOME_URL,
      },
    });
    this.jar.update(resDocentes.headers);
    return resDocentes.text();
  }

  parseDocenteDepartments(html: string): Department[] {
    const selectMatch = html.match(
      /<select[^>]+name="form:departamento"[^>]*>([\s\S]*?)<\/select>/i,
    );
    if (!selectMatch) return [];

    const optionRegex = /<option[^>]+value="([^"]+)"[^>]*>([^<]+)<\/option>/g;
    const departments: Department[] = [];
    let m: RegExpExecArray | null;

    while ((m = optionRegex.exec(selectMatch[1])) !== null) {
      const id = m[1].trim();
      const name = decodeHtmlEntities(m[2].trim());
      if (id && id !== "0" && name) {
        departments.push({ id, name });
      }
    }

    return departments;
  }

  async scrapeDocentesDepartment(
    deptId: string,
    deptName: string,
    initialHtml?: string,
  ): Promise<ScrapedProfessor[]> {
    let html = initialHtml;
    if (!html) {
      html = await this.initDocentesSession();
    }

    const vsMatch = html.match(
      /name="javax\.faces\.ViewState"[^>]*value="([^"]+)"/i,
    );
    const viewState = vsMatch ? vsMatch[1] : "j_id1";

    let btnName = "form:buscar";
    const btnMatch =
      html.match(/<input[^>]+name="([^"]+)"[^>]+value="Buscar"/i) ||
      html.match(/<input[^>]+value="Buscar"[^>]+name="([^"]+)"/i);
    if (btnMatch) {
      btnName = btnMatch[1];
    }

    const body = new URLSearchParams({
      form: "form",
      "form:nome": "",
      "form:departamento": deptId,
      [btnName]: "Buscar",
      "javax.faces.ViewState": viewState,
    });

    const res = await fetchWithRetry(SIGAA_DOCENTES_POST_URL, {
      method: "POST",
      headers: {
        "User-Agent": USER_AGENT,
        Cookie: this.jar.header(),
        Referer: SIGAA_DOCENTES_URL,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });
    this.jar.update(res.headers);

    const postHtml = await res.text();
    return this.parseDocentesTable(postHtml, deptId, deptName);
  }

  parseDocentesTable(
    html: string,
    deptId: string,
    fallbackDeptName: string,
  ): ScrapedProfessor[] {
    const tableMatch = html.match(
      /<table[^>]+class="listagem"[^>]*>([\s\S]*?)<\/table>/i,
    );
    if (!tableMatch) return [];

    const tableHtml = tableMatch[1];
    const rowRegex =
      /<tr[^>]+class="linha(?:Par|Impar)[^"]*"[^>]*>([\s\S]*?)<\/tr>/gi;
    const professors: ScrapedProfessor[] = [];

    let rowMatch: RegExpExecArray | null;
    while ((rowMatch = rowRegex.exec(tableHtml)) !== null) {
      const rowContent = rowMatch[1];

      const nameMatch = rowContent.match(
        /<span[^>]+class="nome"[^>]*>([\s\S]*?)<\/span>/i,
      );
      if (!nameMatch) continue;

      const rawName = decodeHtmlEntities(
        nameMatch[1].replace(/<[^>]+>/g, "").trim(),
      );
      if (!rawName) continue;

      const deptMatch = rowContent.match(
        /<span[^>]+class="departamento"[^>]*>([\s\S]*?)<\/span>/i,
      );
      const deptName = deptMatch
        ? decodeHtmlEntities(deptMatch[1].replace(/<[^>]+>/g, "").trim())
        : fallbackDeptName;

      const siapeMatch = rowContent.match(/portal\.jsf\?siape=(\d+)/i);
      const siape = siapeMatch ? siapeMatch[1].trim() : undefined;

      const imgMatch = rowContent.match(/<img[^>]+src="([^"]+)"/i);
      const rawImg = imgMatch ? imgMatch[1].trim() : undefined;
      const photoUrl =
        rawImg && !rawImg.includes("no_picture")
          ? rawImg.startsWith("http")
            ? rawImg
            : `https://sigaa.unb.br${rawImg}`
          : undefined;

      const normKey = rawName
        .toUpperCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, " ")
        .trim();

      professors.push({
        id: siape || `prof-${deptId}-${normKey.replace(/[^A-Z0-9]/g, "-")}`,
        siape,
        name: rawName,
        department_id: deptId,
        department_name: deptName || fallbackDeptName,
        department_ids: [deptId],
        discipline_codes: [],
        photo_url: photoUrl,
      });
    }

    return professors;
  }

  static buildProfessorsCatalog(
    directoryProfessors: ScrapedProfessor[],
    allDisciplines: ScrapedDiscipline[],
    departments: Department[],
  ): ScrapedProfessor[] {
    const deptNameById = new Map<string, string>(
      departments.map((d) => [d.id, d.name]),
    );

    const norm = (v: string) =>
      v
        .toUpperCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^A-Z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    const byNormName = new Map<string, ScrapedProfessor>();

    for (const p of directoryProfessors) {
      const key = norm(p.name);
      if (!key) continue;
      const existing = byNormName.get(key);
      if (existing) {
        if (!existing.siape && p.siape) existing.siape = p.siape;
        if (!existing.photo_url && p.photo_url)
          existing.photo_url = p.photo_url;
        for (const dId of p.department_ids) {
          if (!existing.department_ids.includes(dId)) {
            existing.department_ids.push(dId);
          }
        }
      } else {
        byNormName.set(key, {
          ...p,
          department_ids: [...p.department_ids],
          discipline_codes: [...p.discipline_codes],
        });
      }
    }

    // Cruza com todos os docentes que lecionam turmas em classes.json
    for (const disc of allDisciplines) {
      const code = disc.code.trim().toUpperCase();
      const deptId = disc.department_id;
      const deptName = deptNameById.get(deptId) || "UnB";

      for (const cls of disc.classes || []) {
        for (const rawTeacher of cls.teachers || []) {
          const cleanName = rawTeacher.trim();
          if (!cleanName || cleanName.toUpperCase() === "A DEFINIR") continue;

          const key = norm(cleanName);
          if (!key) continue;

          const existing = byNormName.get(key);
          if (existing) {
            if (!existing.discipline_codes.includes(code)) {
              existing.discipline_codes.push(code);
            }
            if (deptId && !existing.department_ids.includes(deptId)) {
              existing.department_ids.push(deptId);
            }
          } else {
            byNormName.set(key, {
              id: `prof-${deptId}-${key.replace(/\s+/g, "-")}`,
              name: cleanName,
              department_id: deptId,
              department_name: deptName,
              department_ids: deptId ? [deptId] : [],
              discipline_codes: [code],
            });
          }
        }
      }
    }

    return Array.from(byNormName.values()).sort((a, b) =>
      a.name.localeCompare(b.name, "pt-BR"),
    );
  }

  static parseProfessorProfileHtml(
    siape: string,
    sigaaUrl: string,
    profileHtml: string,
    disciplinesHtml?: string,
  ): Partial<ScrapedProfessor> | null {
    const profileSectionMatch = profileHtml.match(
      /<div[^>]*id=["']perfil-docente["'][^>]*>([\s\S]*?)(?=<div[^>]*id=["']contato["']|<\/body>|$)/i,
    );
    if (!profileSectionMatch) {
      return null;
    }

    const normalizeKey = (text: string) =>
      decodeHtmlEntities(text)
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();

    const cleanFieldText = (rawHtml: string, multiline = false): string | undefined => {
      const strippedTags = rawHtml
        .replace(/<br\s*\/?>/gi, multiline ? "\n" : " ")
        .replace(/<[^>]+>/g, " ");
      const cleaned = multiline
        ? strippedTags
            .split("\n")
            .map((line) => decodeHtmlEntities(line).replace(/\s+/g, " ").trim())
            .filter(Boolean)
            .join("\n")
        : decodeHtmlEntities(strippedTags).replace(/\s+/g, " ").trim();
      if (!cleaned) return undefined;
      const key = normalizeKey(cleaned);
      if (
        key === "nao informado" ||
        key === "nao informada" ||
        key === "nao informados" ||
        key === "nao informadas" ||
        key === "link nao informado"
      ) {
        return undefined;
      }
      return cleaned;
    };

    const findDlDd = (sectionHtml: string, labelPrefix: string): string | undefined => {
      const dlRegex = /<dl[^>]*>([\s\S]*?)<\/dl>/gi;
      let m: RegExpExecArray | null;
      while ((m = dlRegex.exec(sectionHtml)) !== null) {
        const dtMatch = m[1].match(/<dt[^>]*>([\s\S]*?)<\/dt>/i);
        const ddMatch = m[1].match(/<dd[^>]*>([\s\S]*?)<\/dd>/i);
        if (!dtMatch || !ddMatch) continue;
        const dtKey = normalizeKey(dtMatch[1].replace(/<[^>]+>/g, ""));
        if (dtKey.startsWith(labelPrefix)) {
          return ddMatch[1];
        }
      }
      return undefined;
    };

    const profileBlock = profileSectionMatch[1];
    const contactMatch = profileHtml.match(
      /<div[^>]*id=["']contato["'][^>]*>([\s\S]*?)<\/div>/i,
    );

    const lattesDd = findDlDd(profileBlock, "curriculo lattes");
    let lattesUrl: string | undefined;
    if (lattesDd) {
      const hrefMatch = lattesDd.match(/<a[^>]*href=["']([^"']+)["']/i);
      if (hrefMatch) {
        const href = decodeHtmlEntities(hrefMatch[1]).trim();
        if (href.startsWith("http://") || href.startsWith("https://")) {
          lattesUrl = href;
        } else if (href.startsWith("/")) {
          lattesUrl = `https://sigaa.unb.br${href}`;
        }
      }
    }

    const descriptionDd = findDlDd(profileBlock, "descricao pessoal");
    const description = descriptionDd ? cleanFieldText(descriptionDd, true) : undefined;

    const interestsDd = findDlDd(profileBlock, "areas de interesse");
    const interests = interestsDd ? cleanFieldText(interestsDd, false) : undefined;

    const emailDd = contactMatch
      ? findDlDd(contactMatch[1], "endereco eletronico")
      : undefined;
    const email = emailDd ? cleanFieldText(emailDd, false) : undefined;

    const LEVEL_LABELS: Record<string, string> = {
      graduacao: "Graduação",
      mestrado: "Mestrado",
      doutorado: "Doutorado",
      posdoutorado: "Pós-Doutorado",
      especializacao: "Especialização",
      aperfeicoamento: "Aperfeiçoamento",
      cursotecnicoprofissionalizante: "Curso Técnico Profissionalizante",
      ensinomediosegundograu: "Ensino Médio",
      ensinofundamentalprimeirograu: "Ensino Fundamental",
      livredocencia: "Livre Docência",
      mestradoprofissionalizante: "Mestrado Profissionalizante",
      residenciamedica: "Residência Médica",
    };

    const extractBalancedJson = (input: string): string | null => {
      const trimmed = input.trimStart();
      if (!trimmed.startsWith("{")) return null;
      let depth = 0;
      let inString = false;
      let escaped = false;
      for (let i = 0; i < trimmed.length; i++) {
        const ch = trimmed[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (ch === "\\") escaped = true;
          else if (ch === '"') inString = false;
          continue;
        }
        if (ch === '"') inString = true;
        else if (ch === "{") depth++;
        else if (ch === "}") {
          depth--;
          if (depth === 0) return trimmed.slice(0, i + 1);
        }
      }
      return null;
    };

    const cleanJsonStr = (val: unknown): string | undefined => {
      if (typeof val !== "string") return undefined;
      const decoded = decodeHtmlEntities(val).replace(/\s+/g, " ").trim();
      return decoded || undefined;
    };

    const education: ProfessorDegree[] = [];
    const curriculoMatch = profileHtml.match(/\bvar\s+curriculo\s*=\s*/);
    if (curriculoMatch && curriculoMatch.index !== undefined) {
      const jsonStr = extractBalancedJson(
        profileHtml.slice(curriculoMatch.index + curriculoMatch[0].length),
      );
      if (jsonStr) {
        try {
          const parsed = JSON.parse(jsonStr) as {
            dadosgerais?: {
              formacaoacademicatitulacao?: Record<string, Array<Record<string, unknown>>>;
            };
          };
          const formation = parsed?.dadosgerais?.formacaoacademicatitulacao;
          if (formation && typeof formation === "object") {
            for (const [sourceLevel, records] of Object.entries(formation)) {
              const level = LEVEL_LABELS[sourceLevel];
              if (!level || !Array.isArray(records)) continue;
              for (const rec of records) {
                if (!rec || typeof rec !== "object") continue;
                const course =
                  cleanJsonStr(rec.nomecurso) ||
                  (sourceLevel === "posdoutorado" ? "Pós-Doutorado" : undefined);
                education.push({
                  level,
                  start_year: cleanJsonStr(rec.anodeinicio),
                  end_year: cleanJsonStr(rec.anodeconclusao),
                  course,
                  institution: cleanJsonStr(rec.nomeinstituicao),
                });
              }
            }
          }
        } catch {
          // JSON malformado no SIGAA: segue sem formação
        }
      }
    }

    const taughtDisciplines: ProfessorTaughtDiscipline[] = [];
    if (disciplinesHtml) {
      const discSection = disciplinesHtml.match(
        /<div[^>]*id=["']turmas-graduacao["'][^>]*>([\s\S]*?)<\/table>/i,
      );
      if (discSection) {
        const grouped = new Map<
          string,
          { semester: string; code: string; name?: string; occurrences: number }
        >();
        let currentSemester: string | undefined;
        const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
        let trMatch: RegExpExecArray | null;
        while ((trMatch = trRegex.exec(discSection[1])) !== null) {
          const rowHtml = trMatch[1];
          const periodMatch = rowHtml.match(
            /<td[^>]*class=["'][^"']*anoPeriodo[^"']*["'][^>]*>([\s\S]*?)<\/td>/i,
          );
          if (periodMatch) {
            const sem = decodeHtmlEntities(periodMatch[1].replace(/<[^>]+>/g, ""))
              .replace(/\s+/g, " ")
              .trim();
            if (sem) currentSemester = sem;
            continue;
          }
          const codeMatch = rowHtml.match(
            /<td[^>]*class=["'][^"']*codigo[^"']*["'][^>]*>([\s\S]*?)<\/td>/i,
          );
          if (codeMatch && currentSemester) {
            const code = decodeHtmlEntities(codeMatch[1].replace(/<[^>]+>/g, ""))
              .replace(/\s+/g, " ")
              .trim();
            if (!code) continue;
            const tds = [...rowHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(
              (m) =>
                decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ""))
                  .replace(/\s+/g, " ")
                  .trim(),
            );
            const name = tds[1] && tds[1] !== code ? tds[1] : undefined;
            const key = `${currentSemester}::${code}`;
            const existing = grouped.get(key);
            if (existing) {
              existing.occurrences += 1;
              if (!existing.name && name) existing.name = name;
            } else {
              grouped.set(key, {
                semester: currentSemester,
                code,
                name,
                occurrences: 1,
              });
            }
          }
        }
        taughtDisciplines.push(
          ...Array.from(grouped.values()).sort(
            (a, b) =>
              b.semester.localeCompare(a.semester) || a.code.localeCompare(b.code),
          ),
        );
      }
    }

    return {
      siape,
      sigaa_url: sigaaUrl,
      ...(lattesUrl ? { lattes_url: lattesUrl } : {}),
      ...(email ? { email } : {}),
      ...(description ? { description } : {}),
      ...(interests ? { interests } : {}),
      ...(education.length > 0 ? { education } : {}),
      ...(taughtDisciplines.length > 0
        ? { taught_disciplines: taughtDisciplines }
        : {}),
    };
  }

  async scrapeProfessorProfile(
    siape: string,
  ): Promise<Partial<ScrapedProfessor> | null> {
    const trimmed = siape.trim();
    if (!/^\d{1,12}$/.test(trimmed)) return null;

    const jar = new CookieJar();
    const sigaaUrl = `https://sigaa.unb.br/sigaa/public/docente/portal.jsf?siape=${trimmed}`;
    const disciplinesUrl = `https://sigaa.unb.br/sigaa/public/docente/disciplinas.jsf?siape=${trimmed}`;

    const headers = { "User-Agent": USER_AGENT };
    const profileResp = await fetchWithRetry(sigaaUrl, { headers }, 2);
    if (!profileResp.ok) return null;
    jar.update(profileResp.headers);
    const profileHtml = await profileResp.text();

    let disciplinesHtml: string | undefined;
    try {
      const cookieHeader = jar.header();
      const discHeaders: Record<string, string> = cookieHeader
        ? { ...headers, Cookie: cookieHeader }
        : headers;
      const discResp = await fetchWithRetry(disciplinesUrl, { headers: discHeaders }, 1);
      if (discResp.ok) {
        disciplinesHtml = await discResp.text();
      }
    } catch {
      // Disciplinas são opcionais se falharem
    }

    return GradeScraper.parseProfessorProfileHtml(
      trimmed,
      sigaaUrl,
      profileHtml,
      disciplinesHtml,
    );
  }
}

// Fallback seed departments
export const FALLBACK_DEPARTMENTS: Department[] = [
  { id: "508", name: "DEPTO CIÊNCIAS DA COMPUTAÇÃO - CIC" },
  { id: "518", name: "DEPARTAMENTO DE MATEMÁTICA - MAT" },
  { id: "514", name: "DEPTO ESTATÍSTICA - EST" },
  { id: "443", name: "DEPTO ENGENHARIA ELÉTRICA - ENE" },
  { id: "449", name: "DEPARTAMENTO DE ENGENHARIA MECÂNICA - ENM" },
  { id: "440", name: "DEPARTAMENTO DE ENGENHARIA CIVIL E AMBIENTAL - ENC" },
  { id: "524", name: "INSTITUTO DE FÍSICA - IF" },
  { id: "610", name: "INSTITUTO DE QUÍMICA - IQ" },
  { id: "327", name: "DEPTO ADMINISTRAÇÃO - ADM" },
  { id: "333", name: "DEPTO CIÊNCIAS CONTÁBEIS ATUARIAIS - CCA" },
  { id: "335", name: "DEPTO ECONOMIA - ECO" },
  { id: "673", name: "CAMPUS UNB GAMA - FGA" },
  { id: "672", name: "CAMPUS UNB CEILÂNDIA - FCE" },
  { id: "675", name: "CAMPUS UNB PLANALTINA - FUP" },
  { id: "401", name: "FACULDADE DE DIREITO - FD" },
  { id: "379", name: "FACULDADE DE MEDICINA - FM" },
];

export function assertPublishableGradeScrape(params: {
  isFullRun: boolean;
  usedFallbackDepartments: boolean;
  primarySemesterValue: string;
  primaryDisciplinesCount: number;
  semestersSummary: Record<string, { total_disciplines: number; total_classes: number }>;
}): void {
  if (!params.isFullRun) return;

  if (params.usedFallbackDepartments) {
    throw new Error(
      "Coleta completa abortada: falha ao obter departamentos ao vivo do SIGAA (fallback bloqueado para não sobrescrever o CDN).",
    );
  }

  if (params.primaryDisciplinesCount === 0) {
    throw new Error(
      `Coleta completa abortada: 0 disciplinas coletadas no semestre principal (${params.primarySemesterValue}).`,
    );
  }

  const totalAcrossSemesters = Object.values(params.semestersSummary).reduce(
    (acc, s) => acc + s.total_disciplines,
    0,
  );
  if (totalAcrossSemesters === 0) {
    throw new Error(
      "Coleta completa abortada: 0 disciplinas coletadas em todos os semestres.",
    );
  }
}

async function main() {
  const args = process.argv.slice(2);
  const getArg = (flag: string, def: string) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && args[idx + 1] ? args[idx + 1] : def;
  };

  const yearArg = getArg("--year", process.env.SCRAPER_YEAR || "");
  const periodArg = getArg("--period", process.env.SCRAPER_PERIOD || "");
  const scrapeAllSemesters =
    args.includes("--all-semesters") || (!yearArg && !periodArg);
  const defaultNow = new Date();
  const defaultYear = String(defaultNow.getFullYear());
  const defaultPeriod = defaultNow.getMonth() + 1 <= 6 ? "1" : "2";
  const year = yearArg || defaultYear;
  const period = periodArg || defaultPeriod;
  const outDir = path.resolve(
    getArg("--out-dir", process.env.OUTPUT_DIR || "./public/data"),
  );
  const targetDept = getArg("--dept", "");
  const limitStr = getArg("--limit", "");
  const limit = limitStr ? parseInt(limitStr, 10) : undefined;
  const isFullRun = !targetDept && !(limit && limit > 0);

  console.log(
    scrapeAllSemesters
      ? `[GradeScraper] Iniciando coleta multi-semestre (atual + próximo detectados do SIGAA)`
      : `[GradeScraper] Iniciando coleta de turmas: ano=${year}, período=${period}`,
  );
  console.log(`[GradeScraper] Diretório de saída: ${outDir}`);

  await fs.mkdir(outDir, { recursive: true });

  const scraper = new GradeScraper();
  const calendarHints = await loadCalendarHints(outDir);
  let departments: Department[] = [];
  let semesters: SemesterOption[] = [];
  let usedFallbackDepartments = false;

  try {
    const initialHtml = await scraper.initSession();
    departments = scraper.parseDepartments(initialHtml);
    semesters = scraper.parseSemesters(initialHtml, new Date(), calendarHints);
    console.log(
      `[GradeScraper] ${departments.length} departamentos e ${semesters.length} semestres candidatos obtidos do SIGAA.`,
    );
  } catch (err) {
    if (isFullRun) {
      throw new Error(
        `Falha ao coletar lista ao vivo de departamentos/semestres do SIGAA: ${err}. Abortando para não sobrescrever o CDN.`,
      );
    }
    console.warn(
      `[GradeScraper] Falha ao coletar lista ao vivo de departamentos/semestres: ${err}. Usando fallback.`,
    );
    usedFallbackDepartments = true;
    departments = FALLBACK_DEPARTMENTS;
    semesters = [
      {
        value: "2026-2",
        year: "2026",
        period: "2",
        label: "2026 • 2º semestre",
        is_current: true,
      },
      { value: "2026-4", year: "2026", period: "4", label: "2026 - Sem 4" },
      {
        value: "2026-1",
        year: "2026",
        period: "1",
        label: "2026 • 1º semestre",
      },
      {
        value: "2027-1",
        year: "2027",
        period: "1",
        label: "2027 • 1º semestre",
      },
    ];
  }

  if (departments.length === 0) {
    if (isFullRun) {
      throw new Error(
        "SIGAA retornou 0 departamentos em coleta completa. Abortando para não sobrescrever o CDN.",
      );
    }
    usedFallbackDepartments = true;
    departments = FALLBACK_DEPARTMENTS;
  }

  let deptsToScrape = targetDept
    ? departments.filter((d) => d.id === targetDept)
    : departments;
  if (limit && limit > 0) {
    deptsToScrape = deptsToScrape.slice(0, limit);
  }

  const fallbackSemester: SemesterOption = {
    value: `${year}-${period}`,
    year,
    period,
    label: `${year} • ${period}º semestre`,
    is_current: scrapeAllSemesters,
  };
  const filteredSemesters = semesters.filter(
    (s) => s.period === "1" || s.period === "2" || s.period === "4",
  );
  const targetSemesters: SemesterOption[] = scrapeAllSemesters
    ? filteredSemesters.length > 0
      ? filteredSemesters
      : [fallbackSemester]
    : [
        semesters.find((s) => s.year === year && s.period === period) ??
          fallbackSemester,
      ];

  const primarySemester =
    targetSemesters.find((s) => s.is_current) ?? targetSemesters[0];
  let primaryDisciplines: ScrapedDiscipline[] = [];
  let wroteLegacyClasses = false;
  const collectedBySemester = new Map<string, ScrapedDiscipline[]>();
  const semestersSummary: Record<
    string,
    { total_disciplines: number; total_classes: number }
  > = {};

  for (const sem of targetSemesters) {
    console.log(
      `[GradeScraper] Coletando turmas de ${sem.year}.${sem.period} para ${deptsToScrape.length} departamentos...`,
    );

    const semDisciplines: ScrapedDiscipline[] = [];
    let processed = 0;

    for (const dept of deptsToScrape) {
      try {
        const disciplines = await scraper.scrapeDepartment(
          dept.id,
          sem.year,
          sem.period,
        );
        semDisciplines.push(...disciplines);
        processed++;
        if (disciplines.length > 0) {
          console.log(
            `[GradeScraper] [${sem.value}] [${processed}/${deptsToScrape.length}] ${dept.name} (${dept.id}): ${disciplines.length} disciplinas.`,
          );
        }
      } catch (e) {
        console.warn(
          `[GradeScraper] [${sem.value}] Erro ao raspar depto ${dept.id} (${dept.name}):`,
          e,
        );
      }
      // Breve pausa para não sobrecarregar o servidor do SIGAA
      await new Promise((r) => setTimeout(r, 200));
    }

    collectedBySemester.set(sem.value, semDisciplines);
    semestersSummary[sem.value] = {
      total_disciplines: semDisciplines.length,
      total_classes: semDisciplines.reduce(
        (acc, d) => acc + d.classes.length,
        0,
      ),
    };

    if (sem.value === primarySemester.value) {
      primaryDisciplines = semDisciplines;
    }
  }

  assertPublishableGradeScrape({
    isFullRun,
    usedFallbackDepartments,
    primarySemesterValue: primarySemester.value,
    primaryDisciplinesCount: primaryDisciplines.length,
    semestersSummary,
  });

  const publishedSemesters = scrapeAllSemesters
    ? filterPublishableSemesters(
        targetSemesters,
        semestersSummary,
        calendarHints,
      )
    : targetSemesters.map((s) => ({
        ...s,
        label: formatScraperSemesterLabel(s.year, s.period),
        has_classes: (semestersSummary[s.value]?.total_disciplines ?? 0) > 0,
      }));
  const finalSemesters =
    publishedSemesters.length > 0 ? publishedSemesters : targetSemesters;

  // Salva apenas depois de validar que a coleta não está vazia nem em fallback
  const deptPath = path.join(outDir, "departments.json");
  await fs.writeFile(deptPath, JSON.stringify(departments, null, 2), "utf-8");
  console.log(
    `[GradeScraper] Salvo: ${deptPath} (${departments.length} registros)`,
  );

  const semPath = path.join(outDir, "semesters.json");
  await fs.writeFile(semPath, JSON.stringify(finalSemesters, null, 2), "utf-8");
  console.log(
    `[GradeScraper] Salvo: ${semPath} (${finalSemesters.length} semestres publicados)`,
  );

  for (const sem of finalSemesters) {
    const semDisciplines = collectedBySemester.get(sem.value) ?? [];
    const semClassesPath = path.join(outDir, `classes-${sem.value}.json`);
    await fs.writeFile(
      semClassesPath,
      JSON.stringify(semDisciplines),
      "utf-8",
    );
    console.log(
      `[GradeScraper] Salvo: ${semClassesPath} (${semDisciplines.length} disciplinas coletadas)`,
    );

    if (sem.value === primarySemester.value && primarySemester.is_current) {
      const legacyClassesPath = path.join(outDir, "classes.json");
      await fs.writeFile(
        legacyClassesPath,
        JSON.stringify(semDisciplines),
        "utf-8",
      );
      wroteLegacyClasses = true;
      console.log(
        `[GradeScraper] Salvo alias retrocompatível: ${legacyClassesPath} (${semDisciplines.length} disciplinas)`,
      );
    }
  }

  // O catálogo de docentes é coletado pelo scraper próprio
  // (professors-scraper.ts, `pnpm run scrape:professors`), publicado por
  // .github/workflows/scrape-professors.yml — trimestral, não faz parte da
  // coleta diária da grade.
  const metaPath = path.join(outDir, "grade-meta.json");
  const meta = {
    scraped_at: new Date().toISOString(),
    year: primarySemester.year,
    period: primarySemester.period,
    semesters: finalSemesters,
    semesters_summary: semestersSummary,
    total_departments: departments.length,
    total_disciplines: primaryDisciplines.length,
    total_classes: primaryDisciplines.reduce(
      (acc, d) => acc + d.classes.length,
      0,
    ),
  };
  await fs.writeFile(metaPath, JSON.stringify(meta, null, 2), "utf-8");
  console.log(`[GradeScraper] Concluído com sucesso! Metadados em ${metaPath}`);

  // Sincroniza cópia para public/data/ para desenvolvimento local transparente (apenas em coleta completa)
  const publicDataDir = path.resolve("public", "data");
  if (!targetDept && !limit && path.resolve(outDir) !== publicDataDir) {
    try {
      await fs.mkdir(publicDataDir, { recursive: true });
      if (wroteLegacyClasses) {
        const legacyClassesPath = path.join(outDir, "classes.json");
        await fs.copyFile(legacyClassesPath, path.join(publicDataDir, "classes.json"));
      }
      for (const sem of finalSemesters) {
        const semFile = `classes-${sem.value}.json`;
        await fs.copyFile(
          path.join(outDir, semFile),
          path.join(publicDataDir, semFile),
        );
      }
      await fs.copyFile(deptPath, path.join(publicDataDir, "departments.json"));
      await fs.copyFile(semPath, path.join(publicDataDir, "semesters.json"));
      await fs.copyFile(metaPath, path.join(publicDataDir, "grade-meta.json"));
      console.log(`[GradeScraper] Sincronizado para ${publicDataDir}`);
    } catch {}
  }
}

// Execução se chamado diretamente via CLI
if (process.argv[1] && process.argv[1].endsWith("grade-scraper.ts")) {
  main().catch((err) => {
    console.error("[GradeScraper] Falha fatal:", err);
    process.exit(1);
  });
}
