import fs from 'node:fs/promises';
import path from 'node:path';

async function findDataDirs(dir) {
  const dirs = [];
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    let hasData = false;
    for (const entry of entries) {
      if (entry.isFile() && entry.name === 'professors.json') {
        hasData = true;
        break;
      }
    }
    if (hasData) {
      dirs.push(dir);
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        const nested = await findDataDirs(path.join(dir, entry.name));
        dirs.push(...nested);
      }
    }
  } catch {
    // ignora diretórios inacessíveis
  }
  return dirs;
}

const norm = (v) =>
  (v || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

async function main() {
  const args = process.argv.slice(2);
  const getArg = (flag, def) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && args[idx + 1] ? args[idx + 1] : def;
  };

  const outDir = path.resolve(getArg('--out-dir', './dist-data'));

  const inputDirs = [];
  const inputsIdx = args.indexOf('--inputs');
  if (inputsIdx >= 0) {
    for (let i = inputsIdx + 1; i < args.length; i++) {
      if (args[i].startsWith('--')) break;
      inputDirs.push(path.resolve(args[i]));
    }
  }

  const parentDir = getArg('--parent-dir', '');
  if (parentDir) {
    const discovered = await findDataDirs(path.resolve(parentDir));
    inputDirs.push(...discovered);
  }

  const uniqueInputDirs = Array.from(new Set(inputDirs));

  console.log(`[MergeProfessorsShards] Iniciando unificação de ${uniqueInputDirs.length} partes.`);
  console.log(`[MergeProfessorsShards] Pastas de entrada:`, uniqueInputDirs);
  console.log(`[MergeProfessorsShards] Pasta de saída: ${outDir}`);

  await fs.mkdir(outDir, { recursive: true });

  // Mesma chave de dedupe do buildProfessorsCatalog: nome normalizado.
  // Shards compartilham o mesmo classes.json, então os docentes derivados das
  // turmas aparecem em todos os shards; os enriquecidos (com SIAPE) aparecem
  // em apenas um. União de department_ids/discipline_codes e preferência
  // pelo registro com SIAPE/foto replicam a dedupe intra-run.
  const byNormName = new Map();

  let shardCount = 0;
  for (const dir of uniqueInputDirs) {
    try {
      const professorsPath = path.join(dir, 'professors.json');
      const professors = JSON.parse(await fs.readFile(professorsPath, 'utf-8'));
      if (!Array.isArray(professors) || professors.length === 0) {
        console.warn(`[MergeProfessorsShards] Aviso: professors.json vazio em ${dir}.`);
        continue;
      }
      shardCount++;
      for (const p of professors) {
        const key = norm(p.name);
        if (!key) continue;
        const existing = byNormName.get(key);
        if (existing) {
          if (!existing.siape && p.siape) existing.siape = p.siape;
          if (!existing.photo_url && p.photo_url) existing.photo_url = p.photo_url;
          if (!existing.sigaa_url && p.sigaa_url) existing.sigaa_url = p.sigaa_url;
          if (!existing.lattes_url && p.lattes_url) existing.lattes_url = p.lattes_url;
          if (!existing.email && p.email) existing.email = p.email;
          if (!existing.description && p.description) existing.description = p.description;
          if (!existing.interests && p.interests) existing.interests = p.interests;
          if (!existing.education && p.education) existing.education = p.education;
          if (!existing.taught_disciplines && p.taught_disciplines) {
            existing.taught_disciplines = p.taught_disciplines;
          }
          for (const dId of p.department_ids || []) {
            if (!existing.department_ids.includes(dId)) {
              existing.department_ids.push(dId);
            }
          }
          for (const code of p.discipline_codes || []) {
            if (!existing.discipline_codes.includes(code)) {
              existing.discipline_codes.push(code);
            }
          }
        } else {
          byNormName.set(key, {
            ...p,
            department_ids: [...(p.department_ids || [])],
            discipline_codes: [...(p.discipline_codes || [])],
          });
        }
      }
    } catch (e) {
      console.warn(`[MergeProfessorsShards] Aviso ao ler professors.json em ${dir}: ${e.message}`);
    }
  }

  const allProfessors = Array.from(byNormName.values()).sort((a, b) =>
    a.name.localeCompare(b.name, 'pt-BR'),
  );

  if (allProfessors.length === 0 || shardCount === 0) {
    throw new Error(
      `[MergeProfessorsShards] Proteção acionada: nenhum docente (${allProfessors.length}) ou shard válido (${shardCount}) encontrado! Abortando para não sobrescrever dados existentes na gh-pages.`
    );
  }

  const professorsPath = path.join(outDir, 'professors.json');
  await fs.writeFile(professorsPath, JSON.stringify(allProfessors, null, 2), 'utf-8');

  // Propaga grade-meta.json do gh-pages (baixado pelo workflow) com o total unificado
  const metaPath = path.join(outDir, 'grade-meta.json');
  try {
    const meta = JSON.parse(await fs.readFile(metaPath, 'utf-8'));
    meta.total_professors = allProfessors.length;
    await fs.writeFile(metaPath, JSON.stringify(meta, null, 2), 'utf-8');
    console.log(`[MergeProfessorsShards] grade-meta.json atualizado: total_professors=${allProfessors.length}.`);
  } catch {
    console.warn('[MergeProfessorsShards] grade-meta.json ausente; total não atualizado.');
  }

  const withSiape = allProfessors.filter((p) => Boolean(p.siape)).length;
  console.log(
    `[MergeProfessorsShards] Unificação concluída com sucesso!
- Total de Docentes: ${allProfessors.length} (${withSiape} com SIAPE)
- Arquivo salvo em: ${professorsPath}`
  );
}

main().catch((err) => {
  console.error('[MergeProfessorsShards] Falha fatal:', err);
  process.exit(1);
});
