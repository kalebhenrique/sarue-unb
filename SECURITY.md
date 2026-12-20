# Política de Segurança — Saruê UnB

## Versões suportadas

Correções de segurança são aplicadas sempre na versão mais recente publicada em [GitHub Releases](https://github.com/kalebhenrique/sarue-unb/releases) e na Microsoft Store.

## Como reportar uma vulnerabilidade

**Não abra uma issue pública** para falhas de segurança.

Use o canal privado de **GitHub Security Advisories** do repositório:
[https://github.com/kalebhenrique/sarue-unb/security/advisories/new](https://github.com/kalebhenrique/sarue-unb/security/advisories/new)

Inclua, se possível:
- Descrição clara da vulnerabilidade e do impacto;
- Passos mínimos para reproduzir (ou prova de conceito);
- Versão do app e sistema operacional afetado.

## Escopo e compromisso

- Como o Saruê UnB é **local-first**, priorizamos relatos envolvendo exposição de credenciais no Stronghold, permissões excessivas no Tauri, *path traversal* no `vault.rs`, vazamento de tokens OAuth ou comprometimento da cadeia de atualização (Minisign).
- Nosso objetivo é confirmar o recebimento em até 72 horas e coordenar a correção antes da divulgação pública.

Para mais detalhes técnicos sobre o modelo de ameaça e auditoria de rede, consulte a [documentação de transparência](https://kalebhenrique.github.io/sarue-unb/privacidade/).
