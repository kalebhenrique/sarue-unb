# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Alunos de graduação da Universidade de Brasília (UnB), usuários principais. Situação: matrícula ativa, rotina espalhada entre plataformas acadêmicas (SIGAA para matrícula/horários, Aprender 3 para aulas e prazos), cada uma com login e notificação próprios. Trabalho do usuário: acompanhar avisos e prazos das disciplinas e montar a grade de matrícula sem cruzar abas manualmente.

Meta confirmada: distribuir o app para outros alunos da UnB — não é ferramenta de uso pessoal apenas. Onboarding, confiabilidade e polimento são requisitos de produto.

## Product Purpose

App nativo (desktop e Android) que reúne as plataformas acadêmicas da UnB — SIGAA, Aprender 3 e Microsoft Teams — em um único feed integrado, seguro e rápido: posts e tarefas com prazo, agregados e sincronizados. Em volta do feed, os módulos de apoio do dia a dia acadêmico: Monte sua Grade (busca de turmas, solver sem conflito e grades salvas por semestre), Meu Curso com fluxograma e integralização, Calendário, RU, Calculadora de IRA, Catálogo de Docentes e Avaliação Institucional.

Sucesso: o aluno abre um app e sabe o que há de novo e o que vence, sem visitar cada plataforma; na matrícula, monta uma grade viável em minutos.

## Positioning

Agregação local-first com credenciais em cofre criptografado no próprio dispositivo (Stronghold) e dados em SQLite local, combinada com o solver de grade específico do modelo de horários da UnB (turnos M/T/N, códigos de horário, conflitos). Plataforma oficial nenhuma oferece as duas coisas juntas; um agregador em nuvem não poderia copiar a promessa de privacidade sem mudar de arquitetura.

## Operating Context

- Empacotado como app nativo via Tauri para **desktop (Windows, macOS, Linux) e Android** (UI web: React 19, Tailwind, Base UI); não é site.
- Distribuição: instaladores desktop, Microsoft Store e APK oficial no GitHub (o Android se atualiza direto pelo APK); build de Play Store sinalizado por flag própria.
- Scrape/sync das plataformas com credenciais do próprio aluno; sincronização manual disparada pelo usuário (com opção de automação em segundo plano e, no Android, trava de Wi-Fi).
- Calendário e vocabulário da UnB: departamentos, códigos de disciplina, turnos Matutino/Turno/Noturno, período letivo/semestre.
- Projeto único (sem monorepo): `src/core` (domínio/casos de uso/adapters), `src/components` (UI), `src-tauri` (Rust: I/O, scraping e commands).

## Capabilities and Constraints

Confirmado e funcional hoje:

- Onboarding em 2 passos (conectar contas ou importar histórico em PDF) e configuração de credenciais no Stronghold, com opção "explorar sem conectar".
- Feed unificado (posts e tarefas com `dueDate` de SIGAA, Aprender 3 e Teams, marcação de concluído, seleção múltipla), Dashboard com resumo do semestre.
- Disciplinas: notas e faltas gerenciáveis, desempenho geral e por semestre, plano de ensino e documentos da turma virtual (com notificação de novos arquivos).
- Monte sua Grade: departamentos, turmas com busca textual, solver de horários com turmas fixas e bloqueios, grades salvas por semestre.
- Meu Curso: fluxograma interativo (pré-requisitos, equivalências, tela cheia), integralização com projeção de horas em curso, editor de currículo e downloads (histórico, carteirinha, diploma, atestado).
- Calendário acadêmico com eventos próprios e sincronização com Google Agenda.
- RU: cardápio diário com saldo e extrato.
- Catálogo de Docentes com avaliações da comunidade (perfis SIGAA e Lattes).
- Avaliação Institucional do SIGAA respondida dentro do app.
- Calculadora de IRA com simulação de cenários futuros.
- Notificações do sistema: prazos, faltas, novos arquivos, cardápio do RU e nova versão do app.
- Sincronização com vault local, exportar/importar dados entre plataformas e tela de Settings completa.

Restrições e undecided (trabalho futuro não deve tratá-los como promessa):

- Plataformas confirmadas no momento: **SIGAA, Aprender 3 e Microsoft Teams** (via autenticação interativa institucional para turmas e avisos). MoodleMat removido da plataforma. Novas plataformas são escopo futuro.
- **Zero telemetria é o estado atual, não um compromisso permanente.** Telemetria anônima pode existir no futuro para melhorar a plataforma, sempre com consentimento do usuário e possibilidade de desativar. Não tratar "zero telemetria" como promessa eterna em copy novo.
- UI sempre em **português brasileiro**.

## Brand Commitments

- Nome: **Saruê UnB**.
- Idioma da UI: pt-BR, sempre.
- Mascote: O Saruê (símbolo afetivo da UnB).
- Voz atual na copy: direta, acolhedora e informal-técnica, dirigida ao aluno ("suas plataformas acadêmicas reunidas").

## Evidence on Hand

- App funcional com todas as telas implementadas em `src/screens/`.
- Identidade visual com o mascote Saruê (`sarue-hi.png`, `sarue-doubt.png`, `sarue-logo.png`). Trabalho futuro **não deve fabricar** depoimentos, números de usuários ou provas sociais.

## Product Principles

1. **Os dados do aluno pertencem ao aluno.** Credenciais no cofre do dispositivo, dados locais; qualquer coleta futura é anônima, opt-in e reversível.
2. **Uma fonte só.** O valor é o aluno não precisar caçar informação em várias plataformas; tudo chega agregado, com prazo visível.
3. **Confiança antes de escala.** Pedir credenciais institucionais exige transparência e cuidado em cada tela que as menciona.
4. **Falar a língua do aluno.** pt-BR, vocabulário da UnB (departamento, turno, grade), sem jargão importado.
5. **App nativo de verdade.** Rápido e denso no desktop (atalhos, tela cheia, bandeja) e pensado para o polegar no Android (botão Voltar, bottom sheets, tapbar) — não um site encaixado numa janela.
