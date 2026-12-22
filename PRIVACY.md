# Política de Privacidade — Saruê UnB

**Última atualização:** 21 de dezembro de 2026  
**Versão:** 1.0.1  
**Repositório Oficial:** [https://github.com/kalebhenrique/sarue-unb](https://github.com/kalebhenrique/sarue-unb)

---

## 1. Visão Geral e Compromisso com a Privacidade

O **Saruê UnB** é um agregador acadêmico multiplataforma (desktop e Android) de código aberto desenvolvido para estudantes da Universidade de Brasília (UnB). O projeto foi concebido sob o princípio de **arquitetura local-first** (_Local-First Architecture_), priorizando a privacidade, a soberania e a segurança dos dados do usuário.

**Nenhum dado pessoal, acadêmico ou credencial de acesso é enviado, coletado ou armazenado em servidores externos controlados pelos desenvolvedores do Saruê UnB ou por terceiros.**

---

## 2. Dados Manipulados e Armazenamento Local

### 2.1 Credenciais de Acesso (SIGAA, Aprender 3 e Microsoft Teams)

- Para viabilizar a sincronização de turmas, notas, tarefas e calendários, o usuário pode OPCIONALMENTE fornecer suas credenciais acadêmicas (matrícula, CPF e senhas institucionais).
- **Armazenamento Seguro:** Todas as senhas e tokens são salvos exclusivamente no dispositivo local do usuário dentro de um cofre criptográfico forte (**Stronghold/OS Keyring**), utilizando padrões modernos de criptografia autenticada (Argon2id, ChaCha20-Poly1305).
- **Sem Intermediários:** As credenciais nunca trafegam por servidores externos, proxies ou APIs de terceiros.

### 2.2 Dados Acadêmicos e Histórico

- Notas, menções, faltas, horários de aula, fluxos de matérias e simulações de IRA são salvos em um banco de dados **SQLite local** no computador do usuário.
- O usuário possui controle total para apagar ou reiniciar todos os dados salvos a qualquer momento através da opção "Apagar Dados e Credenciais" na aba de Configurações do aplicativo.

---

## 3. Comunicação de Rede e Conexões Externas

O aplicativo realiza requisições de rede **diretas** entre o dispositivo do usuário e os serviços abaixo (sem servidores intermediários do Saruê UnB):

1. **UnB (SIGAA e Aprender 3):** `sigaa.unb.br`, `sig.unb.br`, `autenticacao.unb.br` e `aprender3.unb.br`
2. **Microsoft Teams / Educação (OPCIONAL):** `login.microsoftonline.com`, `teams.microsoft.com`, `teams.cloud.microsoft`, `amer.ng.msg.teams.microsoft.com`, `brazil.ng.msg.teams.microsoft.com`, `chatsvcagg.teams.microsoft.com`, `ic3.teams.office.com`, `api.spaces.skype.com`, `assignments.onenote.com`, `onenote.com` e `graph.microsoft.com`
3. **Google Calendar API (OPCIONAL):** `accounts.google.com`, `oauth2.googleapis.com` e `www.googleapis.com` (`/calendar/v3`) — utilizada **exclusivamente** caso o usuário opte por ativar a sincronização automática na tela de Calendário. A integração usa o escopo mínimo `calendar.app.created` (cria e gerencia apenas a agenda secundária **"Saruê UnB"**, sem ler ou alterar compromissos pessoais de outras agendas), com tokens salvos apenas no cofre criptografado local (Stronghold/OS Keyring).
4. **Dados públicos estáticos e atualizações:** `kalebhenrique.github.io`, `raw.githubusercontent.com` (catálogos públicos em `/data/*.json`), `docs.google.com` (planilha pública de avaliações de docentes e formulário externo aberto no navegador), `github.com` e `api.github.com` (verificação e download de versões no GitHub Releases).
5. **Envio de Feedback (OPCIONAL e manual):** `www.sarue.app.br/api/feedback` (hospedado em `sarue-unb-site.vercel.app`). Acionado **exclusivamente** quando você preenche e envia o formulário de feedback no app. O endpoint cria uma **issue pública no GitHub** com o tipo (`feedback` ou `bug`), a descrição digitada e — somente se você marcar a opção correspondente — sistema operacional, versão do app e nome da tela atual. Nenhum dado acadêmico, senha ou CPF é enviado.

Nenhuma outra conexão de rede é realizada para coleta de telemetria ou analytics. A lista auditável e o comando para conferi-la no código estão disponíveis em [https://kalebhenrique.github.io/sarue-unb/privacidade/auditoria-de-rede](https://kalebhenrique.github.io/sarue-unb/privacidade/auditoria-de-rede).

---

## 4. Telemetria, Rastreamento e Publicidade

- **Zero Telemetria:** O aplicativo não utiliza Google Analytics, Mixpanel, Sentry, PostHog ou qualquer ferramenta similar de análise de comportamento.
- **Zero Anúncios:** O Saruê UnB é totalmente gratuito, sem propagandas ou monetização.
- **Zero Compartilhamento com Terceiros:** Não há venda, repasse ou licenciamento de dados para quaisquer terceiros.

---

## 5. Distribuição e Atualizações

- **Microsoft Store:** Na versão distribuída através da Microsoft Store, as atualizações de versão e verificação de integridade dos pacotes são gerenciadas exclusivamente pela infraestrutura oficial da Microsoft Store.
- **GitHub Releases:** Na versão avulsa para desktop, o aplicativo consulta os lançamentos públicos do GitHub para sinalizar atualizações OPCIONAIS assinadas criptograficamente.

---

## 6. Direitos do Usuário (LGPD)

Em total conformidade com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018 - LGPD):

- Como os dados residem integralmente no seu dispositivo, você tem total acesso, portabilidade e exclusão imediata dos mesmos simplesmente excluindo o banco de dados local ou desinstalando o software.

---

## 7. Contato e Suporte

Caso tenha dúvidas sobre a segurança, privacidade ou código do projeto, entre em contato através do repositório oficial:

- **GitHub Issues:** [https://github.com/kalebhenrique/sarue-unb/issues](https://github.com/kalebhenrique/sarue-unb/issues)

---

## English Summary

_Saruê UnB is a local-first desktop application for University of Brasília students. It does not collect, track, or share any personal data. All student credentials and academic records remain encrypted and stored locally on your device. Network requests are made strictly and directly to official university servers (sigaa.unb.br, aprender3.unb.br, teams.microsoft.com)._
