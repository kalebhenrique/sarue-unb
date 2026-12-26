import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  PROFESSOR_EVALUATIONS_CSV_URL,
  parseProfessorEvaluationsCsv,
  crossReferenceEvaluationsWithSigaa,
  canonicalizeDepartments,
  type Department,
  type PreEnrichedEvaluationsBundle,
  type ProfessorEvaluation,
  type ProfessorSigaaProfile,
  type ScrapedDiscipline,
  type ScrapedProfessor,
} from "@/core";

const CDN_BASES = [
  "https://kalebhenrique.github.io/sarue-unb/data",
  "https://raw.githubusercontent.com/kalebhenrique/sarue-unb/gh-pages/data",
];

const USER_AGENT = "Sarue-UnB/0.8.0 (CI Scraper; GitHub Actions)";

async function fetchText(url: string, label: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ao baixar ${label} (${url})`);
  }
  return res.text();
}

async function loadJsonWithFallback<T>(
  filename: string,
  localDir?: string,
): Promise<T | null> {
  if (localDir) {
    try {
      const content = await fs.readFile(path.join(localDir, filename), "utf-8");
      return JSON.parse(content) as T;
    } catch {
      // Continua para o CDN
    }
  }

  // Fallback para public/data local em dev
  try {
    const publicPath = path.resolve(process.cwd(), "public", "data", filename);
    const content = await fs.readFile(publicPath, "utf-8");
    return JSON.parse(content) as T;
  } catch {
    // Continua para o CDN
  }

  for (const base of CDN_BASES) {
    try {
      const text = await fetchText(`${base}/${filename}`, filename);
      return JSON.parse(text) as T;
    } catch (err) {
      console.warn(
        `[scrape:evaluations] Aviso ao baixar ${filename} de ${base}:`,
        err,
      );
    }
  }
  return null;
}

function extractDisciplinesFromClassesJson(raw: unknown): ScrapedDiscipline[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw as ScrapedDiscipline[];
  }
  if (typeof raw === "object") {
    const out: ScrapedDiscipline[] = [];
    for (const val of Object.values(raw as Record<string, unknown>)) {
      if (Array.isArray(val)) {
        out.push(...(val as ScrapedDiscipline[]));
      } else if (val && typeof val === "object") {
        for (const inner of Object.values(val as Record<string, unknown>)) {
          if (Array.isArray(inner)) {
            out.push(...(inner as ScrapedDiscipline[]));
          }
        }
      }
    }
    return out;
  }
  return [];
}

export interface PendingEvaluationItem {
  hash: string;
  timestamp: string;
  semester: string;
  campus: string;
  department: string;
  professor: string;
  discipline: string;
  didaticaRaw: string;
  recommendationRaw: string;
  feedback: string;
  evaluationMethods: string;
}

export interface ModerationPartition {
  approved: ProfessorEvaluation[];
  blocked: ProfessorEvaluation[];
  pending: PendingEvaluationItem[];
  preview: ProfessorEvaluation[];
}

function normalizeModerationText(value: string | undefined): string {
  return (value ?? "").normalize("NFKC").trim().replace(/\s+/g, " ");
}

// Hash do conteúdo bruto da planilha para não depender do índice da linha nem de ajustes do SIGAA.
export function computeEvaluationModerationHash(
  ev: Pick<
    ProfessorEvaluation,
    | "timestamp"
    | "professor"
    | "professorRaw"
    | "discipline"
    | "disciplineRaw"
    | "feedback"
    | "evaluationMethods"
  >,
): string {
  const payload = JSON.stringify([
    normalizeModerationText(ev.timestamp),
    normalizeModerationText(ev.professorRaw || ev.professor),
    normalizeModerationText(ev.disciplineRaw || ev.discipline),
    normalizeModerationText(ev.feedback),
    normalizeModerationText(ev.evaluationMethods),
  ]);
  return createHash("sha256").update(payload).digest("hex").slice(0, 16);
}

export function partitionEvaluationsByModeration(
  evaluations: ProfessorEvaluation[],
  approvedHashes: ReadonlySet<string>,
  blockedHashes: ReadonlySet<string>,
): ModerationPartition {
  const approved: ProfessorEvaluation[] = [];
  const blocked: ProfessorEvaluation[] = [];
  const pending: PendingEvaluationItem[] = [];
  const preview: ProfessorEvaluation[] = [];

  for (const ev of evaluations) {
    const hash = computeEvaluationModerationHash(ev);
    if (blockedHashes.has(hash)) {
      blocked.push(ev);
      continue;
    }

    preview.push(ev);
    if (approvedHashes.has(hash)) {
      approved.push(ev);
    } else {
      pending.push({
        hash,
        timestamp: ev.timestamp,
        semester: ev.semester,
        campus: ev.campus,
        department: ev.department,
        professor: ev.professor,
        discipline: ev.discipline,
        didaticaRaw: ev.didaticaRaw,
        recommendationRaw: ev.recommendationRaw,
        feedback: ev.feedback,
        evaluationMethods: ev.evaluationMethods,
      });
    }
  }

  return { approved, blocked, pending, preview };
}

function selectProfilesForEvaluations(
  evaluations: ProfessorEvaluation[],
  professors: ScrapedProfessor[],
): Record<string, ProfessorSigaaProfile> {
  const neededSiapes = new Set<string>();
  for (const ev of evaluations) {
    if (ev.siape) neededSiapes.add(ev.siape);
  }

  const profilesBySiape: Record<string, ProfessorSigaaProfile> = {};
  for (const p of professors) {
    if (!p.siape || !neededSiapes.has(p.siape)) continue;
    if (
      p.sigaaUrl ||
      p.lattesUrl ||
      p.email ||
      p.description ||
      p.interests ||
      (p.education && p.education.length > 0) ||
      (p.taughtDisciplines && p.taughtDisciplines.length > 0)
    ) {
      profilesBySiape[p.siape] = {
        sigaaUrl: p.sigaaUrl,
        lattesUrl: p.lattesUrl,
        email: p.email,
        description: p.description,
        interests: p.interests,
        education: p.education,
        taughtDisciplines: p.taughtDisciplines,
      };
    }
  }

  return profilesBySiape;
}

async function readHashList(filePath: string): Promise<Set<string>> {
  try {
    const raw = await fs.readFile(filePath, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      throw new Error(`Esperado array JSON de hashes em ${filePath}`);
    }
    return new Set(
      parsed
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean),
    );
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      console.warn(
        `[scrape:evaluations] Arquivo de moderação não encontrado (${filePath}); assumindo lista vazia.`,
      );
      return new Set();
    }
    throw err;
  }
}

interface CliArgs {
  outPath: string;
  dataDir?: string;
  moderationDir: string;
  pendingOutPath?: string;
  previewOutPath?: string;
}

function parseArgs(): CliArgs {
  const args = process.argv.slice(2);
  let outPath = path.resolve(
    process.cwd(),
    "dist-data",
    "professor-evaluations.json",
  );
  let dataDir: string | undefined;
  let moderationDir = path.resolve(process.cwd(), "moderation");
  let pendingOutPath: string | undefined;
  let previewOutPath: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--out" && args[i + 1]) {
      outPath = path.resolve(process.cwd(), args[++i]);
    } else if (args[i] === "--data-dir" && args[i + 1]) {
      dataDir = path.resolve(process.cwd(), args[++i]);
    } else if (args[i] === "--moderation-dir" && args[i + 1]) {
      moderationDir = path.resolve(process.cwd(), args[++i]);
    } else if (args[i] === "--pending-out" && args[i + 1]) {
      pendingOutPath = path.resolve(process.cwd(), args[++i]);
    } else if (args[i] === "--preview-out" && args[i + 1]) {
      previewOutPath = path.resolve(process.cwd(), args[++i]);
    }
  }
  return { outPath, dataDir, moderationDir, pendingOutPath, previewOutPath };
}

async function writeBundle(
  targetPath: string,
  generatedAt: string,
  evaluations: ProfessorEvaluation[],
  professors: ScrapedProfessor[],
): Promise<{ sizeKb: string; profileCount: number }> {
  const profilesBySiape = selectProfilesForEvaluations(evaluations, professors);
  const bundle: PreEnrichedEvaluationsBundle = {
    version: 1,
    generatedAt,
    evaluations,
    profilesBySiape,
  };
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  const serialized = JSON.stringify(bundle);
  await fs.writeFile(targetPath, serialized, "utf-8");
  return {
    sizeKb: (Buffer.byteLength(serialized, "utf-8") / 1024).toFixed(1),
    profileCount: Object.keys(profilesBySiape).length,
  };
}

async function main() {
  const { outPath, dataDir, moderationDir, pendingOutPath, previewOutPath } =
    parseArgs();
  console.log("[scrape:evaluations] Baixando planilha CSV de avaliações...");
  const csvText = await fetchText(
    PROFESSOR_EVALUATIONS_CSV_URL,
    "planilha CSV",
  );
  const rawEvaluations = parseProfessorEvaluationsCsv(csvText);

  if (rawEvaluations.length === 0) {
    throw new Error(
      "Planilha CSV retornou 0 avaliações válidas — abortando publicação.",
    );
  }
  console.log(
    `[scrape:evaluations] ${rawEvaluations.length} relatos parseados da planilha.`,
  );

  console.log(
    "[scrape:evaluations] Carregando catálogos SIGAA (professors, classes, departments)...",
  );
  const [
    professorsRaw,
    classesRaw,
    departmentsRaw,
    approvedHashes,
    blockedHashes,
  ] = await Promise.all([
    loadJsonWithFallback<ScrapedProfessor[]>("professors.json", dataDir),
    loadJsonWithFallback<unknown>("classes.json", dataDir),
    loadJsonWithFallback<Department[]>("departments.json", dataDir),
    readHashList(path.join(moderationDir, "professor-evaluations-approved.json")),
    readHashList(path.join(moderationDir, "professor-evaluations-blocked.json")),
  ]);

  const professors = Array.isArray(professorsRaw) ? professorsRaw : [];
  const disciplines = extractDisciplinesFromClassesJson(classesRaw);
  const departments = Array.isArray(departmentsRaw) ? departmentsRaw : [];

  console.log(
    `[scrape:evaluations] Catálogos carregados: ${professors.length} docentes, ${disciplines.length} disciplinas, ${departments.length} departamentos.`,
  );

  const enriched = crossReferenceEvaluationsWithSigaa(
    rawEvaluations,
    disciplines,
    professors,
    departments,
  );
  const matched = enriched.filter((ev) => ev.isSigaaVerified);
  const verified = matched.length > 0 ? matched : enriched;
  const evaluations = canonicalizeDepartments(verified);

  const partition = partitionEvaluationsByModeration(
    evaluations,
    approvedHashes,
    blockedHashes,
  );
  const generatedAt = new Date().toISOString();

  console.log(
    `[scrape:evaluations] Moderação: ${partition.approved.length} aprovadas, ${partition.blocked.length} bloqueadas, ${partition.pending.length} pendentes.`,
  );

  const official = await writeBundle(
    outPath,
    generatedAt,
    partition.approved,
    professors,
  );
  console.log(
    `[scrape:evaluations] Oficial -> ${outPath} (${partition.approved.length} avaliações, ${official.profileCount} perfis, ${official.sizeKb} KB).`,
  );

  if (previewOutPath) {
    const preview = await writeBundle(
      previewOutPath,
      generatedAt,
      partition.preview,
      professors,
    );
    console.log(
      `[scrape:evaluations] Preview -> ${previewOutPath} (${partition.preview.length} avaliações, ${preview.profileCount} perfis, ${preview.sizeKb} KB).`,
    );
  }

  if (pendingOutPath) {
    await fs.mkdir(path.dirname(pendingOutPath), { recursive: true });
    const serializedPending = JSON.stringify(partition.pending, null, 2);
    await fs.writeFile(pendingOutPath, serializedPending, "utf-8");
    const pendingKb = (
      Buffer.byteLength(serializedPending, "utf-8") / 1024
    ).toFixed(1);
    console.log(
      `[scrape:evaluations] Pendentes -> ${pendingOutPath} (${partition.pending.length} itens, ${pendingKb} KB).`,
    );
  }
}

const isMain =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  main().catch((err) => {
    console.error("[scrape:evaluations] Erro fatal:", err);
    process.exit(1);
  });
}
