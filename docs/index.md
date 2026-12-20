---
layout: home

hero:
  name: Saruê UnB
  text: Transparência total para seus dados acadêmicos
  tagline: Cliente open-source e local-first para estudantes da UnB. Sem servidor próprio, sem telemetria e com cada afirmação verificável no código-fonte.
  actions:
    - theme: brand
      text: Como tratamos seus dados
      link: /privacidade/
    - theme: alt
      text: Instalação e atualizações
      link: /usuario/instalacao-e-atualizacoes
    - theme: alt
      text: Documentação Dev
      link: /dev/

features:
  - title: Zero backend próprio
    details: O app conversa direto da sua máquina com SIGAA, Aprender 3, Microsoft Teams e (opcionalmente) Google Calendar. Não existe servidor intermediário do Saruê.
  - title: Cofre local criptografado
    details: Credenciais e tokens ficam salvos exclusivamente no seu dispositivo via Stronghold com chave gerenciada pelo chaveiro do sistema operacional (OS Keyring).
  - title: Rede e permissões auditáveis
    details: Lista fechada de domínios externos, CSP restrita no WebView e permissões explícitas do Tauri v2 — tudo conferível com um único comando no repositório.
  - title: Builds públicos e assinados
    details: Instaladores gerados por workflows públicos no GitHub Actions. Atualizações fora da Microsoft Store são verificadas criptograficamente via Minisign.
---
