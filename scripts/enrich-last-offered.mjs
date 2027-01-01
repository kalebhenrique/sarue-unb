import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const SEMESTER_FROM_FILE_RE = /^classes-(\d{4})-(\d)\.json$/i;
const VALID_SEMESTER_RE = /^\d{4}\.[1-4]$/;

function updateLatest(map, code, semester) {
  if (!code || !semester || !VALID_SEMESTER_RE.test(semester)) return;
  const key = code.trim().toUpperCase();
  const prev = map.get(key);
  if (!prev || semester > prev) {
    map.set(key, semester);
  }
}

function collectFromProfessors(map, raw) {
  if (!Array.isArray(raw)) return;
  for (const prof of raw) {
    if (!prof || typeof prof !== 'object') continue;
    for (const td of prof.taught_disciplines || []) {
      if (td && typeof td.code === 'string' && typeof td.semester === 'string') {
        updateLatest(map, td.code, td.semester.trim());
      }
    }
  }
}

function collectFromClasses(map, raw, semester) {
  if (!Array.isArray(raw) || !semester) return;
  for (const item of raw) {
    if (item && typeof item.code === 'string') {
      updateLatest(map, item.code, semester);
    }
  }
}

function readGitGhPagesJson(relPath) {
  try {
    const out = execFileSync('git', ['show', `origin/gh-pages:${relPath}`], {
      maxBuffer: 90 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).toString('utf8');
    return JSON.parse(out);
  } catch (err) {
    console.warn(`[enrich-last-offered] falha ao ler origin/gh-pages:${relPath}: ${err?.message || err}`);
    return null;
  }
}

function listGitGhPagesClassFiles() {
  try {
    const out = execFileSync('git', ['ls-tree', '--name-only', 'origin/gh-pages', 'data/'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    }).toString('utf8');
    return out
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => SEMESTER_FROM_FILE_RE.test(path.basename(line)));
  } catch (err) {
    console.warn(`[enrich-last-offered] falha ao listar origin/gh-pages:data/: ${err?.message || err}`);
    return [];
  }
}

export async function buildLastOfferedIndex({ dataDir, offersDir } = {}) {
  const index = new Map();
  const dirs = [offersDir, dataDir].filter(Boolean).map((d) => path.resolve(d));
  let loadedProfessors = false;
  const loadedClassFiles = new Set();

  for (const dir of dirs) {
    if (!loadedProfessors) {
      try {
        const raw = JSON.parse(await fs.readFile(path.join(dir, 'professors.json'), 'utf8'));
        collectFromProfessors(index, raw);
        loadedProfessors = true;
      } catch {}
    }

    try {
      const entries = await fs.readdir(dir);
      for (const name of entries) {
        const m = name.match(SEMESTER_FROM_FILE_RE);
        if (!m || loadedClassFiles.has(name)) continue;
        try {
          const raw = JSON.parse(await fs.readFile(path.join(dir, name), 'utf8'));
          collectFromClasses(index, raw, `${m[1]}.${m[2]}`);
          loadedClassFiles.add(name);
        } catch {}
      }
    } catch {}
  }

  if (!loadedProfessors) {
    const raw = readGitGhPagesJson('data/professors.json');
    if (raw) collectFromProfessors(index, raw);
  }

  for (const relPath of listGitGhPagesClassFiles()) {
    const name = path.basename(relPath);
    if (loadedClassFiles.has(name)) continue;
    const m = name.match(SEMESTER_FROM_FILE_RE);
    if (!m) continue;
    const raw = readGitGhPagesJson(relPath);
    if (raw) collectFromClasses(index, raw, `${m[1]}.${m[2]}`);
  }

  return index;
}

export function applyLastOfferedToCurricula(curricula, lastOfferedIndex) {
  if (!Array.isArray(curricula) || lastOfferedIndex.size === 0) return 0;
  let annotated = 0;

  const annotateList = (list) => {
    if (!Array.isArray(list)) return;
    for (const d of list) {
      if (!d || typeof d.code !== 'string') continue;
      const sem = lastOfferedIndex.get(d.code.trim().toUpperCase());
      if (sem) {
        d.last_offered = sem;
        annotated++;
      }
    }
  };

  for (const c of curricula) {
    if (!c || typeof c !== 'object') continue;
    annotateList(c.elective_disciplines);
    if (Array.isArray(c.elective_groups)) {
      for (const g of c.elective_groups) {
        annotateList(g?.disciplines);
      }
    }
  }

  return annotated;
}

export function backfillComponentDetails(curricula) {
  if (!Array.isArray(curricula) || curricula.length === 0) return 0;

  const sameCourseIndex = new Map();
  const globalIndex = new Map();

  const record = (map, key, d) => {
    const hasPrereq = Boolean(d.prerequisites_raw || d.prerequisites?.length);
    const hasCoreq = Boolean(d.corequisites_raw || d.corequisites?.length);
    const hasEquiv = Boolean(d.equivalences_raw || d.equivalences?.length);
    if (!hasPrereq && !hasCoreq && !hasEquiv) return;

    const prev = map.get(key) || {};
    if (!prev.prerequisites_raw && d.prerequisites_raw) {
      prev.prerequisites_raw = d.prerequisites_raw;
      prev.prerequisites = d.prerequisites;
    } else if (!prev.prerequisites?.length && d.prerequisites?.length) {
      prev.prerequisites = d.prerequisites;
    }
    if (!prev.corequisites_raw && d.corequisites_raw) {
      prev.corequisites_raw = d.corequisites_raw;
      prev.corequisites = d.corequisites;
    } else if (!prev.corequisites?.length && d.corequisites?.length) {
      prev.corequisites = d.corequisites;
    }
    if (!prev.equivalences_raw && d.equivalences_raw) {
      prev.equivalences_raw = d.equivalences_raw;
      prev.equivalences = d.equivalences;
    } else if (!prev.equivalences?.length && d.equivalences?.length) {
      prev.equivalences = d.equivalences;
    }
    map.set(key, prev);
  };

  for (const c of curricula) {
    if (!c || typeof c !== 'object') continue;
    const courseId = String(c.course_id || '');
    const lists = [
      c.mandatory_disciplines,
      c.elective_disciplines,
      c.complementary_disciplines,
      ...(Array.isArray(c.elective_groups)
        ? c.elective_groups.map((g) => g?.disciplines)
        : []),
    ];
    for (const list of lists) {
      if (!Array.isArray(list)) continue;
      for (const d of list) {
        if (!d || typeof d.code !== 'string') continue;
        const code = d.code.trim().toUpperCase();
        if (courseId) record(sameCourseIndex, `${courseId}:${code}`, d);
        record(globalIndex, code, d);
      }
    }
  }

  let updated = 0;
  const applyToList = (list, courseId) => {
    if (!Array.isArray(list)) return;
    for (const d of list) {
      if (!d || typeof d.code !== 'string') continue;
      const code = d.code.trim().toUpperCase();
      const source =
        (courseId ? sameCourseIndex.get(`${courseId}:${code}`) : null) ||
        globalIndex.get(code);
      if (!source) continue;

      let touched = false;
      if (!d.prerequisites_raw && !d.prerequisites?.length && source.prerequisites?.length) {
        d.prerequisites = [...source.prerequisites];
        if (source.prerequisites_raw) d.prerequisites_raw = source.prerequisites_raw;
        touched = true;
      }
      if (!d.corequisites_raw && !d.corequisites?.length && source.corequisites?.length) {
        d.corequisites = [...source.corequisites];
        if (source.corequisites_raw) d.corequisites_raw = source.corequisites_raw;
        touched = true;
      }
      if (!d.equivalences_raw && !d.equivalences?.length && source.equivalences?.length) {
        d.equivalences = [...source.equivalences];
        if (source.equivalences_raw) d.equivalences_raw = source.equivalences_raw;
        touched = true;
      }
      if (touched) updated++;
    }
  };

  for (const c of curricula) {
    if (!c || typeof c !== 'object') continue;
    const courseId = String(c.course_id || '');
    applyToList(c.mandatory_disciplines, courseId);
    applyToList(c.elective_disciplines, courseId);
    applyToList(c.complementary_disciplines, courseId);
    if (Array.isArray(c.elective_groups)) {
      for (const g of c.elective_groups) {
        applyToList(g?.disciplines, courseId);
      }
    }
  }

  return updated;
}

if (process.argv[1] && process.argv[1].endsWith('enrich-last-offered.mjs')) {
  const args = process.argv.slice(2);
  const getArg = (flag, def) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && args[idx + 1] ? args[idx + 1] : def;
  };
  const input = path.resolve(getArg('--input', './public/data/curricula.json'));
  const offersDir = getArg('--offers-dir', '');
  const dataDir = path.dirname(input);

  const curricula = JSON.parse(await fs.readFile(input, 'utf8'));
  const index = await buildLastOfferedIndex({ dataDir, offersDir });
  const annotated = applyLastOfferedToCurricula(curricula, index);
  const backfilled = backfillComponentDetails(curricula);
  await fs.writeFile(input, JSON.stringify(curricula));
  console.log(
    `[enrich-last-offered] índice: ${index.size} códigos, ${annotated} last_offered, ${backfilled} detalhes propagados em ${path.relative(process.cwd(), input)}`,
  );
}
