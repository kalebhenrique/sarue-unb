# Produto

<!-- impeccable:product-schema 1 -->

## Plataforma

Desktop (Windows, macOS, Linux) e Android via Tauri v2 (interface React 19, TypeScript, Tailwind CSS e Base UI).

## Usuários

Alunos de graduação da Universidade de Brasília (UnB), usuários principais. Situação: matrícula ativa, rotina espalhada entre plataformas acadêmicas (SIGAA para matrícula e horários, Aprender 3 para aulas e prazos, Microsoft Teams para avisos e tarefas), cada uma com login e notificação próprios.

Objetivo do usuário: acompanhar avisos e prazos das disciplinas e montar a grade de matrícula sem cruzar abas manualmente.

Meta confirmada: distribuir o app para outros alunos da UnB — não é ferramenta apenas de uso pessoal. Onboarding, confiabilidade e polimento são requisitos de produto.

## Propósito do Produto

App nativo (desktop e Android) que reúne as plataformas acadêmicas da UnB — SIGAA, Aprender 3 e Microsoft Teams — em um único feed integrado, seguro e rápido: posts e tarefas com prazo, agregados e sincronizados. Em volta do feed, os módulos de apoio do dia a dia acadêmico: Monte sua Grade (busca de turmas, solver sem conflito e grades salvas por semestre), Meu Curso com fluxograma e integralização, Calendário, RU, Calculadora de IRA, Catálogo de Docentes e Avaliação Institucional.

Sucesso: o aluno abre um app e sabe o que há de novo e o que vence, sem visitar cada plataforma; na matrícula, monta uma grade viável em minutos.

## Posicionamento

Agregação *local-first* com credenciais em cofre criptografado no próprio dispositivo (Stronghold com chave no chaveiro do sistema operacional) e dados em SQLite local, combinada com o solver de grade específico do modelo de horários da UnB (turnos M/T/N, códigos de horário, conflitos). Nenhuma plataforma oficial oferece as duas coisas juntas; um agregador em nuvem não poderia copiar essa promessa de privacidade sem mudar de arquitetura.

## Contexto de Operação

- Empacotado como app nativo via Tauri v2 para **desktop (Windows, macOS, Linux) e Android**; não é um site.
- Distribuição: instaladores desktop (GitHub Releases com atualização assinada via Minisign), Microsoft Store (MSIX) e APK oficial no GitHub; builds de loja sinalizados por configuração própria.
- Coleta e sincronização feitas com as credenciais do próprio aluno; sincronização manual disparada pelo usuário (com opção de automação em segundo plano e, no Android, trava de Wi-Fi).
- Calendário e vocabulário da UnB: departamentos, códigos de disciplina, turnos Matutino/Vespertino/Noturno e período letivo/semestre.
- Projeto único (sem monorepo): `src/core` (domínio, casos de uso e adapters), `src/components` (interface), `src-tauri` (Rust: I/O, rede, scraping e commands) e `docs/` (documentação VitePress isolada).

## Capacidades e Restrições

Confirmado e funcional hoje:

- Onboarding em 2 passos (conectar contas ou importar histórico em PDF) e configuração de credenciais no Stronghold, com opção "explorar sem conectar".
- Feed unificado (posts e tarefas com prazo de SIGAA, Aprender 3 e Teams, marcação de concluído, seleção múltipla) e resumo do semestre.
- Disciplinas: notas e faltas gerenciáveis, desempenho geral e por semestre, plano de ensino e documentos da turma virtual (com notificação de novos arquivos).
- Monte sua Grade: departamentos, turmas com busca textual, solver de horários com turmas fixas e bloqueios, grades salvas por semestre.
- Meu Curso: fluxograma interativo (pré-requisitos, equivalências, tela cheia), integralização com projeção de horas em curso, editor de currículo e downloads (histórico, carteirinha, diploma, atestado).
- Calendário acadêmico com eventos próprios e sincronização opcional com Google Calendar (escopo mínimo `calendar.app.created`).
- RU: cardápio diário com saldo e extrato.
- Catálogo de Docentes com avaliações da comunidade (perfis SIGAA e Lattes).
- Avaliação Institucional do SIGAA respondida dentro do app.
- Calculadora de IRA com simulação de cenários futuros.
- Notificações do sistema: prazos, faltas, novos arquivos, cardápio do RU e nova versão do app.
- Backup/sincronização em pasta local (`Sarue Vault`), exportar/importar dados e tela de Configurações completa.

Restrições e pontos em aberto:

- Plataformas confirmadas no momento: **SIGAA, Aprender 3 e Microsoft Teams** (via autenticação institucional para turmas e avisos). O suporte ao MoodleMat foi removido da plataforma. Novas plataformas são escopo futuro.
- **Zero telemetria é o estado atual, não um compromisso permanente.** Qualquer coleta anônima futura será *opt-in* (com consentimento explícito) e reversível.
- Interface sempre em **português brasileiro (pt-BR)**.

## Compromissos de Marca

- Nome: **Saruê UnB**.
- Idioma da interface: pt-BR, sempre.
- Mascote: O Saruê (símbolo afetivo da UnB).
- Tom de voz: direto, acolhedor e informal-técnico, dirigido ao aluno ("suas plataformas acadêmicas reunidas").

## Evidências Disponíveis

- App funcional com telas implementadas em `src/screens/`.
- Identidade visual com o mascote Saruê (`sarue-hi.png`, `sarue-doubt.png`, `sarue-logo.png`).
- **Regra editorial:** não fabricar depoimentos, números de usuários ou provas sociais.

## Princípios de Produto

1. **Os dados do aluno pertencem ao aluno.** Credenciais no cofre do dispositivo, dados locais; qualquer coleta futura é anônima, *opt-in* e reversível.
2. **Uma fonte só.** O aluno não precisa caçar informação em várias plataformas; tudo chega agregado, com prazo visível.
3. **Confiança antes de escala.** Pedir credenciais institucionais exige transparência verificável em cada tela e documentação.
4. **Falar a língua do aluno.** pt-BR, vocabulário da UnB (departamento, turno, grade), sem jargão importado.
5. **App nativo de verdade.** Rápido e denso no desktop (atalhos, tela cheia, bandeja) e pensado para o polegar no Android (botão Voltar, bottom sheets, navegação inferior) — não um site encaixado numa janela.
