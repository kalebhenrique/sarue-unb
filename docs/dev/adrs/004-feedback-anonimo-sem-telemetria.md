# ADR 004 — Feedback anônimo, sem telemetria e sem rastreamento

**Status:** Aceito

## Contexto

O app não embute SDKs de analytics, telemetria ou crash reporting — toda requisição que sai do dispositivo é autenticada e solicitada pelo próprio usuário (SIGAA, Aprender 3, Google Calendar). Ainda assim, é preciso um canal para o aluno reportar bugs e sugerir melhorias, sem coletar dados pessoais (nome, e-mail, matrícula, credenciais) e sem que serviços de terceiros consigam rastrear a origem dos envios.

## Decisão

Feedback **somente sob ação explícita do usuário** (`src/components/feedback/FeedbackWidget.tsx`): nada é transmitido até ele abrir o widget e clicar em enviar. O envio (`src/lib/feedback.ts`) faz uma única requisição `POST` para uma função serverless **first-party** (`/api/feedback` no site do projeto, `sarue.app.br`, hospedada na Vercel — ver `api/feedback.js` no repositório `sarue-unb-site`), que cria a issue no repositório via API do GitHub usando um PAT do projeto. O app nunca vê o token do GitHub.

O que sai do dispositivo, e só o que sai:

- **Descrição** — texto livre, único campo obrigatório. Nada além do que o usuário digita é enviado.
- **Dados do dispositivo são opt-in** (checkbox desmarcado por padrão) e se limitam a três campos declarados na interface: sistema operacional, versão do app e tela atual. Não existe identificador de dispositivo, ID de instalação, nem qualquer dado de sessão.
- **Sem analytics em nenhum momento:** feedback é a única requisição não-autenticada que o app faz; não há evento, métrica ou log de uso enviado a serviço nenhum.

Como a origem não é rastreável:

- **Cadeia fechada de duas pontas:** app → função first-party → API do GitHub. Nenhum serviço de terceiros de análise (Sentry, Google Analytics, Mixpanel etc.) entra no caminho — o app não carrega script nem beacon de terceiro algum.
- **A issue nasce sem autor real:** quem cria a issue é a conta do projeto (via PAT), com rodapé fixo "_Enviado de forma anônima pelo app Saruê UnB_". O GitHub jamais vê o IP ou a identidade do aluno — para o GitHub, quem requisita é o egress da função serverless.
- **IP transitório e não persistido:** a função usa o IP da requisição apenas para o rate limit anti-abuse (5 envios por 15 min, mapa em memória por instância) — não grava IP, não mantém log de acesso próprio e o mapa morre a cada cold start.
- **Segredo no header (`x-feedback-key`)** autentica o app junto à função, que responde 404 (não 401) a chaves erradas para não revelar a existência da rota.

## Consequências

- **Positivas:** privacidade verificável — código do app e da função são públicos, e cada feedback é uma issue pública inspecionável; impossibilidade técnica de perfilar uso individual; autor anônimo na issue evita exposição do aluno.
- **Trade-offs:** o segredo compartilhado embarcado no binário é extraível por engenharia reversa, então o anti-abuse é best effort; a Vercel, como hospedeira, vê o IP da requisição (inevitável em qualquer contato HTTP, e sem acesso aos dados além do payload); sem telemetria automática, o diagnóstico de bugs depende do que o usuário descrever — mitigado pelos dados de dispositivo opt-in e pelo suporte a print (opt-in, publicado na branch pública `feedback-prints`).
