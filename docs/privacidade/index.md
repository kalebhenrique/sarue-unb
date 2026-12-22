# Visão geral e fluxo de dados

O **Saruê UnB** funciona inteiro no seu computador ou celular. Não existe servidor nosso guardando sua senha, seu histórico nem seus acessos, e o app não envia dados de uso para nenhum serviço de rastreamento.

Cada afirmação desta página aponta para o arquivo exato no repositório público [`kalebhenrique/sarue-unb`](https://github.com/kalebhenrique/sarue-unb), para você conferir se quiser.

## Para onde seus dados vão (e para onde não vão)

<figure class="flow-diagram" aria-label="Diagrama de fluxo de dados do Saruê UnB">
<div class="flow-tier flow-tier--pub">
<div class="flow-tier__head">3. Só leitura pública (sem login)</div>
<div class="flow-items flow-items--2">
<div class="flow-box"><strong>Dados estáticos</strong><span>Grade, cursos, RU e calendário em <code>gh-pages/data/*.json</code></span></div>
<div class="flow-box"><strong>Atualizações</strong><span>GitHub Releases (Minisign) ou Microsoft Store</span></div>
</div>
</div>
<div class="flow-arrow">
<svg width="20" height="26" viewBox="0 0 20 26" aria-hidden="true"><line x1="10" y1="0" x2="10" y2="20" stroke="currentColor" stroke-width="2" /><path d="M4 15L10 22L16 15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>
<span>GET anônimo (não envia dados seus)</span>
</div>
<div class="flow-tier flow-tier--local">
<div class="flow-tier__head">1. No seu dispositivo (padrão)</div>
<div class="flow-pipeline">
<div class="flow-box"><strong>Interface React</strong><span>WebView restrita</span></div>
<span class="flow-inline-arrow" aria-hidden="true">⇄</span>
<div class="flow-box"><strong>Regras do app</strong><span><code>src/core/</code></span></div>
<span class="flow-inline-arrow" aria-hidden="true">⇄</span>
<div class="flow-box"><strong>Camada Rust</strong><span><code>src-tauri/src/</code></span></div>
</div>
<div class="flow-subhead">Armazenamento exclusivamente local</div>
<div class="flow-items flow-items--3">
<div class="flow-box"><strong>Stronghold</strong><span>Senhas e tokens (chave do sistema)</span></div>
<div class="flow-box"><strong>SQLite local</strong><span>Notas, faltas, feed e histórico</span></div>
<div class="flow-box flow-box--dashed"><strong>Sarue Vault (OPCIONAL)</strong><span>Backup na pasta que você escolher</span></div>
</div>
</div>
<div class="flow-branches">
<div class="flow-branch">
<div class="flow-arrow">
<svg width="20" height="26" viewBox="0 0 20 26" aria-hidden="true"><path d="M4 9L10 2L16 9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /><line x1="10" y1="3" x2="10" y2="21" stroke="currentColor" stroke-width="2" /><path d="M4 16L10 23L16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>
<span>HTTPS direto do seu aparelho</span>
</div>
<div class="flow-tier flow-tier--ext">
<div class="flow-tier__head">2. Conexões diretas com suas contas</div>
<div class="flow-stack">
<div class="flow-box"><strong>UnB</strong><span><code>sigaa.unb.br</code> · <code>autenticacao.unb.br</code> · <code>aprender3.unb.br</code></span></div>
<div class="flow-box flow-box--dashed"><strong>Microsoft Teams (OPCIONAL)</strong><span>APIs oficiais da Microsoft e Graph</span></div>
<div class="flow-box flow-box--dashed"><strong>Google Calendar (OPCIONAL)</strong><span>Só a agenda <em>Saruê UnB</em> (<code>calendar.app.created</code>)</span></div>
<div class="flow-box flow-box--dashed"><strong>Feedback (OPCIONAL e manual)</strong><span><code>sarue.app.br/api/feedback</code> → issue pública no GitHub</span></div>
</div>
</div>
</div>
<div class="flow-branch">
<div class="flow-arrow flow-arrow--blocked">
<svg width="20" height="26" viewBox="0 0 20 26" aria-hidden="true"><line x1="10" y1="0" x2="10" y2="22" stroke="currentColor" stroke-width="2" stroke-dasharray="4 3" /><line x1="4" y1="10" x2="16" y2="22" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" /><line x1="16" y1="10" x2="4" y2="22" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" /></svg>
<span>Nunca envia</span>
</div>
<div class="flow-tier flow-tier--blocked">
<div class="flow-tier__head">4. Para onde seus dados NÃO vão</div>
<div class="flow-stack">
<div class="flow-box"><strong>Servidor próprio do Saruê</strong><span>Não existe servidor intermediário nem banco na nuvem.</span></div>
<div class="flow-box"><strong>Analytics, anúncios ou rastreamento</strong><span>Sem Google Analytics, Sentry, Mixpanel, PostHog ou ads.</span></div>
<div class="flow-box"><strong>Proxy de terceiros</strong><span>Sua sessão HTTPS não passa por servidores de terceiros.</span></div>
</div>
</div>
</div>
</div>
</figure>

## O que o Saruê **nunca** faz

- Não envia matrícula, CPF, senha, notas, faltas ou histórico para servidores dos desenvolvedores.
- Não inclui hoje Google Analytics, Mixpanel, Sentry, PostHog nem anúncios. Se um dia houver alguma coleta de erro ou uso, ela será anônima, só com seu aceite explícito (*opt-in*) e fácil de desligar.
- Não passa sua sessão por proxy de terceiros: a conexão HTTPS sai direto do seu aparelho para os portais oficiais.
- Não lê suas agendas pessoais no Google. Ao ativar a sincronização OPCIONAL, o app pede apenas permissão para criar e editar a agenda secundária **"Saruê UnB"** (`calendar.app.created`).

## Como continuar a leitura

- [Mapa de dados](/privacidade/mapa-de-dados) — tabela com cada dado, onde fica salvo, para onde vai e o link do código.
- [Endereços de rede](/privacidade/auditoria-de-rede) — lista completa dos domínios acessados pelo app e um comando para conferir sozinho.
- [O que o app protege](/privacidade/modelo-de-ameaca) — o que o Saruê consegue proteger e, sem rodeios, o que fica fora do alcance dele.
- [Perguntas frequentes](/privacidade/faq-confianca) — respostas diretas sobre senhas, instaladores e como apagar tudo.
