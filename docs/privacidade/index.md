# Visão Geral e Fluxo de Dados

O **Saruê UnB** foi projetado com arquitetura **local-first**: não existe banco de dados em nuvem, servidor de autenticação próprio, proxy ou serviço de telemetria mantido pelos desenvolvedores.

Toda afirmação desta seção aponta diretamente para o arquivo responsável no repositório público [`kalebhenrique/sarue-unb`](https://github.com/kalebhenrique/sarue-unb).

## Para onde seus dados vão (e para onde não vão)

<div class="data-flow">
  <div class="df-zone df-zone--local">
    <div class="df-zone__title">1. Seu dispositivo (tudo fica local por padrão)</div>
    <div class="df-row">
      <div class="df-node">
        <strong>Interface React</strong>
        <span>WebView com CSP restrita</span>
      </div>
      <div class="df-arrow">⇄</div>
      <div class="df-node">
        <strong>Core TypeScript</strong>
        <span><code>src/core/</code></span>
      </div>
      <div class="df-arrow">⇄</div>
      <div class="df-node">
        <strong>Driver Rust</strong>
        <span><code>src-tauri/src/</code></span>
      </div>
    </div>
    <div class="df-sublabel">Armazenamento exclusivamente local</div>
    <div class="df-row df-row--storage">
      <div class="df-node df-node--accent">
        <strong>Stronghold</strong>
        <span>Senhas e tokens (chave no OS Keyring)</span>
      </div>
      <div class="df-node">
        <strong>SQLite local</strong>
        <span>Notas, faltas, feed e histórico</span>
      </div>
      <div class="df-node">
        <strong>Sarue Vault (opcional)</strong>
        <span>Backup em pasta escolhida</span>
      </div>
    </div>
  </div>

  <div class="df-connector">
    <span>↕ HTTPS direto do seu dispositivo — <strong>sem servidor próprio do Saruê no meio</strong></span>
  </div>

  <div class="df-split">
    <div class="df-zone">
      <div class="df-zone__title">2. Serviços externos diretos</div>
      <ul class="df-list">
        <li><strong>UnB:</strong> <code>sigaa.unb.br</code>, <code>autenticacao.unb.br</code>, <code>aprender3.unb.br</code></li>
        <li><strong>Microsoft Teams (opcional):</strong> APIs oficiais Microsoft / Graph</li>
        <li><strong>Google Calendar (opcional):</strong> apenas agenda <em>"Saruê UnB"</em> (<code>calendar.app.created</code>)</li>
        <li><strong>Feedback (opcional e manual):</strong> <code>www.sarue.app.br/api/feedback</code> (cria issue pública no GitHub)</li>
      </ul>
    </div>
    <div class="df-zone">
      <div class="df-zone__title">3. Somente leitura pública</div>
      <ul class="df-list">
        <li><strong>Catálogo estático:</strong> <code>gh-pages/data/*.json</code> (grade, cursos, RU, calendário)</li>
        <li><strong>Atualizações:</strong> GitHub Releases (Minisign) ou Microsoft Store</li>
      </ul>
    </div>
  </div>
</div>

## O que o Saruê **nunca** faz

- Não envia matrícula, CPF, senha, notas, faltas ou histórico para servidores dos desenvolvedores.
- Atualmente não inclui Google Analytics, Mixpanel, Sentry, PostHog ou SDKs de anúncios (qualquer telemetria futura seria anônima, *opt-in* e reversível).
- Não intercepta sua sessão em proxies de terceiros — a conexão HTTPS sai diretamente do seu computador ou celular.
- Não lê agendas pessoais do Google: quando você ativa a sincronização opcional, o app pede apenas o escopo mínimo `calendar.app.created`.

## Próximos passos da auditoria

- [Mapa Auditável de Dados](/privacidade/mapa-de-dados) — tabela por dado com finalidade, local de armazenamento, destino e link direto no código.
- [Auditoria de Rede](/privacidade/auditoria-de-rede) — todos os domínios encontrados no código Rust e como conferir sozinho.
- [Modelo de Ameaça](/privacidade/modelo-de-ameaca) — o que o app protege e, com transparência, o que **não** protege.
- [FAQ de Confiança](/privacidade/faq-confianca) — respostas diretas sobre senhas, builds e revogação de acesso.
