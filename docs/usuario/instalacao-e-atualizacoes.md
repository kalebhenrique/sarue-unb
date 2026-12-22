# Instalação e atualizações

O Saruê UnB tem poucos canais oficiais de download, todos gerados a partir do repositório público [`kalebhenrique/sarue-unb`](https://github.com/kalebhenrique/sarue-unb).

## Onde baixar

| Canal | Sistema | Como atualiza |
| :--- | :--- | :--- |
| **Microsoft Store** | Windows | A própria Microsoft Store baixa e confere as atualizações (pacote MSIX gerado em `build-msix.yml`). |
| **GitHub Releases** | Windows (NSIS), Linux (AppImage / `.deb`), macOS (`.dmg` / `.app`) | Consulta `releases/latest/download/latest.json` e confere a assinatura **Minisign** antes de instalar. |
| **Versões preview** | Android (`.apk`) / macOS | Geradas manualmente ou pelas rotinas `preview-android.yml` e `preview-macos.yml`. |

## Assinatura das atualizações (GitHub Releases)

Nas versões desktop fora da Microsoft Store, o atualizador nativo do Tauri valida cada arquivo usando a chave pública Minisign guardada em [`src-tauri/tauri.conf.json`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/tauri.conf.json):

```json
"endpoints": [
  "https://github.com/kalebhenrique/sarue-unb/releases/latest/download/latest.json"
]
```

Se a assinatura não bater com a do build oficial, o app recusa a atualização na hora.
