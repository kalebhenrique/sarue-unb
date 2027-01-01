import type {
  CompletedDiscipline,
  StudentAcademicProfile,
} from "../domain/entities/academic-profile";
import type { CurriculumStructure } from "../domain/entities/course";
import {
  preferShiftCompatible,
  resolveCurriculumByAdmissionYear,
  shiftFamilyFromSigaaToken,
} from "../domain/utils/course-shift";

export interface ParseHistoricoInput {
  pdfData?: Uint8Array;
  pdfBase64?: string;
  rawText?: string;
  defaultProfile?: Partial<StudentAcademicProfile>;
  curriculaCatalog?: CurriculumStructure[];
}

export interface ParseHistoricoResult {
  profile: StudentAcademicProfile;
  matchedCurriculum?: CurriculumStructure;
  rawText?: string;
}

export function normalizeName(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isValidCourseName(name?: string): boolean {
  const clean = (name || "").trim();
  if (clean.length < 3 || clean.endsWith(":")) return false;
  return !/^(curr[íi]culo|status|matr[íi]cula|curso|n[íi]vel|entrada|forma\s+de\s+ingresso|prazo|ano\s*\/?\s*per[íi]odo|curso\s+unb|gradua[çc][ãa]o\s+unb)\b/i.test(
    clean,
  );
}

function cleanExtractedCourseName(raw: string): string {
  const singleLine = raw.replace(/\s+/g, " ").trim();
  if (singleLine.includes("/")) {
    return singleLine.split("/")[0].trim();
  }
  return singleLine
    .replace(
      /\s+-\s+(?:BACHARELADO|LICENCIATURA|TECN[ÓO]LOGO|DIURNO|NOTURNO|INTEGRAL|MATUTINO|VESPERTINO|[MVTNDI]{1,3})\b.*$/i,
      "",
    )
    .trim();
}

/**
 * Extrai o nome da disciplina a partir das linhas que antecedem o registro
 * compactado no histórico escolar da UnB (ex.: linha com "2026.2 SINAIS E SISTEMAS EM TEMPO CONTÍNUO").
 */
export function extractPrecedingDisciplineName(
  fullText: string,
  matchIndex: number,
): string | undefined {
  const windowStart = Math.max(0, matchIndex - 350);
  const textBefore = fullText.slice(windowStart, matchIndex);
  const lines = textBefore.split(/\r?\n/);

  // 1. Caso esteja na mesma linha: ex.: "2026.2 SINAIS E SISTEMAS EM TEMPO CONTÍNUO 01 " ou "2024.2 INGLÊS INSTRUMENTAL 2 -- "
  const currentLinePrefix = lines[lines.length - 1];
  const sameLineMatch = currentLinePrefix.match(
    /\b\d{4}\.[1-4]\s+([A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9–\-:\s/]+?)(?:\s+(?:\d{1,3}|-+))?\s*$/i,
  );
  if (sameLineMatch && sameLineMatch[1].trim()) {
    const raw = sameLineMatch[1].trim();
    if (
      raw.length >= 3 &&
      !/^(APR|REP|MATR|TR|DISP|CUMP|APROVEIT)\b/i.test(raw)
    ) {
      return raw;
    }
  }

  // 2. Linhas anteriores retrocedendo a partir da linha imediatamente anterior
  const nameParts: string[] = [];
  for (let i = lines.length - 2; i >= 0; i--) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    // Se encontramos uma linha que pertence a outra disciplina (contém código ou situação anterior), paramos
    if (
      /(APR|REP|REPF|REPN|REPMF|TR|MATR|DISP|CUMP|APROVEIT|CANC)\b/i.test(
        rawLine,
      ) ||
      /[A-Z]{3}\d{4}/.test(rawLine)
    ) {
      break;
    }

    // Linha com semestre e nome da disciplina: ex.: "2026.2 SINAIS E SISTEMAS EM TEMPO CONTÍNUO"
    const semMatch = rawLine.match(/^(\d{4}\.[1-4])\s+(.+)$/);
    if (semMatch) {
      nameParts.unshift(semMatch[2].trim());
      break;
    } else {
      // Linha de continuação do nome da disciplina (caso quebre linha no PDF)
      if (
        /Histórico|Componentes|Dados|Curso|Currículo|Status|Matrícula|Nome|SAA|DEG/i.test(
          rawLine,
        )
      ) {
        break;
      }
      nameParts.unshift(rawLine);
    }
  }

  if (nameParts.length > 0) {
    const combined = nameParts.join(" ").replace(/\s+/g, " ").trim();
    if (
      combined.length >= 3 &&
      !/^(APR|REP|MATR|TR|DISP|CUMP|APROVEIT)\b/i.test(combined)
    ) {
      return combined;
    }
  }

  return undefined;
}

/** Extrai o período letivo (ex.: "2020.1") do agrupamento da disciplina no histórico escolar. */
export function extractPrecedingPeriod(
  fullText: string,
  matchIndex: number,
): string | undefined {
  const windowStart = Math.max(0, matchIndex - 400);
  const textBefore = fullText.slice(windowStart, matchIndex);
  const matches = [...textBefore.matchAll(/\b(\d{4}\.[1-4])\b/g)];
  const last = matches[matches.length - 1];
  return last ? last[1] : undefined;
}

/** Normaliza situações do histórico para códigos curtos (APR, REP, TR, CANC, DISP, MATR). */
function normalizeSituation(raw: string): string {
  const s = raw.toUpperCase();
  if (s.startsWith("MATR")) return "MATR";
  if (s.startsWith("APROVEIT") || s.startsWith("CUMP") || s.startsWith("DISP"))
    return "DISP";
  if (s.startsWith("APROV") || s === "APR") return "APR";
  if (s.startsWith("REPROV")) return "REP";
  if (s === "TRAN" || s.startsWith("TRANC")) return "TR";
  if (s.startsWith("CANC")) return "CANC";
  return s;
}

/** Extrai a sigla canônica de menção (SS/MS/MM/MI/II/SR). */
export function extractMentionCode(token: string | undefined): string {
  const raw = (token || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "");
  const m = raw.match(/^(SS|MS|MM|MI|II|SR|AP|CC)/);
  return m ? m[1] : raw;
}

/**
 * Extrai "Período Letivo Atual" e "Prazo para Conclusão (Padrão / Máximo)" do cabeçalho.
 * Tenta primeiro rótulo seguido do valor (Rust/pdftotext); depois o formato do unpdf
 * (navegador), que emite os rótulos num bloco e os valores em outro.
 */
export function extractCompletionDeadline(
  fullText: string,
  headerPortion: string,
): { periodoAtual?: number; prazoPadrao?: string; prazoMaximo?: string } {
  let periodoAtual: number | undefined;
  const periodoMatch = fullText.match(
    /Per[íi]odo\s+Letivo\s+Atual\s*:\s*(\d{1,2})\b/i,
  );
  if (periodoMatch) {
    periodoAtual = parseInt(periodoMatch[1], 10);
  } else {
    const labelMatch = /Per[íi]odo\s+Letivo\s+Atual\s*:/i.exec(headerPortion);
    if (labelMatch) {
      const following = headerPortion
        .slice(labelMatch.index + labelMatch[0].length)
        .split(/\r?\n/)
        .slice(1, 13);
      for (const line of following) {
        const m = line.match(/^\s*(\d{1,2})\s*$/);
        if (m) {
          const value = parseInt(m[1], 10);
          if (value >= 1 && value <= 30) periodoAtual = value;
          break;
        }
      }
    }
  }

  let prazoPadrao: string | undefined;
  let prazoMaximo: string | undefined;
  const prazoMatch = fullText.match(
    /Prazo\s+para\s+Conclus[ãa]o\s*\(\s*Padr[ãa]o\s*\/\s*M[áa]ximo\s*\)\s*:?\s*(\d{4}\.[1-4])\s*\/\s*(\d{4}\.[1-4])/i,
  );
  if (prazoMatch) {
    [, prazoPadrao, prazoMaximo] = prazoMatch;
  } else if (/Prazo\s+para\s+Conclus[ãa]o/i.test(headerPortion)) {
    const pair = headerPortion.match(
      /(?:^|\n)\s*(\d{4}\.[1-4])\s*\/\s*(\d{4}\.[1-4])\s*(?=\r?\n|$)/,
    );
    if (pair) [, prazoPadrao, prazoMaximo] = pair;
  }

  return { periodoAtual, prazoPadrao, prazoMaximo };
}

export class ParseHistoricoUseCase {
  async execute(input: ParseHistoricoInput): Promise<ParseHistoricoResult> {
    // 1. Texto do PDF já extraído nativamente no Rust (extract_pdf_text / extract_pdf_text_from_path)
    const fullText = input.rawText || "";

    // 2. Extração dos metadados principais
    const matriculaMatch = fullText.match(/Matr[íi]cula:\s*(\d+)/i);
    const matricula =
      matriculaMatch?.[1] || input.defaultProfile?.matricula || "";

    const nomeMatch = fullText.match(/Nome:\s*([^\n\r]+)/i);
    const studentName =
      nomeMatch?.[1]?.trim() || input.defaultProfile?.studentName;

    // Procura Curso: suporta hífen no nome e quebra de linha antes de BACHARELADO/LICENCIATURA
    const cursoMatch =
      fullText.match(
        /(?:Curso:[ \t]*|\n)([A-ZÁÉÍÓÚÂÊÔÃÕÇ][A-ZÁÉÍÓÚÂÊÔÃÕÇ\s\-]*(?:\/[A-Z]+)?\s*-\s*(?:\r?\n\s*)?(?:BACHARELADO|LICENCIATURA|TECN[ÓO]LOGO))/i,
      ) || fullText.match(/Curso:[ \t]*([^\n\r]+)/i);
    const extractedCurso = cursoMatch?.[1]
      ? cleanExtractedCourseName(cursoMatch[1])
      : "";
    const defaultCurso = input.defaultProfile?.courseName
      ? cleanExtractedCourseName(input.defaultProfile.courseName)
      : "";
    const courseName = isValidCourseName(defaultCurso)
      ? defaultCurso
      : isValidCourseName(extractedCurso)
        ? extractedCurso
        : "Curso UnB";

    // Currículo / Matriz Ativa
    const headerPortion =
      fullText.split(/Componentes Curriculares/i)[0] || fullText.slice(0, 3000);
    const cpfLabeledMatch = headerPortion.match(
      /CPF\s*:?\s*(\d{3}\.?\d{3}\.?\d{3}-?\d{2})/i,
    );
    const cpfFormattedMatch = headerPortion.match(
      /\b(\d{3}\.\d{3}\.\d{3}-\d{2})\b/,
    );
    const rawCpfDigits = (
      cpfLabeledMatch?.[1] ||
      cpfFormattedMatch?.[1] ||
      ""
    ).replace(/\D/g, "");
    const cpf =
      rawCpfDigits.length === 11 ? rawCpfDigits : input.defaultProfile?.cpf;
    const curriculoMatch =
      headerPortion.match(/\b(\d{3,5}\/\d+)\b/) ||
      fullText.match(/Curr[íi]culo:\s*([\d/]+)/i) ||
      fullText.match(/Estrutura\s*Curricular:\s*([\d/]+)/i);
    const curriculumCode =
      curriculoMatch?.[1] || input.defaultProfile?.curriculumCode;

    // Ano de Ingresso (suporta rótulo inline ou valor acima da forma de ingresso no iText / pdf-extract)
    const anoMatch =
      fullText.match(
        /(?:Ano\s*\/\s*Per[íi]odo\s*Letivo\s*Inicial|Entrada):\s*(\d{4}\.[12]|\d{4})/i,
      ) ||
      headerPortion.match(
        /(?:^|\n)\s*(\d{4}\.[12])\s+(?:PROGRAMA\s+DE\s+AVALIA|VESTIBULAR|ENEM|SISU|TRANSFER|PORTADOR|CONV[EÊ]NIO|PEC-G|REINTEGR|MUDAN)/i,
      );
    const admissionYear =
      anoMatch?.[1] || input.defaultProfile?.admissionYear || "";

    // Turno do curso: token do SIGAA ou palavra-chave no cabeçalho
    const shiftWord = headerPortion.match(
      /\b(DIURNO|NOTURNO|INTEGRAL|MATUTINO|VESPERTINO)\b/i,
    )?.[1];
    const shift =
      shiftFamilyFromSigaaToken(input.defaultProfile?.shift || shiftWord) ||
      "DIURNO";

    // Nível
    const nivelMatch = fullText.match(/N[íi]vel:\s*([^\n\r]+)/i);
    const level =
      nivelMatch?.[1]?.trim() || input.defaultProfile?.level || "Graduação";

    const iraMatch = fullText.match(/IRA:\s*([\d.]+)/i);
    const mpMatch = fullText.match(/MP:\s*([\d.]+)/i);
    const ira =
      input.defaultProfile?.ira ??
      (iraMatch ? parseFloat(iraMatch[1]) : undefined);
    const mp =
      input.defaultProfile?.mp ??
      (mpMatch ? parseFloat(mpMatch[1]) : undefined);

    // Semestre atual e prazos de conclusão
    const { periodoAtual, prazoPadrao, prazoMaximo } =
      extractCompletionDeadline(fullText, headerPortion);
    const periodoLetivoAtual =
      periodoAtual ?? input.defaultProfile?.periodoLetivoAtual;
    const prazoConclusaoPadrao =
      prazoPadrao ?? input.defaultProfile?.prazoConclusaoPadrao;
    const prazoConclusaoMaximo =
      prazoMaximo ?? input.defaultProfile?.prazoConclusaoMaximo;

    // 3. Extração das disciplinas cursadas e em andamento
    // completedMap: consolidado (1 registro por código) para fluxograma e grade horária.
    const completedMap = new Map<string, CompletedDiscipline>();
    // transcriptEntriesMap: histórico cronológico completo (1 registro por código + período),
    // preservando reprovações/trancamentos de matérias aprovadas em semestres posteriores.
    const transcriptEntriesMap = new Map<string, CompletedDiscipline>();
    // Eventos de trancamento preservados individualmente para cálculo de IRA
    const trancadaEvents: { code: string; period?: string }[] = [];
    const trancadaKeys = new Set<string>();
    const recordTrancada = (code: string, period?: string) => {
      const key = `${code}|${period || ""}`;
      if (trancadaKeys.has(key)) return;
      trancadaKeys.add(key);
      trancadaEvents.push({ code, period });
    };

    const recordTranscriptEntry = (
      entry: CompletedDiscipline,
      isFallback = false,
    ) => {
      const periodKey = (entry.period || "").trim();
      const key = periodKey
        ? `${entry.code}|${periodKey}`
        : `${entry.code}|__unknown__|${entry.situation || ""}`;

      const existing = transcriptEntriesMap.get(key);
      if (!existing) {
        // Fallbacks sem período (ex.: resgate de TR) não duplicam uma ocorrência
        // da mesma disciplina e situação já capturada com período.
        if (isFallback && !periodKey) {
          for (const item of transcriptEntriesMap.values()) {
            if (
              item.code === entry.code &&
              item.situation === entry.situation
            ) {
              return;
            }
          }
        }
        transcriptEntriesMap.set(key, { ...entry });
        return;
      }

      if (isFallback) return;

      const resolvedName =
        entry.name && entry.name !== entry.code
          ? entry.name
          : existing.name && existing.name !== existing.code
            ? existing.name
            : entry.name || existing.name;

      const resolvedGrade =
        entry.grade && entry.grade !== "-"
          ? entry.grade
          : existing.grade && existing.grade !== "-"
            ? existing.grade
            : entry.grade || existing.grade;

      transcriptEntriesMap.set(key, {
        ...existing,
        ...entry,
        name: resolvedName,
        grade: resolvedGrade,
        workloadHours: existing.workloadHours ?? entry.workloadHours,
        classCode: entry.classCode || existing.classCode,
        period: existing.period || entry.period,
      });
    };

    const setOrUpdateDiscipline = (
      entry: CompletedDiscipline,
      isFallback = false,
    ) => {
      recordTranscriptEntry(entry, isFallback);
      const existing = completedMap.get(entry.code);
      if (!existing) {
        completedMap.set(entry.code, entry);
        return;
      }

      // Preserva o nome real se a nova entrada tiver só o código
      const resolvedName =
        entry.name && entry.name !== entry.code
          ? entry.name
          : existing.name && existing.name !== existing.code
            ? existing.name
            : entry.name || existing.name;

      const resolvedClassCode = entry.classCode || existing.classCode;
      const resolvedPeriod = entry.period || existing.period;

      // Se a nova entrada representa conclusão efetiva e a anterior não:
      if (!existing.isCompleted && entry.isCompleted) {
        completedMap.set(entry.code, {
          ...entry,
          name: resolvedName,
          classCode: resolvedClassCode,
        });
        return;
      }

      // Se a existente já é concluída (APR/DISP):
      if (existing.isCompleted) {
        if (entry.situation === "APR" && existing.situation !== "APR") {
          completedMap.set(entry.code, {
            ...entry,
            name: resolvedName,
            classCode: resolvedClassCode,
          });
        } else if (
          resolvedName !== existing.name ||
          resolvedClassCode !== existing.classCode
        ) {
          existing.name = resolvedName;
          existing.classCode = resolvedClassCode;
          existing.period = resolvedPeriod;
        }
        return;
      }

      // Ambas não concluídas (REP, TR, CANC, MATR):
      // MATR representa matrícula ativa atual -> tem precedência sobre reprovações/trancamentos anteriores!
      if (entry.situation === "MATR" || entry.situation === "MATRICULADO") {
        completedMap.set(entry.code, {
          ...entry,
          name: resolvedName,
          classCode: resolvedClassCode,
          period: resolvedPeriod,
          workloadHours: existing.workloadHours ?? entry.workloadHours,
          situation: "MATR",
          isCompleted: false,
        });
        return;
      }

      // Se a existente não for MATR e a nova tiver APR:
      if (existing.situation !== "MATR" && entry.situation === "APR") {
        completedMap.set(entry.code, {
          ...entry,
          name: resolvedName,
          classCode: resolvedClassCode,
        });
      } else if (
        resolvedName !== existing.name ||
        resolvedClassCode !== existing.classCode
      ) {
        existing.name = resolvedName;
        existing.classCode = resolvedClassCode;
      }
    };

    // Padrão 1 (UnB oficial comprimido do iText): 08 APRCIC0004 90 90,0 MS ou 01 MATRCIC0099 60 100,0 -
    // Suporta turma opcional antecedendo a situação, espaços opcionais entre situação e código:
    const patternCompact =
      /(?:\b(\d{1,3})\s+)?(APR|REPMF|REPF|REPN|REP|TRANC|TRAN|TR|MATR|DISP|CUMP|APROVEIT|CANC)\s*([A-Z]{3}\d{4})[ \t]+(\d+)(?:[ \t]+([\d,]+|-+))?(?:[ \t]+([A-Z0-9&*\-–#e]+))?/gi;
    let match: RegExpExecArray | null;
    while ((match = patternCompact.exec(fullText)) !== null) {
      const rawTurma = match[1] ? match[1].padStart(2, "0") : undefined;
      const rawSit = match[2].toUpperCase();
      const code = match[3].toUpperCase();
      const ch = parseInt(match[4], 10);
      const rawGrade = (match[6] || "").trim();
      const cleanGrade = extractMentionCode(rawGrade);

      const situation = normalizeSituation(rawSit);
      const isCompleted =
        situation === "APR" ||
        situation === "DISP" ||
        ["SS", "MS", "MM", "AP", "CC"].some((g) => cleanGrade.startsWith(g));

      const parsedName = extractPrecedingDisciplineName(fullText, match.index);

      setOrUpdateDiscipline({
        code,
        name: parsedName || code,
        workloadHours: ch,
        grade:
          cleanGrade || rawGrade || (situation === "MATR" ? "-" : undefined),
        situation,
        isCompleted: situation === "MATR" ? false : isCompleted,
        classCode: rawTurma,
        period: extractPrecedingPeriod(fullText, match.index),
      });
      if (situation === "TR") {
        recordTrancada(code, extractPrecedingPeriod(fullText, match.index));
      }
    }

    // Padrão 2 (Tabelado ou padrão com código separado): [A-Z]{3}\d{4} ... APROVADO|DISPENSADO|MATRICULADO
    const patternStandard =
      /([A-Z]{3}\d{4})\s+([A-ZÁÉÍÓÚÂÊÔÃÕÇ\s0-9–-]+?)\s+(\d{2,3})\s+(?:[\d,]+|-+|\s+)*(?:([A-Z]{2})\s+)?(APROVADO|DISPENSADO|CUMPRIU|APROVEITADO|REPROVADO|TRANCADO|CANCELADO|MATRICULADO|MATR|APR|REP|TR|DISP|CUMP|APROVEIT|CANC)\b/gi;
    while ((match = patternStandard.exec(fullText)) !== null) {
      const code = match[1].toUpperCase();
      const name = match[2].trim();
      const ch = parseInt(match[3], 10);
      const grade = (match[4] || "").toUpperCase();
      const rawSit = match[5].toUpperCase();

      const isMatr = rawSit.includes("MATR");
      const situation = isMatr ? "MATR" : normalizeSituation(rawSit);
      const isCompleted =
        !isMatr &&
        (situation.includes("APROV") ||
          situation.includes("DISP") ||
          ["SS", "MS", "MM", "AP"].includes(grade));

      setOrUpdateDiscipline({
        code,
        name: name || code,
        workloadHours: ch,
        grade: grade || (isMatr ? "-" : undefined),
        situation,
        isCompleted,
        period: extractPrecedingPeriod(fullText, match.index),
      });
      if (situation === "TR") {
        recordTrancada(code, extractPrecedingPeriod(fullText, match.index));
      }
    }

    // Padrão 3 (Histórico Analítico / com Ementas do SIGAA UnB — compatível com unpdf e pdf-extract Rust):
    // 2022.1\n 90ALGORITMOS E PROGRAMAÇÃO DE COMPUTADORES APROVADO(A)\n\nCIC0004
    const patternAnalytical =
      /(?:^|\n)\s*(\d{4}\.[1-4])\s*\n+\s*(\d{2,3})\s*([^\n]+?)\s+(APROVADO(?:\(A\))?(?:\s+POR\s+[\w\s]+?)?|REPROVADO(?:\(A\))?(?:\s+POR\s+[\w\s]+?)?|MATRICULADO(?:\(A\))?|TRANCADO(?:\(A\))?|DISPENSADO(?:\(A\))?|CANCELADO(?:\(A\))?|CUMPRIU|APROVEITADO(?:\(A\))?)\s*\n+\s*([A-Z]{3}\d{4})\b/gi;
    while ((match = patternAnalytical.exec(fullText)) !== null) {
      const period = match[1];
      const ch = parseInt(match[2], 10);
      const name = match[3].replace(/\s+/g, " ").trim();
      const rawSit = match[4].trim().toUpperCase();
      const code = match[5].toUpperCase();

      const situation = normalizeSituation(rawSit);
      const isCompleted = situation === "APR" || situation === "DISP";

      setOrUpdateDiscipline({
        code,
        name: name || code,
        workloadHours: ch,
        grade: situation === "MATR" ? "-" : undefined,
        situation,
        isCompleted: situation === "MATR" ? false : isCompleted,
        period,
      });
      if (situation === "TR") {
        recordTrancada(code, period);
      }
    }

    // Fallback de segurança: qualquer linha contendo código de disciplina acompanhado de MATR/MATRICULADO
    const patternMatrFallback =
      /(?:^|\n)[^\n\r]*?\b([A-Z]{3}\d{4})\b[^\n\r]*?\b(MATRICULADO|MATR)\b|(?:^|\n)[^\n\r]*?\b(MATRICULADO|MATR)\b[^\n\r]*?\b([A-Z]{3}\d{4})\b/gi;
    while ((match = patternMatrFallback.exec(fullText)) !== null) {
      const code = (match[1] || match[4] || "").toUpperCase();
      if (code) {
        const parsedName = extractPrecedingDisciplineName(
          fullText,
          match.index,
        );
        setOrUpdateDiscipline(
          {
            code,
            name: parsedName || code,
            workloadHours: 60,
            grade: "-",
            situation: "MATR",
            isCompleted: false,
            period: extractPrecedingPeriod(fullText, match.index),
          },
          true,
        );
      }
    }

    // Padrões de resgate para trancadas que os padrões principais não cobrem:
    // situação sem carga horária ("TR CIC0123") e código seguido da situação
    // ("CIC0123 ... TRAN"). Trancada só precisa do código — a calculadora
    // conta a ocorrência, não os créditos. Entradas já vistas não mudam de
    // situação (o merge preserva APR/MATR sobre TR).
    const patternTrBefore =
      /(?:^|[\s,;])(?:TRAN|TRANCADO|TR)\s+([A-Z]{3}\d{4})\b/gi;
    const patternTrAfter =
      /\b([A-Z]{3}\d{4})[^\n]{0,60}?\b(?:TRAN|TRANCADO|TR)\s*$/gim;
    for (const patternTr of [patternTrBefore, patternTrAfter]) {
      patternTr.lastIndex = 0;
      let trMatch: RegExpExecArray | null;
      while ((trMatch = patternTr.exec(fullText)) !== null) {
        const trCode = trMatch[1].toUpperCase();
        setOrUpdateDiscipline(
          {
            code: trCode,
            name: trCode,
            workloadHours: undefined,
            grade: "-",
            situation: "TR",
            isCompleted: false,
          },
          true,
        );
        // O padrão principal (compacto/tabelado) já registra o evento quando
        // conseguiu ler a linha; o fallback só registra códigos que nenhum
        // padrão pegou.
        if (!trancadaEvents.some((ev) => ev.code === trCode)) {
          recordTrancada(trCode);
        }
      }
    }

    // Pós-passo: recupera menções que escaparam dos padrões acima. Linhas de
    // registro do histórico frequentemente terminam com a sigla da menção
    // (SS/MS/MM/MI/II/SR); se o registro do código existe sem menção (ou com
    // "-"), adota a sigla da linha. Nunca sobrescreve menção já capturada.
    const mentionByCode = new Map<string, string>();
    const mentionLineRe =
      /([A-Z]{3}\d{4})[^\n]*?(?:^|[^A-Za-z])(SS|MS|MM|MI|II|SR)\s*$/gm;
    let mentionMatch: RegExpExecArray | null;
    while ((mentionMatch = mentionLineRe.exec(fullText)) !== null) {
      const code = mentionMatch[1].toUpperCase();
      if (!mentionByCode.has(code)) {
        mentionByCode.set(code, mentionMatch[2]);
      }
    }
    for (const entry of completedMap.values()) {
      if (
        (!entry.grade || entry.grade === "-") &&
        mentionByCode.has(entry.code)
      ) {
        entry.grade = mentionByCode.get(entry.code);
      }
    }

    // 4. Casamento com o catálogo de currículos (curriculaCatalog)
    let matchedCurriculum: CurriculumStructure | undefined;
    const curricula = input.curriculaCatalog || [];

    if (curriculumCode && curricula.length > 0) {
      // Tenta correspondência exata de código (ex: "1741/1")
      matchedCurriculum = curricula.find((c) => c.code === curriculumCode);
      if (!matchedCurriculum) {
        const prefix = curriculumCode.split("/")[0];
        let candidates = curricula.filter(
          (c) => c.code.startsWith(`${prefix}/`) || c.code.startsWith(prefix),
        );
        candidates = preferShiftCompatible(candidates, shift);

        // Prioridade 1: Carga horária total correspondente (ex: 3480h)
        if (input.defaultProfile?.chTotalCurriculo) {
          matchedCurriculum = candidates.find(
            (c) => c.totalHours === input.defaultProfile?.chTotalCurriculo,
          );
        }

        // Prioridade 2: Ano de criação compatível com ano de ingresso (<= ingresso)
        if (!matchedCurriculum && admissionYear) {
          matchedCurriculum = resolveCurriculumByAdmissionYear(
            candidates,
            admissionYear,
          );
        }

        if (!matchedCurriculum) {
          matchedCurriculum =
            candidates.find((c) => c.status === "Ativa") || candidates[0];
        }
      }
    }

    // Se não encontrou por código de currículo, tenta por nome de curso normalizado
    if (!matchedCurriculum && courseName && curricula.length > 0) {
      const normCourse = normalizeName(courseName);
      let candidates = curricula.filter(
        (c) =>
          normalizeName(c.courseName) === normCourse ||
          normalizeName(c.courseName).includes(normCourse),
      );
      candidates = preferShiftCompatible(candidates, shift);

      // Prioridade 1: Carga horária total correspondente
      if (input.defaultProfile?.chTotalCurriculo) {
        matchedCurriculum = candidates.find(
          (c) => c.totalHours === input.defaultProfile?.chTotalCurriculo,
        );
      }

      // Prioridade 2: Ano de ingresso compatível
      if (!matchedCurriculum && admissionYear) {
        matchedCurriculum = resolveCurriculumByAdmissionYear(
          candidates,
          admissionYear,
        );
      }

      if (!matchedCurriculum) {
        matchedCurriculum =
          candidates.find((c) => c.status === "Ativa") || candidates[0];
      }
    }

    // 5. Enriquecimento de nomes das disciplinas com o catálogo de currículos
    // a) Da matriz curricular correspondente (prioridade máxima)
    const matchedMap = new Map<string, string>();
    if (matchedCurriculum) {
      for (const list of [
        matchedCurriculum.mandatoryDisciplines,
        matchedCurriculum.electiveDisciplines,
        matchedCurriculum.complementaryDisciplines,
      ]) {
        if (!list) continue;
        for (const d of list) {
          if (d.code && d.name) matchedMap.set(d.code, d.name);
        }
      }
    }

    // b) De outras matrizes do mesmo curso (prioridade secundária, ex.: 1741/3 quando o aluno é 1741/1)
    const sameCourseMap = new Map<string, string>();
    const normCourse = courseName ? normalizeName(courseName) : "";
    if (normCourse) {
      for (const curr of curricula) {
        if (curr === matchedCurriculum) continue;
        if (normalizeName(curr.courseName).includes(normCourse)) {
          for (const list of [
            curr.mandatoryDisciplines,
            curr.electiveDisciplines,
            curr.complementaryDisciplines,
          ]) {
            if (!list) continue;
            for (const d of list) {
              if (d.code && d.name && !sameCourseMap.has(d.code)) {
                sameCourseMap.set(d.code, d.name);
              }
            }
          }
        }
      }
    }

    // c) De qualquer matriz do catálogo apenas para códigos do aluno ainda não encontrados nas etapas a) e b)
    const unresolvedCodes = new Set<string>();
    for (const code of completedMap.keys()) {
      if (!matchedMap.has(code) && !sameCourseMap.has(code)) {
        unresolvedCodes.add(code);
      }
    }

    const globalCatalogMap = new Map<string, string>();
    if (unresolvedCodes.size > 0) {
      for (const curr of curricula) {
        if (curr === matchedCurriculum) continue;
        for (const list of [
          curr.mandatoryDisciplines,
          curr.electiveDisciplines,
          curr.complementaryDisciplines,
        ]) {
          if (!list) continue;
          for (const d of list) {
            if (
              d.code &&
              d.name &&
              unresolvedCodes.has(d.code) &&
              !globalCatalogMap.has(d.code)
            ) {
              globalCatalogMap.set(d.code, d.name);
              unresolvedCodes.delete(d.code);
              if (unresolvedCodes.size === 0) break;
            }
          }
          if (unresolvedCodes.size === 0) break;
        }
        if (unresolvedCodes.size === 0) break;
      }
    }

    // Aplica os nomes enriquecidos (consolidado e histórico completo):
    const applyOfficialName = (item: CompletedDiscipline) => {
      const officialName =
        matchedMap.get(item.code) ||
        sameCourseMap.get(item.code) ||
        globalCatalogMap.get(item.code);

      if (
        officialName &&
        (!item.name || item.name === item.code || matchedMap.has(item.code))
      ) {
        item.name = officialName;
      }
    };
    for (const item of completedMap.values()) {
      applyOfficialName(item);
    }
    for (const item of transcriptEntriesMap.values()) {
      applyOfficialName(item);
    }

    const profile: StudentAcademicProfile = {
      matricula,
      cpf,
      studentName,
      courseName,
      degree: input.defaultProfile?.degree || "Bacharelado",
      shift,
      level,
      admissionYear,
      curriculumCode: curriculumCode || matchedCurriculum?.code,
      curriculumId: matchedCurriculum?.id,
      completedDisciplines: Array.from(completedMap.values()),
      transcriptEntries: Array.from(transcriptEntriesMap.values()),
      trancadaEvents,
      manualCompletedCodes: input.defaultProfile?.manualCompletedCodes || [],
      manualUncompletedCodes:
        input.defaultProfile?.manualUncompletedCodes || [],
      updatedAt: new Date().toISOString(),
      ira,
      mp,
      chObrigatoriaPendente: input.defaultProfile?.chObrigatoriaPendente,
      chOptativaPendente: input.defaultProfile?.chOptativaPendente,
      chTotalCurriculo: input.defaultProfile?.chTotalCurriculo,
      chComplementarPendente: input.defaultProfile?.chComplementarPendente,
      percentualIntegralizado: input.defaultProfile?.percentualIntegralizado,
      periodoLetivoAtual,
      prazoConclusaoPadrao,
      prazoConclusaoMaximo,
    };

    return {
      profile,
      matchedCurriculum,
      rawText: fullText,
    };
  }
}
