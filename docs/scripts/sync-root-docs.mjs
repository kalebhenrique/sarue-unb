/**
 * Copia os arquivos Markdown da raiz do repositório para docs/dev/ antes do build,
 * mantendo os arquivos da raiz como fonte única (evita duplicação manual).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const docsDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rootDir = resolve(docsDir, '..');

const syncedDocs = [
  ['ARCHITECTURE.md', 'dev/arquitetura.md'],
  ['CONTRIBUTING.md', 'dev/contribuindo.md'],
  ['DESIGN.md', 'dev/design.md'],
  ['PRODUCT.md', 'dev/produto.md'],
];

const REPO_URL = 'https://github.com/kalebhenrique/sarue-unb';

const linkRewrites = [
  ['(./ARCHITECTURE.md)', '(/dev/arquitetura)'],
  ['(ARCHITECTURE.md)', '(/dev/arquitetura)'],
  ['(./CONTRIBUTING.md)', '(/dev/contribuindo)'],
  ['(CONTRIBUTING.md)', '(/dev/contribuindo)'],
  ['(./DESIGN.md)', '(/dev/design)'],
  ['(DESIGN.md)', '(/dev/design)'],
  ['(./PRODUCT.md)', '(/dev/produto)'],
  ['(PRODUCT.md)', '(/dev/produto)'],
  ['(./PRIVACY.md)', '(/privacidade/)'],
  ['(PRIVACY.md)', '(/privacidade/)'],
  ['(./SECURITY.md)', `(${REPO_URL}/blob/main/SECURITY.md)`],
  ['(SECURITY.md)', `(${REPO_URL}/blob/main/SECURITY.md)`],
  ['(./CODE_OF_CONDUCT.md)', `(${REPO_URL}/blob/main/CODE_OF_CONDUCT.md)`],
  ['(CODE_OF_CONDUCT.md)', `(${REPO_URL}/blob/main/CODE_OF_CONDUCT.md)`],
  ['(../../issues)', `(${REPO_URL}/issues)`],
  ['(./../../issues)', `(${REPO_URL}/issues)`],
];

function transformFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return content;

  const yamlBlock = match[1].trim();
  const body = content.slice(match[0].length).replace(/^\s+/, '');
  return `${body}\n\n::: details Tokens de design (YAML completo)\n\`\`\`yaml\n${yamlBlock}\n\`\`\`\n:::\n`;
}

for (const [src, dest] of syncedDocs) {
  const from = resolve(rootDir, src);
  const to = resolve(docsDir, dest);
  mkdirSync(dirname(to), { recursive: true });
  let content = readFileSync(from, 'utf8');
  for (const [search, replacement] of linkRewrites) {
    content = content.replaceAll(search, replacement);
  }
  content = transformFrontmatter(content);
  const note = `<!-- Gerado automaticamente a partir de ${src} na raiz. Edite o arquivo original. -->\n\n`;
  writeFileSync(to, note + content, 'utf8');
}

console.log(`Synced ${syncedDocs.length} root docs into docs/dev/.`);
