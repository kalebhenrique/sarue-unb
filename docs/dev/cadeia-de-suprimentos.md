# Builds e verificação de integridade

Os instaladores oficiais do Saruê UnB são gerados por workflows públicos em [`.github/workflows/`](https://github.com/kalebhenrique/sarue-unb/tree/main/.github/workflows):

| Workflow | Quando dispara | O que gera |
| :--- | :--- | :--- |
| [`release.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/release.yml) | Push de tag `v*` | Instaladores desktop (Windows NSIS, Linux AppImage/`.deb`, macOS) + `latest.json` |
| [`build-msix.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/build-msix.yml) | Push de tag `v*` ou manual | Pacote MSIX Windows x64 para a Microsoft Store |
| [`preview-android.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/preview-android.yml) | Execução dedicada | APK preview para Android |
| [`preview-macos.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/preview-macos.yml) | Execução dedicada | Build preview para macOS |

## Como a integridade é verificada

- **GitHub Releases:** o atualizador do Tauri usa a chave pública **Minisign** em `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`) para conferir cada atualização baixada de `releases/latest/download/latest.json`.
- **Microsoft Store:** a assinatura e a checagem do pacote MSIX ficam por conta da própria Microsoft.
- **Testes e lint:** `lint.yml`, `test-typescript.yml` e `test-rust.yml` rodam as verificações automáticas no repositório.
