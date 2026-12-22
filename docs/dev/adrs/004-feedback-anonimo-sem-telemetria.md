# ADR 004 — Feedback anônimo, sem telemetria e sem rastreamento

**Status:** Aceito

## Contexto

O app não traz SDKs de analytics, telemetria nem relatório automático de erros — toda conexão autenticada que sai do aparelho acontece a pedido do próprio usuário (SIGAA, Aprender 3, Google Calendar). Mesmo assim, precisamos de um canal para relatar bugs e sugerir melhorias sem pedir dados pessoais (nome, e-mail, matrícula, senha) e sem deixar serviços de terceiros rastrearem quem enviou.

## Decisão

O envio de feedback só acontece **quando o usuário abre o formulário e clica em enviar** (`src/components/feedback/FeedbackWidget.tsx`). O app (`src/lib/feedback.ts`) faz uma única requisição `POST` para uma função nossa (`/api/feedback` em `sarue.app.br`, hospedada na Vercel — veja `api/feedback.js` no repositório `sarue-unb-site`), que cria a issue pública no GitHub usando um token do próprio projeto. O app nunca tem acesso a esse token.

O que sai do aparelho, e só isso:

- **Descrição** — texto livre, único campo obrigatório. Nada além do que você digita é enviado.
- **Dados do aparelho são OPCIONAIS** (caixinha desmarcada por padrão) e se resumem a três campos mostrados na tela: sistema operacional, versão do app e tela atual. Não existe identificador de dispositivo, ID de instalação nem dado de sessão.
- **Sem analytics em nenhum momento:** feedback é a única requisição sem login que o app envia; nenhum evento, métrica ou log de uso vai para serviço algum.

Por que a origem não é rastreada:

- **Caminho curto, só duas pontas:** app → função do projeto → API do GitHub. Nenhum serviço externo de análise (Sentry, Google Analytics, Mixpanel etc.) participa — o app não carrega scripts nem beacons de terceiros.
- **Issue sem autor real:** quem cria a issue é a conta do projeto, com o rodapé fixo "_Enviado de forma anônima pelo app Saruê UnB_". O GitHub nunca vê o IP nem a identidade do aluno — para ele, o pedido vem do servidor da função.
- **IP usado só na memória, sem salvar:** a função usa o IP apenas para limitar abusos (5 envios a cada 15 min, em memória da própria instância). Ele não é gravado em disco nem em log próprio, e some toda vez que a função reinicia.
- **Chave no header (`x-feedback-key`)** identifica o app para a função, que responde `404` (não `401`) quando a chave é inválida para não expor a rota.

## Consequências

- **O que ganhamos:** privacidade conferível no código (tanto o app quanto a função são públicos, e cada envio vira uma issue visível); não há como montar perfil de uso individual; o envio anônimo evita expor o aluno.
- **Contrapartidas:** a chave embarcada no app pode ser extraída por engenharia reversa, então o limite contra abuso é apenas uma barreira básica; a Vercel, por hospedar a função, recebe o IP da conexão (algo inevitável em qualquer chamada HTTP, sem acesso a outros dados além do texto enviado); sem telemetria automática, investigar bugs depende do que o usuário descreve — ajudado pelos dados OPCIONAIS do aparelho e pelo anexo de print (OPCIONAL, publicado na branch pública `feedback-prints`).
