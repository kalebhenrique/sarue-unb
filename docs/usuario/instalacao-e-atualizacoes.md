# Instalação e Atualizações

O Saruê UnB é distribuído por canais oficiais distintos, todos gerados a partir do repositório público [`kalebhenrique/sarue-unb`](https://github.com/kalebhenrique/sarue-unb).

## Canais disponíveis

| Canal | Plataforma | Como atualiza |
| :--- | :--- | :--- |
| **Microsoft Store** | Windows | Atualização e verificação gerenciadas pela própria Microsoft Store (pacote MSIX gerado em `build-msix.yml`). |
| **GitHub Releases** | Windows (NSIS), Linux (AppImage / `.deb`), macOS (`.dmg` / `.app`) | Checa `releases/latest/download/latest.json` e valida o pacote com assinatura **Minisign**. |
| **Previews** | Android (`.apk`) / macOS | Builds gerados manualmente ou por workflow em `preview-android.yml` e `preview-macos.yml`. |

## Verificação de assinatura (GitHub Releases)

As atualizações desktop distribuídas fora da Microsoft Store usam o updater nativo do Tauri com a chave pública Minisign declarada em [`src-tauri/tauri.conf.json`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/tauri.conf.json):

```json
"endpoints": [
  "https://github.com/kalebhenrique/sarue-unb/releases/latest/download/latest.json"
]
```

Se um pacote não corresponder à assinatura gerada no build oficial, a atualização é rejeitada automaticamente.
