use serde::{Deserialize, Serialize};
use specta::Type;
use std::path::{Path, PathBuf};

/// Limite máximo de tamanho por arquivo JSON do Vault (10 MB).
pub const VAULT_MAX_FILE_BYTES: usize = 10 * 1024 * 1024;

/// Nomes da subpasta criada automaticamente conforme o canal da build.
pub const VAULT_SUBDIR_PROD: &str = "Sarue Vault";
pub const VAULT_SUBDIR_PREVIEW: &str = "Sarue Vault (Preview)";
pub const VAULT_SUBDIR_DEV: &str = "Sarue Vault (Dev)";

/// Determina o nome da subpasta do Vault a partir do identificador do app.
pub fn vault_subdir_name_for_identifier(identifier: &str, is_debug: bool) -> &'static str {
    if identifier.ends_with(".preview") {
        VAULT_SUBDIR_PREVIEW
    } else if identifier.ends_with(".dev") || is_debug {
        VAULT_SUBDIR_DEV
    } else {
        VAULT_SUBDIR_PROD
    }
}

pub fn current_vault_subdir_name(app: &tauri::AppHandle) -> &'static str {
    vault_subdir_name_for_identifier(&app.config().identifier, cfg!(debug_assertions))
}

/// Whitelist fechada de arquivos permitidos dentro da pasta do Vault.
/// Protege contra path traversal e impede leitura/escrita em arquivos de terceiros.
pub const ALLOWED_VAULT_FILES: &[&str] = &["sarue-vault.json"];

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PickedVaultDirDto {
    pub location: String,
    pub display_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct VaultValidationDto {
    pub valid: bool,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct VaultFileDto {
    pub filename: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct VaultFileStatDto {
    pub dir_exists: bool,
    pub exists: bool,
    pub fingerprint: Option<String>,
}

/// Garante que o nome de arquivo está na whitelist fechada do Vault.
pub fn validate_vault_filename(filename: &str) -> Result<(), String> {
    if ALLOWED_VAULT_FILES.contains(&filename) {
        Ok(())
    } else {
        Err(format!("Arquivo não permitido no Vault: '{filename}'"))
    }
}

/// Resolve o diretório efetivo do Vault a partir da pasta escolhida pelo usuário:
/// - Se o usuário já escolheu a pasta com o nome esperado do canal (`Sarue Vault`,
///   `Sarue Vault (Preview)` ou `Sarue Vault (Dev)`) ou uma pasta que já contém
///   `sarue-vault.json`, usa essa pasta diretamente (evita aninhar pastas).
/// - Caso contrário, cria (ou reutiliza) a subpasta correspondente dentro dela.
pub fn resolve_desktop_vault_dir(selected: &Path, subdir_name: &str) -> Result<PathBuf, String> {
    let is_already_vault_name = selected
        .file_name()
        .and_then(|n| n.to_str())
        .map(|n| n.eq_ignore_ascii_case(subdir_name))
        .unwrap_or(false);

    if is_already_vault_name || selected.join("sarue-vault.json").is_file() {
        return Ok(selected.to_path_buf());
    }

    let vault_dir = selected.join(subdir_name);
    std::fs::create_dir_all(&vault_dir)
        .map_err(|e| format!("Falha ao criar pasta '{subdir_name}': {e}"))?;
    Ok(vault_dir)
}

#[cfg(desktop)]
pub async fn pick_desktop_vault_directory(
    app: &tauri::AppHandle,
) -> Result<Option<PickedVaultDirDto>, String> {
    use tauri_plugin_dialog::DialogExt;

    let subdir_name = current_vault_subdir_name(app);
    let title = format!("Escolher pasta onde criar '{subdir_name}'");
    let app_handle = app.clone();
    let picked = tokio::task::spawn_blocking(move || {
        app_handle
            .dialog()
            .file()
            .set_title(&title)
            .blocking_pick_folder()
    })
    .await
    .map_err(|e| format!("Falha ao abrir seletor de pasta: {e}"))?;

    let Some(file_path) = picked else {
        return Ok(None);
    };

    let selected_path = file_path
        .into_path()
        .map_err(|e| format!("Caminho de pasta inválido: {e}"))?;

    let path =
        tokio::task::spawn_blocking(move || resolve_desktop_vault_dir(&selected_path, subdir_name))
            .await
            .map_err(|e| format!("Falha ao preparar pasta do Vault: {e}"))??;

    let display_name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| subdir_name.to_string());

    Ok(Some(PickedVaultDirDto {
        location: path.to_string_lossy().into_owned(),
        display_name,
    }))
}

pub fn validate_desktop_vault_directory(dir: &Path) -> VaultValidationDto {
    if !dir.exists() {
        return VaultValidationDto {
            valid: false,
            reason: Some("A pasta do Vault não existe mais neste caminho.".to_string()),
        };
    }
    if !dir.is_dir() {
        return VaultValidationDto {
            valid: false,
            reason: Some("O caminho selecionado não é uma pasta.".to_string()),
        };
    }

    // Testa permissão real de escrita criando e removendo um arquivo temporário
    let probe_name = format!(".sarue-probe-{}.tmp", rand::random::<u32>());
    let probe_path = dir.join(probe_name);
    match std::fs::write(&probe_path, b"ok") {
        Ok(()) => {
            let _ = std::fs::remove_file(&probe_path);
            VaultValidationDto {
                valid: true,
                reason: None,
            }
        }
        Err(err) => VaultValidationDto {
            valid: false,
            reason: Some(format!("Sem permissão de escrita na pasta do Vault: {err}")),
        },
    }
}

pub fn stat_desktop_vault_file(dir: &Path, filename: &str) -> Result<VaultFileStatDto, String> {
    validate_vault_filename(filename)?;
    if !dir.is_dir() {
        return Ok(VaultFileStatDto {
            dir_exists: false,
            exists: false,
            fingerprint: None,
        });
    }

    let path = dir.join(filename);
    match std::fs::metadata(&path) {
        Ok(meta) if meta.is_file() => {
            let modified_part = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| format!("{}:{}", d.as_secs(), d.subsec_nanos()))
                .unwrap_or_else(|| "0:0".to_string());
            Ok(VaultFileStatDto {
                dir_exists: true,
                exists: true,
                fingerprint: Some(format!("{}:{}", meta.len(), modified_part)),
            })
        }
        Ok(_) => Ok(VaultFileStatDto {
            dir_exists: true,
            exists: false,
            fingerprint: None,
        }),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(VaultFileStatDto {
            dir_exists: true,
            exists: false,
            fingerprint: None,
        }),
        Err(err) => Err(format!("Falha ao inspecionar '{filename}': {err}")),
    }
}

pub fn read_desktop_vault_files(
    dir: &Path,
    filenames: &[String],
) -> Result<Vec<VaultFileDto>, String> {
    if !dir.is_dir() {
        return Err("Pasta do Vault indisponível.".to_string());
    }

    let mut out = Vec::new();
    for name in filenames {
        validate_vault_filename(name)?;
        let path = dir.join(name);
        if !path.is_file() {
            continue;
        }
        let metadata =
            std::fs::metadata(&path).map_err(|e| format!("Falha ao inspecionar '{name}': {e}"))?;
        if metadata.len() as usize > VAULT_MAX_FILE_BYTES {
            return Err(format!("Arquivo '{name}' excede o limite de 10 MB."));
        }
        let content =
            std::fs::read_to_string(&path).map_err(|e| format!("Falha ao ler '{name}': {e}"))?;
        out.push(VaultFileDto {
            filename: name.clone(),
            content,
        });
    }
    Ok(out)
}

/// Escrita atômica: grava em `.tmp` na mesma pasta e renomeia para o destino final,
/// evitando arquivos truncados durante sincronização do Syncthing/Drive/OneDrive/iCloud.
pub fn write_desktop_vault_file_atomic(
    dir: &Path,
    filename: &str,
    content: &str,
) -> Result<(), String> {
    validate_vault_filename(filename)?;
    if content.len() > VAULT_MAX_FILE_BYTES {
        return Err(format!(
            "Conteúdo de '{filename}' excede o limite de 10 MB."
        ));
    }
    if !dir.is_dir() {
        return Err("Pasta do Vault indisponível.".to_string());
    }

    let target: PathBuf = dir.join(filename);
    let tmp_name = format!(".{filename}.{}.tmp", rand::random::<u32>());
    let tmp_path: PathBuf = dir.join(tmp_name);

    std::fs::write(&tmp_path, content.as_bytes())
        .map_err(|e| format!("Falha ao gravar arquivo temporário de '{filename}': {e}"))?;

    if let Err(err) = std::fs::rename(&tmp_path, &target) {
        // No Windows, `fs::rename` pode falhar se o arquivo de destino já existir em
        // sistemas de arquivos remotos/OneDrive; fallback seguro removendo e renomeando.
        if target.exists() {
            let _ = std::fs::remove_file(&target);
            if std::fs::rename(&tmp_path, &target).is_ok() {
                return Ok(());
            }
        }
        let _ = std::fs::remove_file(&tmp_path);
        return Err(format!(
            "Falha ao finalizar gravação de '{filename}': {err}"
        ));
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_non_whitelisted_and_traversal_filenames() {
        assert!(validate_vault_filename("sarue-vault.json").is_ok());
        assert!(validate_vault_filename("../secret.json").is_err());
        assert!(validate_vault_filename("sub/sarue-vault.json").is_err());
        assert!(validate_vault_filename("stronghold.vault").is_err());
    }

    #[test]
    fn atomic_write_and_read_roundtrip() {
        let dir = std::env::temp_dir().join(format!("sarue_vault_test_{}", rand::random::<u32>()));
        std::fs::create_dir_all(&dir).expect("create temp vault dir");

        let validation = validate_desktop_vault_directory(&dir);
        assert!(validation.valid);
        assert!(validation.reason.is_none());

        write_desktop_vault_file_atomic(&dir, "sarue-vault.json", r#"{"ok":1}"#)
            .expect("write initial");
        write_desktop_vault_file_atomic(&dir, "sarue-vault.json", r#"{"ok":2}"#)
            .expect("overwrite atomic");

        let files =
            read_desktop_vault_files(&dir, &["sarue-vault.json".to_string()]).expect("read files");

        assert_eq!(files.len(), 1);
        assert_eq!(files[0].filename, "sarue-vault.json");
        assert_eq!(files[0].content, r#"{"ok":2}"#);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn validates_nonexistent_directory_as_invalid() {
        let missing =
            std::env::temp_dir().join(format!("sarue_vault_missing_{}", rand::random::<u32>()));
        let validation = validate_desktop_vault_directory(&missing);
        assert!(!validation.valid);
        assert!(validation.reason.is_some());
    }

    #[test]
    fn resolves_subdir_name_by_channel() {
        assert_eq!(
            vault_subdir_name_for_identifier("br.unb.sarue", false),
            "Sarue Vault"
        );
        assert_eq!(
            vault_subdir_name_for_identifier("br.unb.sarue.preview", false),
            "Sarue Vault (Preview)"
        );
        assert_eq!(
            vault_subdir_name_for_identifier("br.unb.sarue.dev", false),
            "Sarue Vault (Dev)"
        );
        assert_eq!(
            vault_subdir_name_for_identifier("br.unb.sarue", true),
            "Sarue Vault (Dev)"
        );
    }

    #[test]
    fn resolve_creates_sarue_vault_subdir_and_avoids_nesting() {
        let base =
            std::env::temp_dir().join(format!("sarue_vault_parent_{}", rand::random::<u32>()));
        std::fs::create_dir_all(&base).expect("create parent dir");

        // 1. Pasta genérica → cria subpasta do canal
        let resolved =
            resolve_desktop_vault_dir(&base, VAULT_SUBDIR_PREVIEW).expect("resolve subdir");
        assert_eq!(resolved, base.join(VAULT_SUBDIR_PREVIEW));
        assert!(resolved.is_dir());

        // 2. Selecionar a própria pasta do canal → não aninha
        let same =
            resolve_desktop_vault_dir(&resolved, VAULT_SUBDIR_PREVIEW).expect("avoid nesting");
        assert_eq!(same, resolved);

        // 3. Pasta customizada que já tem sarue-vault.json → usa direto
        let custom = base.join("MeuCofreCustom");
        std::fs::create_dir_all(&custom).expect("create custom dir");
        std::fs::write(custom.join("sarue-vault.json"), "{}").expect("write vault");
        let custom_resolved =
            resolve_desktop_vault_dir(&custom, VAULT_SUBDIR_PROD).expect("keep existing vault");
        assert_eq!(custom_resolved, custom);

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn stat_reports_missing_and_changes_fingerprint_on_update() {
        let dir = std::env::temp_dir().join(format!("sarue_vault_stat_{}", rand::random::<u32>()));
        std::fs::create_dir_all(&dir).expect("create temp vault dir");

        let before = stat_desktop_vault_file(&dir, "sarue-vault.json").expect("stat before");
        assert!(before.dir_exists);
        assert!(!before.exists);
        assert!(before.fingerprint.is_none());

        write_desktop_vault_file_atomic(&dir, "sarue-vault.json", r#"{"ok":1}"#)
            .expect("write initial");
        let first = stat_desktop_vault_file(&dir, "sarue-vault.json").expect("stat first");
        assert!(first.dir_exists);
        assert!(first.exists);
        assert!(first.fingerprint.is_some());

        write_desktop_vault_file_atomic(&dir, "sarue-vault.json", r#"{"ok":12345}"#)
            .expect("write updated");
        let second = stat_desktop_vault_file(&dir, "sarue-vault.json").expect("stat second");
        assert_ne!(first.fingerprint, second.fingerprint);

        let _ = std::fs::remove_dir_all(&dir);
        let missing_dir = stat_desktop_vault_file(&dir, "sarue-vault.json").expect("stat missing");
        assert!(!missing_dir.dir_exists);
        assert!(!missing_dir.exists);
    }
}
