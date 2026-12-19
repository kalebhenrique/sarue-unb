import fs from "node:fs/promises";
import path from "node:path";
import {
  PROFESSOR_EVALUATIONS_CSV_URL,
  parseProfessorEvaluationsCsv,
  crossReferenceEvaluationsWithSigaa,
  canonicalizeDepartments,
  type Department,
  type PreEnrichedEvaluationsBundle,
  type ProfessorSigaaProfile,
  type ScrapedDiscipline,
  type ScrapedProfessor,
} from "@/core";

const CDN_BASES = [
  "https://kalebhenrique.github.io/sarue-unb/data",
  "https://raw.githubusercontent.com/kalebhenrique/sarue-unb/gh-pages/data",
];

const USER_AGENT = "Sarue-UnB/0.7.4 (CI Scraper; GitHub Actions)";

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

function parseArgs(): { outPath: string; dataDir?: string } {
  const args = process.argv.slice(2);
  let outPath = path.resolve(
    process.cwd(),
    "dist-data",
    "professor-evaluations.json",
  );
  let dataDir: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--out" && args[i + 1]) {
      outPath = path.resolve(process.cwd(), args[++i]);
    } else if (args[i] === "--data-dir" && args[i + 1]) {
      dataDir = path.resolve(process.cwd(), args[++i]);
    }
  }
  return { outPath, dataDir };
}

async function main() {
  const { outPath, dataDir } = parseArgs();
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
  const [professorsRaw, classesRaw, departmentsRaw] = await Promise.all([
    loadJsonWithFallback<ScrapedProfessor[]>("professors.json", dataDir),
    loadJsonWithFallback<unknown>("classes.json", dataDir),
    loadJsonWithFallback<Department[]>("departments.json", dataDir),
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

  // Coleta apenas os perfis SIGAA dos docentes efetivamente presentes nas avaliações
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

  const bundle: PreEnrichedEvaluationsBundle = {
    version: 1,
    generatedAt: new Date().toISOString(),
    evaluations,
    profilesBySiape,
  };

  await fs.mkdir(path.dirname(outPath), { recursive: true });
  const serialized = JSON.stringify(bundle);
  await fs.writeFile(outPath, serialized, "utf-8");

  const sizeKb = (Buffer.byteLength(serialized, "utf-8") / 1024).toFixed(1);
  console.log(
    `[scrape:evaluations] Concluído! ${evaluations.length} avaliações, ${Object.keys(profilesBySiape).length} perfis SIGAA -> ${outPath} (${sizeKb} KB).`,
  );
}

main().catch((err) => {
  console.error("[scrape:evaluations] Erro fatal:", err);
  process.exit(1);
});
