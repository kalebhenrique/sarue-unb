# Cadeia de Suprimentos e Builds

Os binários oficiais do Saruê UnB são gerados por workflows públicos em [`.github/workflows/`](https://github.com/kalebhenrique/sarue-unb/tree/main/.github/workflows):

| Workflow | Gatilho | Artefato |
| :--- | :--- | :--- |
| [`release.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/release.yml) | Push de tag `v*` | Releases desktop (Windows NSIS, Linux AppImage/`.deb`, macOS) + `latest.json` |
| [`build-msix.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/build-msix.yml) | Push de tag `v*` ou manual | Pacote MSIX Windows x64 para Microsoft Store |
| [`preview-android.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/preview-android.yml) | Workflow dedicado | APK preview para Android |
| [`preview-macos.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/preview-macos.yml) | Workflow dedicado | Build preview para macOS |

## Verificação de integridade

- **GitHub Releases:** o updater do Tauri usa chave pública **Minisign** em `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`) para validar cada atualização baixada de `releases/latest/download/latest.json`.
- **Microsoft Store:** a assinatura e a verificação do pacote MSIX ficam a cargo da infraestrutura oficial da Microsoft.
- **Testes e lint contínuos:** `lint.yml`, `test-typescript.yml` e `test-rust.yml` rodam verificações automatizadas no repositório.
