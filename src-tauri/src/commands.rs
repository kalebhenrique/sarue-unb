use crate::models::{
    Aprender3Creds, Course, FeedItem, PlatformType, SigaaCreds, SyncResult, TeamsCreds,
};
use crate::moodle::MoodleClient;
use crate::sigaa::SigaaClient;
use std::collections::HashMap;

use tauri::{command, AppHandle, Manager};

fn is_valid_vault_filename(filename: &str) -> bool {
    if filename.contains('/') || filename.contains('\\') || filename.contains("..") {
        return false;
    }

    if matches!(
        filename,
        "unb_vault.hold"
            | "unb_vault_dev.hold"
            | "unb_vault.hold.bak"
            | "unb_vault_dev.hold.bak"
            | "unb_vault.hold.corrupted.bak"
            | "unb_vault_dev.hold.corrupted.bak"
    ) {
        return true;
    }

    for prefix in ["unb_vault.hold.", "unb_vault_dev.hold."] {
        if let Some(rest) = filename
            .strip_prefix(prefix)
            .and_then(|s| s.strip_suffix(".bak"))
        {
            if !rest.is_empty() && rest.bytes().all(|b| b.is_ascii_digit()) {
                return true;
            }
        }
    }

    false
}

fn is_allowed_external_url(url: &str) -> bool {
    let trimmed = url.trim();
    trimmed
        .get(..7)
        .is_some_and(|p| p.eq_ignore_ascii_case("http://"))
        || trimmed
            .get(..8)
            .is_some_and(|p| p.eq_ignore_ascii_case("https://"))
}

fn is_valid_hex_key(key: &str) -> bool {
    key.len() == 64 && key.chars().all(|c| c.is_ascii_hexdigit())
}

fn write_vault_key_file(path: &std::path::Path, key: &str) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(path)
            .map_err(|e| {
                format!(
                    "Falha ao abrir arquivo de chave do cofre com modo 0600: {}",
                    e
                )
            })?;
        file.write_all(key.as_bytes())
            .map_err(|e| format!("Falha ao persistir chave do cofre no disco: {}", e))?;
    }
    #[cfg(not(unix))]
    {
        std::fs::write(path, key)
            .map_err(|e| format!("Falha ao persistir chave do cofre no disco: {}", e))?;
    }
    Ok(())
}

#[cfg(any(target_os = "linux", test))]
fn derive_vault_hex_key(secret_bytes: &[u8]) -> String {
    use sha2::Digest as _;
    let digest = sha2::Sha256::digest(secret_bytes);
    digest.iter().map(|b| format!("{:02x}", b)).collect()
}

#[cfg(target_os = "linux")]
async fn retrieve_flatpak_portal_key() -> Result<String, String> {
    let bytes = ashpd::desktop::secret::retrieve()
        .await
        .map_err(|e| e.to_string())?;
    if bytes.is_empty() {
        return Err("Secrets portal retornou segredo vazio".into());
    }
    Ok(derive_vault_hex_key(&bytes))
}

#[cfg(target_os = "linux")]
async fn get_or_create_flatpak_vault_key(app: &AppHandle) -> Result<String, String> {
    let (key_file_name, vault_filename) = if cfg!(debug_assertions) {
        ("vault_dev.key", "unb_vault_dev.hold")
    } else {
        ("vault.key", "unb_vault.hold")
    };

    let data_dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("Falha ao resolver diretório local de dados: {}", e))?;
    let _ = std::fs::create_dir_all(&data_dir);
    let key_file = data_dir.join(key_file_name);

    if key_file.exists() {
        if let Ok(content) = std::fs::read_to_string(&key_file) {
            let trimmed = content.trim().to_string();
            if is_valid_hex_key(&trimmed) {
                return Ok(trimmed);
            }
        }
    }

    match retrieve_flatpak_portal_key().await {
        Ok(portal_key) => Ok(portal_key),
        Err(portal_err) => {
            log::warn!(
                "[get_or_create_vault_key] Secrets portal indisponível no Flatpak: {}",
                portal_err
            );
            if data_dir.join(vault_filename).exists() {
                return Err(format!(
                    "Falha ao acessar o portal de segredos do sistema ({}). Desbloqueie o chaveiro e tente novamente para não perder o acesso ao cofre.",
                    portal_err
                ));
            }
            let mut key_bytes = [0u8; 32];
            rand::RngCore::fill_bytes(&mut rand::thread_rng(), &mut key_bytes);
            let generated_key = key_bytes
                .iter()
                .map(|b| format!("{:02x}", b))
                .collect::<String>();
            write_vault_key_file(&key_file, &generated_key)?;
            Ok(generated_key)
        }
    }
}

#[command]
#[specta::specta]
pub async fn get_or_create_vault_key(app: AppHandle) -> Result<String, String> {
    #[cfg(target_os = "linux")]
    if is_flatpak_install() {
        return get_or_create_flatpak_vault_key(&app).await;
    }

    tokio::task::spawn_blocking(move || get_or_create_vault_key_blocking(&app))
        .await
        .map_err(|e| format!("Falha interna ao obter chave do cofre: {}", e))?
}

fn get_or_create_vault_key_blocking(app: &AppHandle) -> Result<String, String> {
    // Tupla única de perfil de ambiente para eliminar duplicação e alocações
    let (_service, _user, key_file_name) = if cfg!(debug_assertions) {
        ("br.unb.sarue.dev", "vault_master_key_dev", "vault_dev.key")
    } else {
        ("br.unb.sarue", "vault_master_key", "vault.key")
    };

    let data_dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("Falha ao resolver diretório local de dados: {}", e))?;
    let _ = std::fs::create_dir_all(&data_dir);
    let key_file = data_dir.join(key_file_name);

    // 1. Prioridade Máxima: Arquivo local seguro de chave (vault.key / vault_dev.key)
    // No macOS, atualizações de apps ad-hoc mudam o cdhash do binário, fazendo o Keychain
    // bloquear o acesso com erro de ACL. O arquivo local (0600) é a âncora de persistência
    // imune a trocas de binário e NUNCA deve ser apagado.
    if key_file.exists() {
        if let Ok(content) = std::fs::read_to_string(&key_file) {
            let trimmed = content.trim().to_string();
            if is_valid_hex_key(&trimmed) {
                // Tenta espelhar no Chaveiro do SO em segundo plano (best-effort)
                #[cfg(not(any(target_os = "android", target_os = "ios")))]
                if let Ok(entry) = keyring::Entry::new(_service, _user) {
                    let _ = entry.set_password(&trimmed);
                }
                return Ok(trimmed);
            }
        }
    }

    // 1.5 Fallback para compilações de desenvolvimento antigas (migração de vault.key legado)
    if cfg!(debug_assertions) {
        let legacy_dev_key = data_dir.join("vault.key");
        if legacy_dev_key.exists() {
            if let Ok(content) = std::fs::read_to_string(&legacy_dev_key) {
                let trimmed = content.trim().to_string();
                if is_valid_hex_key(&trimmed) {
                    let _ = write_vault_key_file(&key_file, &trimmed);
                    return Ok(trimmed);
                }
            }
        }
    }

    // 2. Se o arquivo local ainda não existe, tenta recuperar do Chaveiro do SO
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let (recovered_key, keyring_error) = {
        let mut key = None;
        let mut err = None;

        if let Ok(entry) = keyring::Entry::new(_service, _user) {
            match entry.get_password() {
                Ok(pwd) => {
                    let trimmed = pwd.trim().to_string();
                    if is_valid_hex_key(&trimmed) {
                        key = Some(trimmed);
                    }
                }
                Err(keyring::Error::NoEntry) => {}
                Err(e) => {
                    log::warn!("[get_or_create_vault_key] Falha transitória ao acessar chaveiro do SO: {:?}", e);
                    err = Some(e);
                }
            }
        }

        // Tenta também chaveiros legados caso ainda não tenha no serviço atual
        if key.is_none() {
            let legacy_services = if cfg!(debug_assertions) {
                vec!["br.unb.sarue", "org.unb.sarue"]
            } else {
                vec!["org.unb.sarue"]
            };

            for leg_svc in legacy_services {
                if let Ok(legacy_entry) = keyring::Entry::new(leg_svc, "vault_master_key") {
                    if let Ok(password) = legacy_entry.get_password() {
                        let trimmed = password.trim().to_string();
                        if is_valid_hex_key(&trimmed) {
                            key = Some(trimmed);
                            break;
                        }
                    }
                }
            }
        }

        (key, err)
    };

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    if let Some(key) = recovered_key {
        // Salva imediatamente no arquivo local com 0600 para que futuras atualizações não dependam do Keychain
        if let Err(e) = write_vault_key_file(&key_file, &key) {
            log::warn!(
                "[get_or_create_vault_key] Falha ao gravar chave recuperada no disco: {}",
                e
            );
        }
        // Espelha no novo serviço se veio de legado
        if let Ok(entry) = keyring::Entry::new(_service, _user) {
            let _ = entry.set_password(&key);
        }
        return Ok(key);
    }

    // 2.5 Guarda contra rotação acidental: se já existe um cofre ativo no disco,
    // não gera uma chave nova silenciosamente mesmo se o chaveiro não tiver entrada ou não existir (ex.: Android).
    let vault_filename = if cfg!(debug_assertions) {
        "unb_vault_dev.hold"
    } else {
        "unb_vault.hold"
    };
    if data_dir.join(vault_filename).exists() {
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        if let Some(err) = keyring_error {
            return Err(format!(
                "Falha ao acessar o chaveiro do sistema ({:?}). Desbloqueie o chaveiro e tente novamente para não perder o acesso ao cofre.",
                err
            ));
        }
        return Err(
            "Já existe um cofre salvo, mas a chave local (vault.key) está ausente ou inválida. Restaure a chave antes de continuar para não perder acesso às credenciais."
                .into(),
        );
    }

    // 3. Se nenhuma chave válida existia (primeira execução), gera uma chave criptográfica forte (256-bit / 64 hex chars)
    let mut key_bytes = [0u8; 32];
    rand::RngCore::fill_bytes(&mut rand::thread_rng(), &mut key_bytes);
    let generated_key = key_bytes
        .iter()
        .map(|b| format!("{:02x}", b))
        .collect::<String>();

    // Grava no arquivo local com modo 0600 atômico (âncora confiável)
    write_vault_key_file(&key_file, &generated_key)?;

    // Tenta salvar também no Chaveiro do SO (best-effort)
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    if let Ok(entry) = keyring::Entry::new(_service, _user) {
        let _ = entry.set_password(&generated_key);
    }

    Ok(generated_key)
}

#[command]
#[specta::specta]
pub async fn delete_vault_file(app: AppHandle, filename: String) -> Result<(), String> {
    if !is_valid_vault_filename(&filename) {
        return Err("Nome de arquivo de cofre inválido".into());
    }
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        let data_dir = app
            .path()
            .app_local_data_dir()
            .map_err(|e| format!("Falha ao resolver diretório local de dados: {}", e))?;
        let path = data_dir.join(&filename);
        if path.exists() {
            let _ = std::fs::remove_file(&path);
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Falha interna ao remover arquivo do cofre: {}", e))?
}

#[command]
#[specta::specta]
pub async fn backup_vault_file(app: AppHandle, filename: String) -> Result<String, String> {
    if !is_valid_vault_filename(&filename) {
        return Err("Nome de arquivo de cofre inválido".into());
    }
    tokio::task::spawn_blocking(move || -> Result<String, String> {
        let data_dir = app
            .path()
            .app_local_data_dir()
            .map_err(|e| format!("Falha ao resolver diretório local de dados: {}", e))?;
        let src = data_dir.join(&filename);
        let timestamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let bak_filename = format!("{}.{}.bak", filename, timestamp);
        let dst = data_dir.join(&bak_filename);
        if src.exists() {
            std::fs::rename(&src, &dst)
                .map_err(|e| format!("Falha ao criar backup do cofre: {}", e))?;
        }
        Ok(bak_filename)
    })
    .await
    .map_err(|e| format!("Falha interna ao criar backup do cofre: {}", e))?
}

#[command]
#[specta::specta]
pub async fn restore_vault_file(
    app: AppHandle,
    filename: String,
    backup_filename: String,
) -> Result<(), String> {
    if !is_valid_vault_filename(&filename)
        || !is_valid_vault_filename(&backup_filename)
        || !backup_filename.starts_with(&format!("{}.", filename))
    {
        return Err("Nome de arquivo de cofre inválido".into());
    }
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        let data_dir = app
            .path()
            .app_local_data_dir()
            .map_err(|e| format!("Falha ao resolver diretório local de dados: {}", e))?;
        let bak_path = data_dir.join(&backup_filename);
        let target_path = data_dir.join(&filename);
        if bak_path.exists() {
            std::fs::rename(&bak_path, &target_path)
                .map_err(|e| format!("Falha ao restaurar backup do cofre: {}", e))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Falha interna ao restaurar backup do cofre: {}", e))?
}

#[command]
#[specta::specta]
pub async fn sync_platforms(
    app: AppHandle,
    platforms: Vec<PlatformType>,
    sigaa: Option<SigaaCreds>,
    aprender3: Option<Aprender3Creds>,
    teams: Option<TeamsCreds>,
) -> Result<SyncResult, String> {
    let want_aprender3 = platforms.contains(&PlatformType::Aprender3);
    let want_sigaa = platforms.contains(&PlatformType::Sigaa);
    let want_teams = platforms.contains(&PlatformType::Teams);

    let aprender3_fut = async {
        if !want_aprender3 {
            return None;
        }
        let (cpf, senha) = match &aprender3 {
            Some(c) => (c.cpf.trim(), c.password.as_str()),
            None => ("", ""),
        };
        if cpf.is_empty() || senha.is_empty() {
            return None;
        }
        let moodle = MoodleClient::new();
        Some(moodle.sync_aprender3(cpf, senha).await)
    };

    let sigaa_fut = async {
        if !want_sigaa {
            return None;
        }
        let (matricula, senha) = match &sigaa {
            Some(c) => (c.matricula.trim(), c.password.as_str()),
            None => ("", ""),
        };
        if matricula.is_empty() || senha.is_empty() {
            return None;
        }
        let client = SigaaClient::new();
        Some(client.sync_sigaa(matricula, senha).await)
    };

    let teams_fut = async {
        if !want_teams {
            return None;
        }
        #[cfg(not(desktop))]
        {
            let _ = (&app, &teams);
            None::<Result<(Vec<FeedItem>, Vec<Course>), String>>
        }
        #[cfg(desktop)]
        {
            #[cfg(target_os = "linux")]
            {
                // A sync via webview oculto (até 35s carregando o app inteiro
                // do Teams) derrubava o WebProcess no Linux: a página principal
                // recarregava sozinha e, às vezes, o app inteiro morria.
                // Desligado no Linux até existir um caminho mais leve; a autenticação
                // interativa (janela teams-auth) continua funcionando.
                let _ = (&app, &teams);
                None::<Result<(Vec<FeedItem>, Vec<Course>), String>>
            }
            #[cfg(not(target_os = "linux"))]
            {
                let is_connected = teams.as_ref().and_then(|t| t.is_connected).unwrap_or(false);
                let email = teams
                    .as_ref()
                    .and_then(|t| t.email.as_deref())
                    .unwrap_or("");
                if !is_connected {
                    return None;
                }
                Some(crate::scraper::HiddenWebviewScraper::sync_teams(&app, email, "").await)
            }
        }
    };

    // Executa as plataformas solicitadas em paralelo para reduzir o tempo total de sync
    let (aprender3_res, sigaa_res, teams_res) = tokio::join!(aprender3_fut, sigaa_fut, teams_fut);

    let mut all_items: Vec<FeedItem> = Vec::new();
    let mut all_courses: Vec<Course> = Vec::new();
    let mut errors: HashMap<PlatformType, String> = HashMap::new();

    for (platform, result) in [
        (PlatformType::Aprender3, aprender3_res),
        (PlatformType::Sigaa, sigaa_res),
        (PlatformType::Teams, teams_res),
    ] {
        if let Some(res) = result {
            match res {
                Ok((items, courses)) => {
                    all_items.extend(items);
                    all_courses.extend(courses);
                }
                Err(e) => {
                    errors.insert(platform, e);
                }
            }
        }
    }

    // Ordenação estrita por data decrescente
    all_items.sort_by(|a, b| b.created_at.cmp(&a.created_at));

    Ok(SyncResult {
        items: all_items,
        courses: all_courses,
        synced_at: chrono_like_timestamp(),
        errors: if errors.is_empty() {
            None
        } else {
            Some(errors)
        },
    })
}

#[command]
#[specta::specta]
pub fn check_vault_status() -> crate::models::VaultStatus {
    crate::models::VaultStatus {
        status: "ready".into(),
        encryption: "Argon2id (32 bytes)".into(),
        zero_telemetry: true,
    }
}

#[command]
#[specta::specta]
pub async fn get_sigaa_departments() -> Result<Vec<crate::grade_scraper::Department>, String> {
    crate::grade_scraper::SigaaGradeScraper::fetch_departments().await
}

#[command]
#[specta::specta]
pub async fn get_sigaa_semesters() -> Result<Vec<crate::grade_scraper::SemesterOption>, String> {
    crate::grade_scraper::SigaaGradeScraper::fetch_semesters().await
}

#[command]
#[specta::specta]
pub async fn get_sigaa_professors(
    app: AppHandle,
) -> Result<Vec<crate::grade_scraper::ScrapedProfessor>, String> {
    // O cache persistente em disco (24h TTL + spawn_blocking + gravação de bytes brutos)
    // agora vive centralizado em `SigaaGradeScraper::fetch_static_json` para Desktop e Android.
    let _ = &app;
    crate::grade_scraper::SigaaGradeScraper::fetch_professors().await
}

#[command]
#[specta::specta]
pub async fn scrape_sigaa_classes(
    department_id: String,
    year: String,
    period: String,
) -> Result<Vec<crate::grade_scraper::ScrapedDiscipline>, String> {
    crate::grade_scraper::SigaaGradeScraper::scrape_department_classes(
        &department_id,
        &year,
        &period,
    )
    .await
}

#[command]
#[specta::specta]
pub async fn search_sigaa_classes(
    department_id: String,
    year: String,
    period: String,
    query: String,
) -> Result<Vec<crate::grade_scraper::ScrapedDiscipline>, String> {
    crate::grade_scraper::SigaaGradeScraper::search_department_classes(
        &department_id,
        &year,
        &period,
        &query,
    )
    .await
}

#[command]
#[specta::specta]
pub async fn get_sigaa_classes_by_codes(
    codes: Vec<String>,
    year: String,
    period: String,
) -> Result<Vec<crate::grade_scraper::ScrapedDiscipline>, String> {
    crate::grade_scraper::SigaaGradeScraper::get_classes_by_codes(&codes, &year, &period).await
}

#[command]
#[specta::specta]
pub async fn get_courses_catalog() -> Result<Vec<crate::grade_scraper::CourseCatalogItem>, String> {
    crate::grade_scraper::SigaaGradeScraper::fetch_courses_catalog().await
}

#[command]
#[specta::specta]
pub async fn get_course_curriculum(
    course_id: String,
) -> Result<Vec<crate::grade_scraper::CurriculumStructure>, String> {
    crate::grade_scraper::SigaaGradeScraper::fetch_course_curriculum(&course_id).await
}

#[command]
#[specta::specta]
pub async fn get_all_curricula() -> Result<Vec<crate::grade_scraper::CurriculumStructure>, String> {
    crate::grade_scraper::SigaaGradeScraper::fetch_all_curricula().await
}

#[command]
#[specta::specta]
pub async fn list_curriculum_summaries(
) -> Result<Vec<crate::grade_scraper::CurriculumSummaryDto>, String> {
    crate::grade_scraper::SigaaGradeScraper::list_curriculum_summaries().await
}

#[command]
#[specta::specta]
pub async fn resolve_discipline_names(
    codes: Vec<String>,
) -> Result<HashMap<String, String>, String> {
    crate::grade_scraper::SigaaGradeScraper::resolve_discipline_names(&codes).await
}

#[command]
#[specta::specta]
pub async fn find_curricula_by_prefix(
    prefix: String,
) -> Result<Vec<crate::grade_scraper::CurriculumStructure>, String> {
    crate::grade_scraper::SigaaGradeScraper::find_curricula_by_prefix(&prefix).await
}

#[command]
#[specta::specta]
pub async fn find_curriculum_by_id_or_code(
    curriculum_id: Option<String>,
    curriculum_code: Option<String>,
) -> Result<Option<crate::grade_scraper::CurriculumStructure>, String> {
    crate::grade_scraper::SigaaGradeScraper::find_curriculum_by_id_or_code(
        curriculum_id.as_deref(),
        curriculum_code.as_deref(),
    )
    .await
}

#[command]
#[specta::specta]
pub async fn fetch_sigaa_academic_history(
    matricula: String,
    senha: String,
) -> Result<crate::models::AcademicHistoryPayload, String> {
    let client = crate::sigaa::SigaaClient::new();
    client
        .fetch_discente_profile_and_historico(&matricula, &senha)
        .await
}

#[command]
#[specta::specta]
pub async fn fetch_sigaa_document_pdf(
    app: tauri::AppHandle,
    document_kind: String,
    matricula: String,
    senha: String,
) -> Result<String, String> {
    use tauri::Emitter;

    let kind = document_kind.trim();
    let client = crate::sigaa::SigaaClient::new();
    let _ = app.emit(
        "student-document-progress",
        serde_json::json!({ "kind": kind, "step": "Consultando SIGAA...", "percent": 30 }),
    );

    if let Some(html_kind) = crate::sigaa_documents::HtmlDocumentKind::from_kind_str(kind) {
        let sigaa_started = std::time::Instant::now();
        let html = client
            .fetch_document_html(matricula.trim(), &senha, html_kind)
            .await?;
        let sigaa_ms = sigaa_started.elapsed().as_millis();

        let _ = app.emit(
            "student-document-progress",
            serde_json::json!({ "kind": kind, "step": "Gerando PDF...", "percent": 70 }),
        );

        let render_started = std::time::Instant::now();
        let pdf_base64 = crate::html_pdf::render_html_to_pdf(&app, html).await?;
        let render_ms = render_started.elapsed().as_millis();

        log::info!(
            "[Documents] Relatório HTML '{}' emitido: sigaa={}ms, pdf={}ms",
            kind,
            sigaa_ms,
            render_ms
        );
        return Ok(pdf_base64);
    }

    client
        .fetch_document_pdf(matricula.trim(), &senha, kind)
        .await
}

#[command]
#[specta::specta]
#[allow(clippy::too_many_arguments)]
pub async fn download_sigaa_feed_attachment(
    app: tauri::AppHandle,
    turma_id: String,
    course_name: String,
    post_title: String,
    attachment_name: String,
    url: Option<String>,
    matricula: String,
    senha: String,
) -> Result<crate::models::CourseDocumentDownloadDto, String> {
    use tauri::Emitter;

    let client = crate::sigaa::SigaaClient::new();
    let trimmed_name = attachment_name.trim().to_string();
    let trimmed_post = post_title.trim().to_string();

    client
        .download_feed_attachment(
            crate::sigaa::FeedAttachmentDownloadRequest {
                matricula: matricula.trim(),
                senha: &senha,
                turma_id: turma_id.trim(),
                course_name: course_name.trim(),
                post_title: &trimmed_post,
                attachment_name: &trimmed_name,
                url: url.as_deref(),
            },
            |step, percent| {
                let _ = app.emit(
                    "feed-attachment-progress",
                    serde_json::json!({
                        "attachmentName": trimmed_name,
                        "postTitle": trimmed_post,
                        "step": step,
                        "percent": percent,
                    }),
                );
            },
        )
        .await
}

#[command]
#[specta::specta]
pub async fn download_sigaa_course_document(
    app: tauri::AppHandle,
    turma_id: String,
    course_name: String,
    sigaa_id: Option<String>,
    title: String,
    matricula: String,
    senha: String,
) -> Result<crate::models::CourseDocumentDownloadDto, String> {
    use tauri::Emitter;

    let client = crate::sigaa::SigaaClient::new();
    let trimmed_turma = turma_id.trim().to_string();
    let trimmed_title = title.trim().to_string();
    let trimmed_sigaa_id = sigaa_id.clone();

    client
        .download_course_document(
            matricula.trim(),
            &senha,
            &trimmed_turma,
            course_name.trim(),
            sigaa_id.as_deref(),
            &trimmed_title,
            |step, percent| {
                let _ = app.emit(
                    "course-document-progress",
                    serde_json::json!({
                        "turmaId": trimmed_turma,
                        "sigaaId": trimmed_sigaa_id,
                        "title": trimmed_title,
                        "step": step,
                        "percent": percent,
                    }),
                );
            },
        )
        .await
}

#[cfg_attr(not(desktop), allow(dead_code))]
struct Base64DocumentExport<'a> {
    mime_type: &'a str,
    default_title: &'a str,
    filter_name: &'a str,
    filter_extensions: &'a [&'a str],
    decode_error_label: &'a str,
}

async fn export_base64_document_file(
    app: AppHandle,
    base64_data: String,
    filename: String,
    title: Option<String>,
    opts: Base64DocumentExport<'_>,
) -> Result<FileExportResult, String> {
    #[cfg(desktop)]
    {
        let _ = opts.mime_type;
        let Some(path) = pick_desktop_save_path(
            &app,
            &filename,
            title.as_deref().or(Some(opts.default_title)),
            opts.filter_name,
            opts.filter_extensions,
        )
        .await?
        else {
            return Ok(FileExportResult {
                outcome: FileExportOutcome::Cancelled,
                path: None,
                uri: None,
            });
        };

        let bytes =
            decode_base64_bytes(&base64_data).map_err(|_| opts.decode_error_label.to_string())?;

        tokio::fs::write(&path, bytes)
            .await
            .map_err(|e| format!("Falha ao salvar arquivo: {e}"))?;

        let _ = tauri_plugin_opener::OpenerExt::opener(&app)
            .open_path(path.to_string_lossy().as_ref(), None::<&str>);

        Ok(FileExportResult {
            outcome: FileExportOutcome::Saved,
            path: Some(path.to_string_lossy().into_owned()),
            uri: None,
        })
    }

    #[cfg(not(desktop))]
    {
        #[cfg(target_os = "android")]
        {
            if opts.mime_type == "application/pdf" {
                let clean_b64 = strip_data_url_prefix(&base64_data).to_string();
                if let Ok((path, uri)) = app
                    .share()
                    .save_pdf_file_to_downloads(clean_b64, filename.clone())
                {
                    return Ok(FileExportResult {
                        outcome: FileExportOutcome::Saved,
                        path: Some(path),
                        uri,
                    });
                }
            }
        }

        use tauri_plugin_share::ShareExt;
        app.share()
            .share_pdf_file(base64_data, filename, title)
            .map_err(|e| e.to_string())?;
        Ok(FileExportResult {
            outcome: FileExportOutcome::Shared,
            path: None,
            uri: None,
        })
    }
}

#[command]
#[specta::specta]
pub async fn save_course_document_file(
    app: AppHandle,
    base64_data: String,
    filename: String,
    mime_type: String,
    title: Option<String>,
) -> Result<FileExportResult, String> {
    let ext = std::path::Path::new(&filename)
        .extension()
        .and_then(|e| e.to_str())
        .filter(|e| !e.is_empty())
        .unwrap_or("pdf")
        .to_string();

    export_base64_document_file(
        app,
        base64_data,
        filename,
        title,
        Base64DocumentExport {
            mime_type: &mime_type,
            default_title: "Salvar arquivo da disciplina",
            filter_name: "Documento da disciplina",
            filter_extensions: &[ext.as_str()],
            decode_error_label: "Arquivo inválido",
        },
    )
    .await
}

#[command]
#[specta::specta]
pub async fn fetch_sigaa_institutional_evaluations(
    matricula: String,
    senha: String,
) -> Result<Vec<crate::models::InstitutionalEvaluation>, String> {
    crate::institutional_evaluation::list_institutional_evaluations(matricula.trim(), &senha).await
}

#[command]
#[specta::specta]
pub async fn fetch_sigaa_institutional_questionnaire(
    matricula: String,
    senha: String,
    evaluation_id: u32,
) -> Result<crate::models::InstitutionalQuestionnaire, String> {
    crate::institutional_evaluation::get_institutional_questionnaire(
        matricula.trim(),
        &senha,
        evaluation_id,
    )
    .await
}

#[command]
#[specta::specta]
pub async fn save_sigaa_institutional_evaluation_draft(
    matricula: String,
    senha: String,
    evaluation_id: u32,
    answers: std::collections::HashMap<String, Option<String>>,
) -> Result<crate::models::InstitutionalQuestionnaire, String> {
    crate::institutional_evaluation::save_institutional_evaluation_draft(
        matricula.trim(),
        &senha,
        evaluation_id,
        answers,
    )
    .await
}

#[command]
#[specta::specta]
pub async fn submit_sigaa_institutional_evaluation(
    matricula: String,
    senha: String,
    evaluation_id: u32,
    answers: std::collections::HashMap<String, Option<String>>,
) -> Result<crate::models::InstitutionalEvaluationSubmitResult, String> {
    crate::institutional_evaluation::submit_institutional_evaluation(
        matricula.trim(),
        &senha,
        evaluation_id,
        answers,
    )
    .await
}

#[command]
#[specta::specta]
pub async fn solve_schedules(
    candidate_classes: Vec<crate::grade_scraper::ScrapedClass>,
    preference_shift: Option<char>,
) -> Result<Vec<crate::schedule_solver::ScheduleOption>, String> {
    tokio::task::spawn_blocking(move || {
        crate::schedule_solver::ScheduleSolver::solve(candidate_classes, preference_shift)
    })
    .await
    .map_err(|e| format!("Falha interna ao calcular opções de grade: {}", e))
}

#[command]
#[specta::specta]
pub async fn check_schedule_conflicts(
    classes: Vec<crate::grade_scraper::ScrapedClass>,
) -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(move || {
        crate::schedule_solver::ScheduleSolver::find_conflicts(&classes)
    })
    .await
    .map_err(|e| format!("Falha interna ao verificar conflitos de horário: {}", e))
}

#[command]
#[specta::specta]
pub fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !is_allowed_external_url(trimmed) {
        return Err(
            "URL externa inválida: apenas links http:// ou https:// são permitidos.".into(),
        );
    }
    log::info!("Abrindo URL externa no navegador padrão: {}", trimmed);
    tauri_plugin_opener::OpenerExt::opener(&app)
        .open_url(trimmed, None::<&str>)
        .map_err(|e| format!("Falha ao abrir URL externa: {}", e))
}

fn chrono_like_timestamp() -> String {
    chrono::Utc::now().to_rfc3339()
}

#[command]
#[specta::specta]
pub async fn validate_sigaa_credentials(
    matricula: String,
    senha: String,
) -> Result<String, String> {
    let clean_matricula = matricula.trim();
    if clean_matricula.is_empty() || senha.is_empty() {
        return Err("Informe a matrícula e senha do SIGAA.".into());
    }
    let client = SigaaClient::new();
    let (html, _) = client.login_to_portal(clean_matricula, &senha).await?;
    let profile = SigaaClient::parse_discente_profile(&html, clean_matricula);
    let discente_name = profile.name.unwrap_or_else(|| "Discente".into());
    Ok(format!(
        "Conectado como {} ({})",
        discente_name, profile.course
    ))
}

#[command]
#[specta::specta]
pub async fn set_sigaa_selected_link(
    matricula: String,
    link_id: String,
    expected_registration: Option<String>,
) -> Result<(), String> {
    crate::sigaa::set_selected_sigaa_link(&matricula, &link_id, expected_registration).await;
    Ok(())
}

#[command]
#[specta::specta]
pub async fn clear_sigaa_selected_link(matricula: String) -> Result<(), String> {
    crate::sigaa::clear_selected_sigaa_link(&matricula).await;
    Ok(())
}

#[command]
#[specta::specta]
pub async fn validate_aprender3_credentials(cpf: String, senha: String) -> Result<String, String> {
    let clean_cpf = crate::moodle::clean_cpf(&cpf);
    if clean_cpf.is_empty() || senha.is_empty() {
        return Err("Informe o CPF e senha do Aprender 3.".into());
    }
    let client = MoodleClient::new();
    let courses = client.validate_credentials(&clean_cpf, &senha).await?;
    Ok(format!(
        "Conectado ao Aprender 3 ({} turmas encontradas)",
        courses.len()
    ))
}

const RU_MENUS_CDN_URLS: &[&str] = &[
    "https://kalebhenrique.github.io/sarue-unb/data/ru-menus.json",
    "https://raw.githubusercontent.com/kalebhenrique/sarue-unb/gh-pages/data/ru-menus.json",
];

const ACADEMIC_CALENDARS_CDN_URLS: &[&str] = &[
    "https://kalebhenrique.github.io/sarue-unb/data/calendars.json",
    "https://raw.githubusercontent.com/kalebhenrique/sarue-unb/gh-pages/data/calendars.json",
];

static SHARED_CDN_HTTP_CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();

fn shared_cdn_http_client() -> Result<reqwest::Client, String> {
    if let Some(client) = SHARED_CDN_HTTP_CLIENT.get() {
        return Ok(client.clone());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .user_agent("Sarue-UnB/0.8.1 (Tauri)")
        .build()
        .map_err(|e| format!("Falha ao inicializar cliente HTTP: {}", e))?;
    let _ = SHARED_CDN_HTTP_CLIENT.set(client.clone());
    Ok(SHARED_CDN_HTTP_CLIENT.get().cloned().unwrap_or(client))
}

async fn fetch_cdn_json(
    urls: &[&str],
    resource_label: &str,
    empty_err: &str,
    fallback_err: &str,
) -> Result<String, String> {
    let client = shared_cdn_http_client()?;

    let mut last_err = String::new();
    for url in urls {
        match client
            .get(*url)
            .timeout(std::time::Duration::from_secs(10))
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => match resp.text().await {
                Ok(text) if !text.trim().is_empty() => return Ok(text),
                Ok(_) => last_err = empty_err.to_string(),
                Err(e) => last_err = crate::http_error::describe_reqwest_error(resource_label, &e),
            },
            Ok(resp) => {
                if let Err(msg) =
                    crate::http_error::check_http_status(resource_label, resp.status())
                {
                    last_err = msg;
                }
            }
            Err(e) => {
                last_err = crate::http_error::describe_reqwest_error(resource_label, &e);
            }
        }
    }

    Err(if last_err.is_empty() {
        fallback_err.to_string()
    } else {
        last_err
    })
}

#[command]
#[specta::specta]
pub async fn fetch_ru_menus_cdn() -> Result<String, String> {
    fetch_cdn_json(
        RU_MENUS_CDN_URLS,
        "cardápio do RU",
        "O cardápio do RU está temporariamente indisponível.",
        "Não foi possível baixar o cardápio do RU pelo CDN.",
    )
    .await
}

#[command]
#[specta::specta]
pub async fn fetch_academic_calendars_cdn() -> Result<String, String> {
    #[cfg(debug_assertions)]
    {
        for rel in [
            "public/data/calendars.json",
            "../public/data/calendars.json",
        ] {
            if let Ok(content) = std::fs::read_to_string(rel) {
                let trimmed = content.trim();
                if !trimmed.is_empty() && trimmed != "[]" {
                    log::info!(
                        "[Calendar] Usando calendário local em dev ({}) em vez do CDN.",
                        rel
                    );
                    return Ok(content);
                }
            }
        }
    }

    fetch_cdn_json(
        ACADEMIC_CALENDARS_CDN_URLS,
        "calendário acadêmico",
        "O calendário acadêmico está temporariamente indisponível.",
        "Não foi possível baixar o calendário acadêmico pelo CDN.",
    )
    .await
}

#[command]
#[specta::specta]
pub async fn fetch_student_wallet(
    matricula: String,
    senha: String,
) -> Result<crate::models::StudentWalletSyncPayload, String> {
    let client = SigaaClient::new();
    client.fetch_student_wallet(matricula.trim(), &senha).await
}

#[command]
#[specta::specta]
pub async fn fetch_sigaa_enrollment_snapshot(
    matricula: String,
    senha: String,
) -> Result<crate::models::SigaaEnrollmentSnapshot, String> {
    crate::sigaa_enrollment::fetch_enrollment_snapshot(matricula.trim(), &senha).await
}

#[command]
#[specta::specta]
pub async fn fetch_sigaa_enrollment_receipt_pdf(
    app: AppHandle,
    matricula: String,
    senha: String,
    kind: crate::models::EnrollmentFlowKind,
) -> Result<String, String> {
    let html =
        crate::sigaa_enrollment::fetch_enrollment_receipt_html(matricula.trim(), &senha, kind)
            .await?;
    crate::html_pdf::render_html_to_pdf(&app, html).await
}

#[command]
#[specta::specta]
pub async fn connect_teams(
    app: AppHandle,
    email: Option<String>,
) -> Result<crate::models::TeamsConnectResult, String> {
    #[cfg(not(desktop))]
    {
        let _ = (&app, &email);
        return Err(
            "A integração com o Microsoft Teams é exclusiva da versão Desktop do Saruê UnB.".into(),
        );
    }
    #[cfg(desktop)]
    {
        use std::sync::{Arc, Mutex};
        use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

        // Fecha qualquer janela residual anterior de login
        if let Some(existing) = app.get_webview_window("teams-auth") {
            let _ = existing.destroy();
            tokio::time::sleep(tokio::time::Duration::from_millis(200)).await;
        }

        let raw_email = email.unwrap_or_default().trim().to_string();
        let mut target_url =
            tauri::Url::parse("https://teams.microsoft.com").map_err(|e| e.to_string())?;
        if !raw_email.is_empty() {
            target_url
                .query_pairs_mut()
                .append_pair("login_hint", &raw_email);
        }

        let (tx, rx) = tokio::sync::oneshot::channel::<
            Result<(String, String, Vec<FeedItem>, Vec<Course>), String>,
        >();
        let tx_cell = Arc::new(Mutex::new(Some(tx)));

        let tx_clone_nav = tx_cell.clone();
        let tx_clone_win = tx_cell.clone();
        let _app_nav = app.clone();

        let chunks_map = Arc::new(Mutex::new(
            std::collections::BTreeMap::<usize, String>::new(),
        ));
        let chunks_clone = chunks_map.clone();
        let detected_email_cell = Arc::new(Mutex::new(String::new()));
        let detected_email_clone = detected_email_cell.clone();

        // User agent moderno para prevenir tela de navegador não suportado
        let modern_ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

        // Nonce único por tentativa de conexão para limpar cache/IndexedDB obsoleto
        // apenas na origem do Teams (sem tocar o armazenamento do app Saruê) e forçar
        // emissão de tokens frescos via SSO ou novo login.
        let reset_nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);

        let reset_script = format!(
            r##"
        (function() {{
            if (window !== window.top) return;
            const RESET_FLAG = '__sarue_teams_reset_{nonce}';
            const host = (window.location.hostname || '').toLowerCase();
            if (!/teams\.(microsoft\.com|cloud\.microsoft)$/.test(host)) return;

            try {{
                if (sessionStorage.getItem(RESET_FLAG)) return;
                const hash = window.location.hash || '';
                const search = window.location.search || '';
                const ref = (document.referrer || '').toLowerCase();
                const isAuthCallback =
                    /[#&?](?:code|id_token|access_token)=/i.test(hash + search) ||
                    /login\.microsoftonline\.com|login\.live\.com|login\.windows\.net|sts\.unb\.br/.test(ref);
                if (isAuthCallback) {{
                    sessionStorage.setItem(RESET_FLAG, '1');
                    return;
                }}

                sessionStorage.clear();
                sessionStorage.setItem(RESET_FLAG, '1');
                try {{ localStorage.clear(); }} catch(e) {{}}

                const deleteAllDbs = (async function() {{
                    try {{
                        if (window.indexedDB && typeof window.indexedDB.databases === 'function') {{
                            const dbs = await window.indexedDB.databases();
                            await Promise.all(
                                (dbs || []).map(function(db) {{
                                    if (!db || !db.name) return Promise.resolve();
                                    return new Promise(function(resolve) {{
                                        try {{
                                            const req = window.indexedDB.deleteDatabase(db.name);
                                            req.onsuccess = req.onerror = req.onblocked = function() {{ resolve(); }};
                                        }} catch(e) {{
                                            resolve();
                                        }}
                                    }});
                                }})
                            );
                        }}
                    }} catch(e) {{}}
                }})();

                Promise.race([
                    deleteAllDbs,
                    new Promise(function(resolve) {{ setTimeout(resolve, 1500); }})
                ]).finally(function() {{
                    window.location.reload();
                }});
            }} catch(e) {{}}
        }})();
        "##,
            nonce = reset_nonce
        );

        // Script injetado para exibir barra de controle permanente com botão de conclusão explícita
        let banner_script = format!(
            "{}\n\n{}",
            reset_script,
            r##"
        (function() {
            if (window !== window.top) return;

            function injectControlBanner() {
                if (document.getElementById('__unb_aggregator_banner__')) return;

                const banner = document.createElement('div');
                banner.id = '__unb_aggregator_banner__';
                banner.style.cssText = 'position:fixed;top:0;left:0;right:0;height:48px;background:#ffffff;border-bottom:2px solid #000000;box-shadow:0 4px 6px rgba(0,0,0,0.1);display:flex;align-items:center;justify-content:space-between;padding:0 16px;z-index:2147483647;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#000000;user-select:none;box-sizing:border-box;';

                const leftCol = document.createElement('div');
                leftCol.style.cssText = 'display:flex;align-items:center;gap:10px;font-size:12px;font-weight:600;overflow:hidden;white-space:nowrap;';

                const badge = document.createElement('span');
                badge.style.cssText = 'background:#60a5fa;color:#000;padding:2px 8px;border:1.5px solid #000;border-radius:9999px;font-size:11px;font-weight:800;letter-spacing:0.02em;';
                badge.textContent = 'Sarue UnB';

                const info = document.createElement('span');
                info.id = '__unb_banner_info__';
                info.textContent = 'Entre com "Usar minha senha" e 2FA. Quando as turmas carregarem, clique em:';

                leftCol.appendChild(badge);
                leftCol.appendChild(info);

                const rightCol = document.createElement('div');
                rightCol.style.cssText = 'display:flex;align-items:center;gap:8px;flex-shrink:0;';

                const confirmBtn = document.createElement('button');
                confirmBtn.id = '__unb_confirm_btn__';
                confirmBtn.style.cssText = 'background:#22c55e;color:#000;border:2px solid #000;border-radius:6px;padding:6px 14px;font-size:12px;font-weight:800;cursor:pointer;box-shadow:2px 2px 0 #000;';
                confirmBtn.textContent = '✓ Concluir Login & Conectar';

                const cancelBtn = document.createElement('button');
                cancelBtn.id = '__unb_cancel_btn__';
                cancelBtn.style.cssText = 'background:#f43f5e;color:#fff;border:2px solid #000;border-radius:6px;padding:6px 12px;font-size:12px;font-weight:800;cursor:pointer;box-shadow:2px 2px 0 #000;';
                cancelBtn.textContent = '✕ Cancelar';

                window.__unb_set_status = function(msg) {
                    try {
                        if (info) info.textContent = msg;
                        if (confirmBtn) confirmBtn.textContent = '⏳ ' + msg;
                    } catch(e) {}
                };

                confirmBtn.onclick = function() {
                    confirmBtn.disabled = true;
                    cancelBtn.style.display = 'none';
                    confirmBtn.style.background = '#22c55e';
                    confirmBtn.textContent = '⏳ Sincronizando...';
                    info.textContent = 'Login confirmado! Sincronizando turmas, avisos e atividades...';

                    try {
                        if (typeof window.__unb_start_crawl === 'function') {
                            window.__unb_start_crawl();
                            return;
                        }
                        let email = '';
                        let courses = [];
                        if (typeof window.__unb_fast_connect === 'function') {
                            const quick = window.__unb_fast_connect();
                            email = quick.email || '';
                            courses = quick.courses || [];
                        }

                        const payloadStr = JSON.stringify({ courses: courses, items: [] });
                        const qs = 'action=login_confirmed&email=' + encodeURIComponent(email) + '&payload=' + encodeURIComponent(payloadStr);
                        window.location.href = window.location.origin + '/__aggregator_bridge__?' + qs;
                    } catch(err) {
                        console.error('[Sarue UnB] Erro ao confirmar login:', err);
                        window.location.href = window.location.origin + '/__aggregator_bridge__?action=login_confirmed&payload=%7B%22courses%22%3A%5B%5D%2C%22items%22%3A%5B%5D%7D';
                    }
                };

                cancelBtn.onclick = function() {
                    window.location.href = window.location.origin + '/__aggregator_bridge__?action=login_cancelled';
                };

                rightCol.appendChild(confirmBtn);
                rightCol.appendChild(cancelBtn);

                banner.appendChild(leftCol);
                banner.appendChild(rightCol);

                if (document.body) {
                    document.body.appendChild(banner);
                }
            }

            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', injectControlBanner);
            } else {
                injectControlBanner();
            }

            setInterval(injectControlBanner, 1500);
        })();
        "##
        );

        let combined_script = format!(
            "{}\n\n{}",
            banner_script,
            crate::scraper::TEAMS_CRAWLER_SCRIPT
        );

        let blank_url = tauri::Url::parse("about:blank").map_err(|e| e.to_string())?;

        let window_builder = crate::scraper::apply_teams_webview_storage(
            WebviewWindowBuilder::new(&app, "teams-auth", WebviewUrl::External(blank_url)),
            &app,
        )
        .title("Login Institucional - Microsoft Teams (UnB)")
        .inner_size(1024.0, 740.0)
        .center()
        .user_agent(modern_ua)
        .initialization_script(&combined_script)
        .visible(false)
        .on_navigation(move |url| {
            let is_bridge = url.scheme() == "unb-bridge"
                || url.path().starts_with("/__aggregator_bridge__")
                || url.host_str() == Some("__aggregator_bridge__");

            if is_bridge {
                let mut action = String::new();
                if url.scheme() == "unb-bridge" {
                    if let Some(host) = url.host_str() {
                        action = host.to_string();
                    }
                }

                let mut detected_email = String::new();
                let mut payload_str = String::new();
                let mut chunk_str = String::new();
                let mut seq: usize = 0;
                let mut total: usize = 1;

                for (k, v) in url.query_pairs() {
                    if k == "action" {
                        action = v.to_string();
                    } else if k == "email" && !v.is_empty() {
                        detected_email = v.to_string();
                    } else if k == "payload" && !v.is_empty() {
                        payload_str = v.to_string();
                    } else if k == "chunk" && !v.is_empty() {
                        chunk_str = v.to_string();
                    } else if k == "seq" {
                        seq = v.parse().unwrap_or(0);
                    } else if k == "total" {
                        total = v.parse().unwrap_or(1);
                    }
                }

                if !detected_email.is_empty() {
                    if let Ok(mut email_lock) = detected_email_clone.lock() {
                        *email_lock = detected_email.clone();
                    }
                }

                if action == "login_cancelled" {
                    log::info!("[Teams Bridge] Login cancelado pelo usuário.");
                    if let Ok(mut lock) = tx_clone_nav.lock() {
                        if let Some(sender) = lock.take() {
                            let _ = sender.send(Err("Login no Microsoft Teams cancelado pelo usuário.".into()));
                        }
                    }
                    if let Some(w) = _app_nav.get_webview_window("teams-auth") {
                        let _ = w.hide();
                        let _ = w.destroy();
                    }
                } else if action == "sync_chunk" {
                    log::info!("[Teams Bridge] Recebido chunk {} de {}", seq + 1, total);
                    if let Ok(mut chunks) = chunks_clone.lock() {
                        chunks.insert(seq, chunk_str);
                        if chunks.len() >= total && total > 0 {
                            let mut full_payload = String::new();
                            for i in 0..total {
                                if let Some(piece) = chunks.get(&i) {
                                    full_payload.push_str(piece);
                                }
                            }
                            let (items, courses) = crate::scraper::parse_teams_bridge_payload(&full_payload);
                            let final_email = detected_email_clone.lock().map(|l| l.clone()).unwrap_or_default();
                            log::info!("[Teams Bridge] Sincronização concluída via chunks: {} cursos, {} avisos", courses.len(), items.len());
                            if let Ok(mut lock) = tx_clone_nav.lock() {
                                if let Some(sender) = lock.take() {
                                    let _ = sender.send(Ok((final_email, full_payload, items, courses)));
                                }
                            }
                            if let Some(w) = _app_nav.get_webview_window("teams-auth") {
                                let _ = w.hide();
                                let _ = w.destroy();
                            }
                        }
                    }
                } else if action == "login_confirmed" || action == "login_and_sync_done" || action == "sync_done" {
                    let (items, courses) = crate::scraper::parse_teams_bridge_payload(&payload_str);
                    let final_email = if !detected_email.is_empty() {
                        detected_email
                    } else {
                        detected_email_clone.lock().map(|l| l.clone()).unwrap_or_default()
                    };
                    log::info!("[Teams Bridge] Login confirmado/concluído: email='{}', {} cursos, {} avisos", final_email, courses.len(), items.len());
                    if let Ok(mut lock) = tx_clone_nav.lock() {
                        if let Some(sender) = lock.take() {
                            let _ = sender.send(Ok((final_email, payload_str, items, courses)));
                        }
                    }
                    if let Some(w) = _app_nav.get_webview_window("teams-auth") {
                        let _ = w.hide();
                        let _ = w.destroy();
                    }
                }
                return false;
            }
            true
        });

        let window = window_builder
            .build()
            .map_err(|e| format!("Falha ao abrir janela de login do Teams: {}", e))?;

        // Limpa 100% de cookies, IndexedDB, localStorage e cache HTTP do data store
        // exclusivo do Teams ANTES de navegar, garantindo janela zerada de login.
        if let Err(err) = window.clear_all_browsing_data() {
            log::warn!(
                "[Teams Auth] Falha ao limpar dados de navegação da janela do Teams: {}",
                err
            );
        }
        tokio::time::sleep(tokio::time::Duration::from_millis(250)).await;
        let _ = window.navigate(target_url);
        let _ = window.show();
        let _ = window.set_focus();

        window.on_window_event(move |event| {
            if let tauri::WindowEvent::Destroyed = event {
                if let Ok(mut lock) = tx_clone_win.lock() {
                    if let Some(sender) = lock.take() {
                        let _ = sender.send(Err(
                            "Janela de autenticação fechada antes da confirmação.".into(),
                        ));
                    }
                }
            }
        });

        // Aguarda conclusão do login e extração em segundo plano (tempo limite de 10 minutos para 2FA)
        let auth_result =
            match tokio::time::timeout(tokio::time::Duration::from_secs(600), rx).await {
                Ok(res) => match res {
                    Ok(inner) => inner,
                    Err(_) => Err("Comunicação com a janela do Teams interrompida.".into()),
                },
                Err(_) => Err("Tempo limite esgotado para o login no Microsoft Teams.".into()),
            };

        // Fecha janela em segundo plano com segurança após a conclusão
        if let Some(win) = app.get_webview_window("teams-auth") {
            let _ = win.destroy();
        }

        match auth_result {
            Ok((detected_email, raw_payload, items, courses)) => {
                let (items, courses) =
                    crate::scraper::enrich_teams_via_reqwest(&raw_payload, items, courses, true)
                        .await?;
                let final_email = if !detected_email.trim().is_empty() {
                    detected_email.trim().to_string()
                } else if !raw_email.is_empty() {
                    raw_email
                } else {
                    "aluno@aluno.unb.br".to_string()
                };
                log::info!(
                    "Teams conectado com sucesso para: {} ({} equipes, {} avisos extraídos)",
                    final_email,
                    courses.len(),
                    items.len()
                );
                Ok(crate::models::TeamsConnectResult {
                    is_connected: Some(true),
                    email: Some(final_email),
                    items,
                    courses,
                })
            }
            Err(err) => Err(err),
        }
    }
}

#[command]
#[specta::specta]
pub async fn disconnect_teams(app: AppHandle) -> Result<(), String> {
    #[cfg(desktop)]
    {
        use tauri::Manager;
        for (label, win) in app.webview_windows() {
            if label == "teams-auth" || label.starts_with("scraper-teams-") {
                let _ = win.clear_all_browsing_data();
                let _ = win.hide();
                let _ = win.destroy();
            }
        }
        log::info!("Microsoft Teams desconectado e janelas auxiliares encerradas.");
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
    }
    Ok(())
}
// Mantenha em sincronia com PROFESSOR_EVALUATIONS_CSV_URL em
// src/core/domain/entities/professor-evaluation.ts — URL duplicada na
// fronteira Tauri (o Rust não importa as constantes do domínio TS).
const PROFESSOR_EVALUATIONS_CSV_URL: &str = "https://docs.google.com/spreadsheets/d/1RK3N-2DtuKShO_2fpd5Cag_GsHYNIARD8WHLpCLTdCk/export?format=csv&gid=1411813915";
static EVALUATIONS_CSV_CACHE: std::sync::OnceLock<tokio::sync::RwLock<Option<String>>> =
    std::sync::OnceLock::new();

fn get_evaluations_csv_lock() -> &'static tokio::sync::RwLock<Option<String>> {
    EVALUATIONS_CSV_CACHE.get_or_init(|| tokio::sync::RwLock::new(None))
}

/// Libera todos os caches estáticos em memória RAM do backend Rust (catálogos SIGAA + avaliações).
pub fn clear_all_memory_caches() {
    crate::grade_scraper::SigaaGradeScraper::clear_memory_caches();
    crate::professor_evaluations::clear_memory_cache();
    if let Ok(mut lock) = get_evaluations_csv_lock().try_write() {
        *lock = None;
    }
}

#[command]
#[specta::specta]
pub async fn fetch_professor_evaluations_bundle(
    app: AppHandle,
    force_refresh: bool,
) -> Result<String, String> {
    crate::professor_evaluations::fetch_pre_enriched_bundle(&app, force_refresh).await
}

#[command]
#[specta::specta]
pub async fn query_professor_evaluations(
    app: AppHandle,
    filters: Option<crate::professor_evaluations::ProfessorEvaluationFiltersDto>,
    force_refresh: bool,
    include_unfiltered: bool,
) -> Result<crate::professor_evaluations::ProfessorEvaluationsQueryResultDto, String> {
    crate::professor_evaluations::query_professor_evaluations(
        &app,
        filters,
        force_refresh,
        include_unfiltered,
    )
    .await
}

#[command]
#[specta::specta]
pub async fn fetch_professor_evaluations_csv(force_refresh: bool) -> Result<String, String> {
    if !force_refresh {
        let lock = get_evaluations_csv_lock().read().await;
        if let Some(cached) = &*lock {
            return Ok(cached.clone());
        }
    }

    let client = shared_cdn_http_client()?;

    let response = client
        .get(PROFESSOR_EVALUATIONS_CSV_URL)
        .send()
        .await
        .map_err(|e| crate::http_error::describe_reqwest_error("planilha de avaliações", &e))?;

    crate::http_error::check_http_status("planilha de avaliações", response.status())?;

    let text = response
        .text()
        .await
        .map_err(|e| crate::http_error::describe_reqwest_error("planilha de avaliações", &e))?;

    if text.trim().is_empty() {
        return Err("Planilha de avaliações retornou conteúdo vazio.".into());
    }

    let mut lock = get_evaluations_csv_lock().write().await;
    *lock = Some(text.clone());

    Ok(text)
}

#[command]
#[specta::specta]
pub async fn set_background_run(app: AppHandle, enabled: bool) -> Result<(), String> {
    use tauri::Manager;
    let state = app.state::<crate::BackgroundRunState>();
    state.0.store(enabled, std::sync::atomic::Ordering::Relaxed);
    let _ = tokio::task::spawn_blocking(move || {
        let _ = crate::settings::save_background_run_enabled(&app, enabled);
    })
    .await;
    log::info!("Execução em segundo plano definida para: {}", enabled);
    Ok(())
}

#[command]
#[specta::specta]
pub async fn is_background_run_enabled(app: AppHandle) -> Result<bool, String> {
    use tauri::Manager;
    let state = app.state::<crate::BackgroundRunState>();
    Ok(state.0.load(std::sync::atomic::Ordering::Relaxed))
}

#[command]
#[specta::specta]
pub async fn get_sync_only_on_wifi(app: AppHandle) -> Result<bool, String> {
    Ok(crate::settings::is_sync_only_on_wifi(&app))
}

#[command]
#[specta::specta]
pub async fn set_sync_only_on_wifi(app: AppHandle, enabled: bool) -> Result<(), String> {
    tokio::task::spawn_blocking(move || crate::settings::save_sync_only_on_wifi(&app, enabled))
        .await
        .map_err(|e| format!("Falha interna ao salvar preferência: {}", e))??;
    log::info!("Preferência sync_only_on_wifi atualizada para: {}", enabled);
    Ok(())
}

#[command]
#[specta::specta]
pub async fn get_network_status(
    app: AppHandle,
) -> Result<tauri_plugin_network_status::NetworkStatus, String> {
    tokio::task::spawn_blocking(move || {
        use tauri_plugin_network_status::NetworkStatusExt;
        app.network_status()
            .get_network_status()
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Falha ao consultar status da rede: {}", e))?
}

#[command]
#[specta::specta]
pub async fn is_auto_sync_allowed(app: AppHandle) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || crate::can_run_auto_sync(&app))
        .await
        .map_err(|e| format!("Falha ao verificar permissão de sync automático: {}", e))
}

#[command]
#[specta::specta]
pub async fn set_tray_sync_state(app: AppHandle, syncing: bool) -> Result<(), String> {
    #[cfg(desktop)]
    {
        crate::tray::update_tray_sync_state(&app, syncing)
    }
    #[cfg(not(desktop))]
    {
        let _ = (&app, syncing);
        Ok(())
    }
}

#[command]
#[specta::specta]
pub async fn show_main_window(app: AppHandle) -> Result<(), String> {
    #[cfg(desktop)]
    {
        use tauri::Manager;
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.show();
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
    }
    Ok(())
}

#[command]
#[specta::specta]
pub async fn prepare_for_update(app: AppHandle) -> Result<(), String> {
    use tauri::Manager;
    if let Some(quitting) = app.try_state::<crate::IsQuitting>() {
        quitting.0.store(true, std::sync::atomic::Ordering::Relaxed);
    }
    log::info!("Aplicativo preparado para atualização: fechamento de janela liberado.");
    Ok(())
}

#[command]
#[specta::specta]
pub async fn cancel_prepare_for_update(app: AppHandle) -> Result<(), String> {
    use tauri::Manager;
    if let Some(quitting) = app.try_state::<crate::IsQuitting>() {
        quitting
            .0
            .store(false, std::sync::atomic::Ordering::Relaxed);
    }
    log::info!("Atualização cancelada ou com erro: fechamento de janela restaurado.");
    Ok(())
}

#[command]
#[specta::specta]
pub async fn set_max_brightness(app: AppHandle, enable: bool) -> Result<(), String> {
    use tauri_plugin_brightness::BrightnessExt;
    app.brightness()
        .set_max_brightness(enable)
        .map_err(|e| e.to_string())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum FileExportOutcome {
    Saved,
    Shared,
    Cancelled,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FileExportResult {
    /// `"saved"` (desktop), `"shared"` (mobile) ou `"cancelled"` (usuário fechou o diálogo).
    pub outcome: FileExportOutcome,
    pub path: Option<String>,
    pub uri: Option<String>,
}

#[cfg(desktop)]
async fn pick_desktop_save_path(
    app: &AppHandle,
    filename: &str,
    title: Option<&str>,
    filter_name: &str,
    filter_extensions: &[&str],
) -> Result<Option<std::path::PathBuf>, String> {
    use tauri_plugin_dialog::DialogExt;

    let (tx, rx) = tokio::sync::oneshot::channel();
    let mut builder = app
        .dialog()
        .file()
        .set_file_name(filename)
        .add_filter(filter_name, filter_extensions);
    if let Some(t) = title {
        builder = builder.set_title(t);
    }

    builder.save_file(move |file_path| {
        let _ = tx.send(file_path);
    });

    let picked = rx
        .await
        .map_err(|_| "Diálogo de salvamento interrompido".to_string())?;

    match picked {
        Some(fp) => fp
            .into_path()
            .map(Some)
            .map_err(|e| format!("Caminho inválido selecionado: {e}")),
        None => Ok(None),
    }
}

#[command]
#[specta::specta]
pub async fn share_image(
    app: AppHandle,
    base64_png: String,
    filename: String,
    title: Option<String>,
) -> Result<FileExportResult, String> {
    #[cfg(desktop)]
    {
        let Some(path) = pick_desktop_save_path(
            &app,
            &filename,
            title.as_deref().or(Some("Salvar imagem")),
            "Imagem PNG",
            &["png"],
        )
        .await?
        else {
            return Ok(FileExportResult {
                outcome: FileExportOutcome::Cancelled,
                path: None,
                uri: None,
            });
        };

        let bytes =
            decode_base64_bytes(&base64_png).map_err(|_| "Imagem PNG inválida.".to_string())?;

        tokio::fs::write(&path, bytes)
            .await
            .map_err(|e| format!("Falha ao salvar arquivo: {e}"))?;

        Ok(FileExportResult {
            outcome: FileExportOutcome::Saved,
            path: Some(path.to_string_lossy().into_owned()),
            uri: None,
        })
    }

    #[cfg(not(desktop))]
    {
        use tauri_plugin_share::ShareExt;
        app.share()
            .share_image(base64_png, filename, title)
            .map_err(|e| e.to_string())?;
        Ok(FileExportResult {
            outcome: FileExportOutcome::Shared,
            path: None,
            uri: None,
        })
    }
}

#[command]
#[specta::specta]
pub async fn share_text_file(
    app: AppHandle,
    content: String,
    filename: String,
    mime_type: String,
    title: Option<String>,
) -> Result<FileExportResult, String> {
    #[cfg(desktop)]
    {
        let (filter_name, extensions): (&str, &[&str]) =
            if filename.to_lowercase().ends_with(".ics")
                || mime_type.eq_ignore_ascii_case("text/calendar")
            {
                ("Calendário iCalendar", &["ics"])
            } else if filename.to_lowercase().ends_with(".json")
                || mime_type.eq_ignore_ascii_case("application/json")
            {
                ("Backup JSON", &["json"])
            } else {
                ("Arquivo de texto", &["txt"])
            };

        let Some(path) = pick_desktop_save_path(
            &app,
            &filename,
            title.as_deref().or(Some("Salvar arquivo")),
            filter_name,
            extensions,
        )
        .await?
        else {
            return Ok(FileExportResult {
                outcome: FileExportOutcome::Cancelled,
                path: None,
                uri: None,
            });
        };

        tokio::fs::write(&path, content.as_bytes())
            .await
            .map_err(|e| format!("Falha ao salvar arquivo: {e}"))?;

        Ok(FileExportResult {
            outcome: FileExportOutcome::Saved,
            path: Some(path.to_string_lossy().into_owned()),
            uri: None,
        })
    }

    #[cfg(not(desktop))]
    {
        use tauri_plugin_share::ShareExt;
        app.share()
            .share_text_file(content, filename, mime_type, title)
            .map_err(|e| e.to_string())?;
        Ok(FileExportResult {
            outcome: FileExportOutcome::Shared,
            path: None,
            uri: None,
        })
    }
}

#[command]
#[specta::specta]
pub async fn save_pdf_file(
    app: AppHandle,
    base64_pdf: String,
    filename: String,
    title: Option<String>,
) -> Result<FileExportResult, String> {
    export_base64_document_file(
        app,
        base64_pdf,
        filename,
        title,
        Base64DocumentExport {
            mime_type: "application/pdf",
            default_title: "Salvar documento PDF",
            filter_name: "Documento PDF",
            filter_extensions: &["pdf"],
            decode_error_label: "PDF inválido.",
        },
    )
    .await
}

#[command]
#[specta::specta]
pub async fn open_saved_file(
    app: AppHandle,
    uri: String,
    mime_type: Option<String>,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        use tauri_plugin_share::ShareExt;
        return app
            .share()
            .open_content_uri(uri, mime_type)
            .map_err(|e| e.to_string());
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, uri, mime_type);
        Ok(())
    }
}
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RenderedStudentCardDto {
    pub cropped_data_url: String,
    pub full_page_data_url: String,
}

#[command]
#[specta::specta]
pub async fn render_student_card_pdf(
    app: AppHandle,
    pdf_base64: String,
) -> Result<Option<RenderedStudentCardDto>, String> {
    use tauri_plugin_share::ShareExt;
    let res = app
        .share()
        .render_student_card_pdf(pdf_base64)
        .map_err(|e| e.to_string())?;
    Ok(res.map(|r| RenderedStudentCardDto {
        cropped_data_url: r.cropped_data_url,
        full_page_data_url: r.full_page_data_url,
    }))
}

#[command]
#[specta::specta]
pub async fn is_play_store_install(app: AppHandle) -> Result<bool, String> {
    use tauri_plugin_share::ShareExt;
    app.share()
        .is_play_store_install()
        .map_err(|e| e.to_string())
}

#[command]
#[specta::specta]
pub fn is_flatpak_install() -> bool {
    cfg!(target_os = "linux")
        && (std::env::var_os("FLATPAK_ID").is_some()
            || std::path::Path::new("/.flatpak-info").exists())
}

fn strip_data_url_prefix(input: &str) -> &str {
    input
        .split_once("base64,")
        .map(|(_, rest)| rest)
        .unwrap_or(input)
        .trim()
}

fn decode_base64_bytes(input: &str) -> Result<Vec<u8>, String> {
    use base64::Engine as _;
    let trimmed = strip_data_url_prefix(input);
    if trimmed
        .bytes()
        .any(|b| matches!(b, b' ' | b'\n' | b'\r' | b'\t'))
    {
        let compact: Vec<u8> = trimmed
            .bytes()
            .filter(|b| !matches!(b, b' ' | b'\n' | b'\r' | b'\t'))
            .collect();
        base64::engine::general_purpose::STANDARD
            .decode(compact)
            .map_err(|_| "Base64 inválido no PDF.".to_string())
    } else {
        base64::engine::general_purpose::STANDARD
            .decode(trimmed)
            .map_err(|_| "Base64 inválido no PDF.".to_string())
    }
}

const MAX_PDF_BYTES: u64 = 25 * 1024 * 1024;
const MAX_PDF_BASE64_LEN: usize = 35 * 1024 * 1024;

#[command]
#[specta::specta]
pub async fn extract_pdf_text(pdf_base64: String) -> Result<String, String> {
    if pdf_base64.len() > MAX_PDF_BASE64_LEN {
        return Err("O arquivo PDF é muito grande (limite de 25 MB).".to_string());
    }
    let text = tokio::task::spawn_blocking(move || -> Result<String, String> {
        let bytes = decode_base64_bytes(&pdf_base64)?;
        if bytes.is_empty() {
            return Err("O arquivo PDF selecionado está vazio.".to_string());
        }
        if bytes.len() as u64 > MAX_PDF_BYTES {
            return Err("O arquivo PDF é muito grande (limite de 25 MB).".to_string());
        }
        pdf_extract::extract_text_from_mem(&bytes)
            .map_err(|e| format!("Não foi possível extrair texto do PDF: {e}"))
    })
    .await
    .map_err(|e| format!("Falha interna ao ler o PDF: {e}"))??;
    if text.trim().is_empty() {
        return Err("O PDF não contém texto legível.".to_string());
    }
    Ok(text)
}

#[command]
#[specta::specta]
pub async fn extract_pdf_text_from_path(path: String) -> Result<String, String> {
    let trimmed = path.trim().to_string();
    if !trimmed.to_lowercase().ends_with(".pdf") {
        return Err("Envie um arquivo no formato PDF (.pdf) emitido pelo SIGAA.".to_string());
    }
    let text = tokio::task::spawn_blocking(move || -> Result<String, String> {
        use std::io::Read;
        let file = std::fs::File::open(&trimmed)
            .map_err(|_| "Não foi possível acessar o arquivo PDF selecionado.".to_string())?;
        let meta = file
            .metadata()
            .map_err(|_| "Não foi possível acessar o arquivo PDF selecionado.".to_string())?;
        if !meta.is_file() {
            return Err("O item arrastado não é um arquivo PDF válido.".to_string());
        }
        let mut bytes = Vec::new();
        file.take(MAX_PDF_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|e| format!("Falha ao ler o arquivo PDF: {e}"))?;
        if bytes.is_empty() {
            return Err("O arquivo PDF selecionado está vazio.".to_string());
        }
        if bytes.len() as u64 > MAX_PDF_BYTES {
            return Err("O arquivo PDF é muito grande (limite de 25 MB).".to_string());
        }
        pdf_extract::extract_text_from_mem(&bytes)
            .map_err(|e| format!("Não foi possível extrair texto do PDF: {e}"))
    })
    .await
    .map_err(|e| format!("Falha interna ao ler o PDF: {e}"))??;
    if text.trim().is_empty() {
        return Err("O PDF não contém texto legível.".to_string());
    }
    Ok(text)
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ApkReleaseUpdateDto {
    pub version: String,
    pub current_version: String,
    pub date: Option<String>,
    pub body: Option<String>,
    pub apk_download_url: String,
    pub release_page_url: String,
}

pub fn parse_semver_tuple(ver: &str) -> Option<(u32, u32, u32)> {
    let clean = ver.trim().trim_start_matches('v').trim_start_matches('V');
    let core = clean.split(['-', '+']).next().unwrap_or(clean);
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u32>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u32>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u32>().ok()?;
    Some((major, minor, patch))
}

/// Lê `android.apk_url` do manifesto `latest.json` (gerado por consolidate-latest-json.mjs).
pub fn apk_url_from_manifest(manifest: &serde_json::Value) -> Option<String> {
    manifest
        .get("android")
        .and_then(|a| a.get("apk_url"))
        .and_then(|v| v.as_str())
        .filter(|u| u.starts_with("https://") && u.ends_with(".apk"))
        .map(|u| u.to_string())
}

pub fn is_newer_semver(current: &str, candidate: &str) -> bool {
    match (parse_semver_tuple(current), parse_semver_tuple(candidate)) {
        (Some(curr), Some(cand)) => cand > curr,
        _ => false,
    }
}

#[command]
#[specta::specta]
pub async fn check_apk_release_update(
    app: AppHandle,
) -> Result<Option<ApkReleaseUpdateDto>, String> {
    let current_version = app.package_info().version.to_string();
    let client = shared_cdn_http_client()?;

    let release_page_default =
        "https://github.com/kalebhenrique/sarue-unb/releases/latest".to_string();
    let latest_json_url =
        "https://github.com/kalebhenrique/sarue-unb/releases/latest/download/latest.json";

    // 0. Fonte primária: latest.json da release (sem rate limit), com bloco `android.apk_url`
    let mut cached_latest_json: Option<serde_json::Value> = None;
    let mut latest_json_err: Option<String> = None;
    match client
        .get(latest_json_url)
        .timeout(std::time::Duration::from_secs(10))
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => match resp.json::<serde_json::Value>().await {
            Ok(json) => {
                let remote_version = json
                    .get("version")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .trim_start_matches('v')
                    .to_string();
                if !remote_version.is_empty() {
                    if !is_newer_semver(&current_version, &remote_version) {
                        return Ok(None);
                    }
                    if let Some(apk_download_url) = apk_url_from_manifest(&json) {
                        return Ok(Some(ApkReleaseUpdateDto {
                            version: remote_version,
                            current_version,
                            date: json
                                .get("pub_date")
                                .and_then(|v| v.as_str())
                                .map(|s| s.to_string()),
                            body: json
                                .get("notes")
                                .and_then(|v| v.as_str())
                                .map(|s| s.to_string()),
                            apk_download_url,
                            release_page_url: release_page_default,
                        }));
                    }
                }
                cached_latest_json = Some(json);
            }
            Err(e) => {
                latest_json_err = Some(crate::http_error::describe_reqwest_error(
                    "servidor de atualizações",
                    &e,
                ));
            }
        },
        Ok(resp) => {
            latest_json_err =
                crate::http_error::check_http_status("servidor de atualizações", resp.status())
                    .err();
        }
        Err(e) => {
            latest_json_err = Some(crate::http_error::describe_reqwest_error(
                "servidor de atualizações",
                &e,
            ));
        }
    }

    // 1. Fallback: API oficial do GitHub Releases para obter o asset .apk exato
    if let Ok(resp) = client
        .get("https://api.github.com/repos/kalebhenrique/sarue-unb/releases/latest")
        .header("Accept", "application/vnd.github+json")
        .timeout(std::time::Duration::from_secs(10))
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(json) = resp.json::<serde_json::Value>().await {
                let tag_name = json
                    .get("tag_name")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let clean_version = tag_name.trim_start_matches('v').to_string();
                if !clean_version.is_empty() && is_newer_semver(&current_version, &clean_version) {
                    let body = json
                        .get("body")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    let date = json
                        .get("published_at")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    let html_url = json
                        .get("html_url")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string())
                        .unwrap_or_else(|| release_page_default.clone());

                    let mut apk_url: Option<String> = None;
                    if let Some(assets) = json.get("assets").and_then(|v| v.as_array()) {
                        for asset in assets {
                            let name = asset
                                .get("name")
                                .and_then(|v| v.as_str())
                                .unwrap_or_default();
                            let url = asset
                                .get("browser_download_url")
                                .and_then(|v| v.as_str())
                                .unwrap_or_default();
                            if name.ends_with(".apk") && !url.is_empty() {
                                apk_url = Some(url.to_string());
                                if name.contains("arm64") || name.contains("aarch64") {
                                    break;
                                }
                            }
                        }
                    }

                    let final_apk_url = apk_url.unwrap_or_else(|| {
                        format!(
                            "https://github.com/kalebhenrique/sarue-unb/releases/download/v{}/Sarue.UnB_{}_android_arm64.apk",
                            clean_version, clean_version
                        )
                    });

                    return Ok(Some(ApkReleaseUpdateDto {
                        version: clean_version,
                        current_version,
                        date,
                        body,
                        apk_download_url: final_apk_url,
                        release_page_url: html_url,
                    }));
                } else if !clean_version.is_empty() {
                    return Ok(None);
                }
            }
        }
    }

    // 2. Fallback: reutiliza o latest.json já baixado no passo 0 (evita segunda requisição idêntica)
    let json = match cached_latest_json {
        Some(j) => j,
        None => {
            return Err(latest_json_err.unwrap_or_else(|| {
                "Não foi possível consultar o servidor de atualizações.".to_string()
            }));
        }
    };

    let remote_version = json
        .get("version")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .trim_start_matches('v')
        .to_string();

    if remote_version.is_empty() || !is_newer_semver(&current_version, &remote_version) {
        return Ok(None);
    }

    let body = json
        .get("notes")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let date = json
        .get("pub_date")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let apk_download_url = format!(
        "https://github.com/kalebhenrique/sarue-unb/releases/download/v{}/Sarue.UnB_{}_android_arm64.apk",
        remote_version, remote_version
    );

    Ok(Some(ApkReleaseUpdateDto {
        version: remote_version,
        current_version,
        date,
        body,
        apk_download_url,
        release_page_url: release_page_default,
    }))
}

// ─── Vault local de sincronização (Desktop std::fs + Android SAF) ────────────

#[command]
#[specta::specta]
pub async fn pick_vault_directory(
    app: AppHandle,
) -> Result<Option<crate::vault::PickedVaultDirDto>, String> {
    #[cfg(desktop)]
    {
        crate::vault::pick_desktop_vault_directory(&app).await
    }

    #[cfg(target_os = "android")]
    {
        use tauri_plugin_vault::VaultExt;
        let picked = app.vault().pick_directory().map_err(|e| e.to_string())?;
        Ok(picked.map(|d| crate::vault::PickedVaultDirDto {
            location: d.location,
            display_name: d.display_name,
        }))
    }

    #[cfg(not(any(desktop, target_os = "android")))]
    {
        let _ = app;
        Err("Vault local não suportado nesta plataforma.".to_string())
    }
}

#[command]
#[specta::specta]
pub async fn validate_vault_directory(
    app: AppHandle,
    location: String,
) -> Result<crate::vault::VaultValidationDto, String> {
    #[cfg(desktop)]
    {
        let _ = app;
        tokio::task::spawn_blocking(move || {
            crate::vault::validate_desktop_vault_directory(std::path::Path::new(&location))
        })
        .await
        .map_err(|e| format!("Falha ao validar pasta do Vault: {e}"))
    }

    #[cfg(target_os = "android")]
    {
        use tauri_plugin_vault::VaultExt;
        let res = app
            .vault()
            .validate_directory(location)
            .map_err(|e| e.to_string())?;
        Ok(crate::vault::VaultValidationDto {
            valid: res.valid,
            reason: res.reason,
        })
    }

    #[cfg(not(any(desktop, target_os = "android")))]
    {
        let _ = (app, location);
        Ok(crate::vault::VaultValidationDto {
            valid: false,
            reason: Some("Vault local não suportado nesta plataforma.".to_string()),
        })
    }
}

#[command]
#[specta::specta]
pub async fn stat_vault_file(
    app: AppHandle,
    location: String,
    filename: String,
) -> Result<Option<crate::vault::VaultFileStatDto>, String> {
    crate::vault::validate_vault_filename(&filename)?;

    #[cfg(desktop)]
    {
        let _ = app;
        tokio::task::spawn_blocking(move || {
            crate::vault::stat_desktop_vault_file(std::path::Path::new(&location), &filename)
        })
        .await
        .map_err(|e| format!("Falha ao inspecionar arquivo do Vault: {e}"))?
        .map(Some)
    }

    #[cfg(not(desktop))]
    {
        let _ = (app, location, filename);
        Ok(None)
    }
}

#[command]
#[specta::specta]
pub async fn read_vault_files(
    app: AppHandle,
    location: String,
    filenames: Vec<String>,
) -> Result<Vec<crate::vault::VaultFileDto>, String> {
    for name in &filenames {
        crate::vault::validate_vault_filename(name)?;
    }

    #[cfg(desktop)]
    {
        let _ = app;
        tokio::task::spawn_blocking(move || {
            crate::vault::read_desktop_vault_files(std::path::Path::new(&location), &filenames)
        })
        .await
        .map_err(|e| format!("Falha ao ler arquivos do Vault: {e}"))?
    }

    #[cfg(target_os = "android")]
    {
        use tauri_plugin_vault::VaultExt;
        let files = app
            .vault()
            .read_files(location, filenames)
            .map_err(|e| e.to_string())?;
        Ok(files
            .into_iter()
            .map(|f| crate::vault::VaultFileDto {
                filename: f.filename,
                content: f.content,
            })
            .collect())
    }

    #[cfg(not(any(desktop, target_os = "android")))]
    {
        let _ = (app, location, filenames);
        Err("Vault local não suportado nesta plataforma.".to_string())
    }
}

#[command]
#[specta::specta]
pub async fn write_vault_file(
    app: AppHandle,
    location: String,
    filename: String,
    content: String,
) -> Result<(), String> {
    crate::vault::validate_vault_filename(&filename)?;

    #[cfg(desktop)]
    {
        let _ = app;
        tokio::task::spawn_blocking(move || {
            crate::vault::write_desktop_vault_file_atomic(
                std::path::Path::new(&location),
                &filename,
                &content,
            )
        })
        .await
        .map_err(|e| format!("Falha ao gravar arquivo no Vault: {e}"))?
    }

    #[cfg(target_os = "android")]
    {
        use tauri_plugin_vault::VaultExt;
        app.vault()
            .write_file(location, filename, content)
            .map_err(|e| e.to_string())
    }

    #[cfg(not(any(desktop, target_os = "android")))]
    {
        let _ = (app, location, filename, content);
        Err("Vault local não suportado nesta plataforma.".to_string())
    }
}

// ============================================================================
// Google Calendar OAuth 2.0 + API v3 (Local-First)
// ============================================================================

#[tauri::command]
#[specta::specta]
pub fn google_calendar_is_configured() -> bool {
    crate::google_calendar::is_oauth_configured()
}

#[tauri::command]
#[specta::specta]
pub async fn google_calendar_oauth_start(
    app: AppHandle,
) -> Result<crate::google_calendar::GoogleOAuthTokenResponse, String> {
    crate::google_calendar::start_oauth_flow(&app).await
}

#[tauri::command]
#[specta::specta]
pub async fn google_calendar_refresh_token(
    refresh_token: String,
) -> Result<crate::google_calendar::GoogleOAuthTokenResponse, String> {
    crate::google_calendar::refresh_access_token(&refresh_token).await
}

#[tauri::command]
#[specta::specta]
pub async fn google_calendar_revoke_token(token: String) -> Result<(), String> {
    crate::google_calendar::revoke_token(&token).await
}

#[tauri::command]
#[specta::specta]
pub async fn google_calendar_ensure_calendar(
    app: AppHandle,
    access_token: String,
    existing_calendar_id: Option<String>,
) -> Result<crate::google_calendar::GoogleCalendarInfo, String> {
    let data_dir = app.path().app_local_data_dir().ok();
    let summary = crate::google_calendar::calendar_summary_for_app_context(
        &app.config().identifier,
        data_dir.as_deref(),
        cfg!(debug_assertions),
    );
    crate::google_calendar::ensure_sarue_calendar(
        &access_token,
        existing_calendar_id.as_deref(),
        summary,
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn google_calendar_delete_calendar(
    access_token: String,
    calendar_id: String,
) -> Result<(), String> {
    crate::google_calendar::delete_sarue_calendar(&access_token, &calendar_id).await
}

#[tauri::command]
#[specta::specta]
pub async fn google_calendar_upsert_event(
    access_token: String,
    calendar_id: String,
    event: crate::google_calendar::GoogleCalendarEventInput,
    existing_google_event_id: Option<String>,
) -> Result<crate::google_calendar::GoogleCalendarUpsertResult, String> {
    crate::google_calendar::upsert_google_event(
        &access_token,
        &calendar_id,
        &event,
        existing_google_event_id.as_deref(),
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn google_calendar_delete_event(
    access_token: String,
    calendar_id: String,
    google_event_id: String,
) -> Result<(), String> {
    crate::google_calendar::delete_google_event(&access_token, &calendar_id, &google_event_id).await
}

#[tauri::command]
#[specta::specta]
pub async fn google_calendar_list_events(
    access_token: String,
    calendar_id: String,
) -> Result<Vec<crate::google_calendar::GoogleCalendarRemoteEvent>, String> {
    crate::google_calendar::list_sarue_events(&access_token, &calendar_id).await
}

#[tauri::command]
#[specta::specta]
pub async fn ensure_sqlite_legacy_columns(app: AppHandle, db_name: String) -> Result<(), String> {
    let file_name = db_name.strip_prefix("sqlite:").unwrap_or(&db_name);
    if file_name.is_empty() || file_name.contains('/') || file_name.contains('\\') {
        return Err("Nome de banco de dados inválido.".to_string());
    }

    let candidates = [app.path().app_config_dir(), app.path().app_local_data_dir()];
    let Some(db_path) = candidates
        .into_iter()
        .flatten()
        .map(|dir| dir.join(file_name))
        .find(|p| p.exists())
    else {
        return Ok(());
    };

    let url = format!("sqlite://{}", db_path.display());
    let pool = sqlx::sqlite::SqlitePoolOptions::new()
        .max_connections(1)
        .connect(&url)
        .await
        .map_err(|e| format!("Falha ao abrir banco para checagem legada: {e}"))?;

    let result = crate::ensure_legacy_sqlite_columns(&pool).await;
    pool.close().await;
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_is_valid_vault_filename() {
        assert!(is_valid_vault_filename("unb_vault.hold"));
        assert!(is_valid_vault_filename("unb_vault_dev.hold"));
        assert!(is_valid_vault_filename("unb_vault.hold.bak"));
        assert!(is_valid_vault_filename("unb_vault_dev.hold.bak"));
        assert!(is_valid_vault_filename("unb_vault.hold.corrupted.bak"));
        assert!(is_valid_vault_filename("unb_vault_dev.hold.corrupted.bak"));
        assert!(is_valid_vault_filename("unb_vault.hold.1730987654.bak"));
        assert!(is_valid_vault_filename("unb_vault_dev.hold.1730987654.bak"));
        assert!(!is_valid_vault_filename("unb_vault.hold.anything.bak"));
        assert!(!is_valid_vault_filename("unb_vault.hold..bak"));

        // Bloqueio de path traversal
        assert!(!is_valid_vault_filename(
            "unb_vault.hold.foo/../../etc/passwd.bak"
        ));
        assert!(!is_valid_vault_filename("unb_vault.hold.\\..\\test.bak"));
        assert!(!is_valid_vault_filename("unb_vault.hold/bad.bak"));
        assert!(!is_valid_vault_filename("../unb_vault.hold"));
        assert!(!is_valid_vault_filename("random.hold"));
        assert!(!is_valid_vault_filename("unb_vault.key"));
    }

    #[test]
    fn test_is_allowed_external_url() {
        assert!(is_allowed_external_url("https://sigaa.unb.br"));
        assert!(is_allowed_external_url("HTTP://example.com"));
        assert!(!is_allowed_external_url("file:///etc/passwd"));
        assert!(!is_allowed_external_url("javascript:alert(1)"));
        assert!(!is_allowed_external_url("mailto:test@unb.br"));
        assert!(!is_allowed_external_url(""));
    }

    #[test]
    fn test_apk_url_from_manifest_and_semver() {
        let m = serde_json::json!({
            "version": "0.5.2",
            "android": { "apk_url": "https://github.com/x/y/releases/download/v0.5.2/Sarue.UnB_0.5.2_android_arm64.apk" }
        });
        assert!(apk_url_from_manifest(&m).unwrap().ends_with(".apk"));
        assert!(apk_url_from_manifest(&serde_json::json!({"version": "1"})).is_none());
        assert!(apk_url_from_manifest(
            &serde_json::json!({"android": {"apk_url": "http://evil/x.exe"}})
        )
        .is_none());
        assert!(is_newer_semver("0.5.1", "0.5.2"));
        assert!(!is_newer_semver("0.5.2", "0.5.2"));
    }

    #[test]
    fn test_is_valid_hex_key() {
        let valid = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
        assert!(is_valid_hex_key(valid));

        // Tamanho incorreto
        assert!(!is_valid_hex_key("0123456789abcdef"));
        // Caractere não-hexadecimal
        let invalid = "g123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
        assert!(!is_valid_hex_key(invalid));
    }

    #[test]
    fn test_derive_vault_hex_key() {
        let key_a = derive_vault_hex_key(b"portal-secret-bytes-1");
        let key_b = derive_vault_hex_key(b"portal-secret-bytes-1");
        let key_c = derive_vault_hex_key(b"portal-secret-bytes-2");

        assert!(is_valid_hex_key(&key_a));
        assert_eq!(key_a, key_b);
        assert_ne!(key_a, key_c);
    }

    #[test]
    fn test_write_and_read_vault_key_file() {
        let temp_dir = std::env::temp_dir().join(format!("sarue_test_{}", rand::random::<u32>()));
        std::fs::create_dir_all(&temp_dir).unwrap();
        let key_path = temp_dir.join("vault.key");

        let test_key = "a1b2c3d4e5f60123456789abcdef0123456789abcdef0123456789abcdef0123";
        write_vault_key_file(&key_path, test_key).expect("Falha ao escrever chave");

        let read_back = std::fs::read_to_string(&key_path).unwrap();
        assert_eq!(read_back, test_key);

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let meta = std::fs::metadata(&key_path).unwrap();
            let mode = meta.permissions().mode() & 0o777;
            assert_eq!(mode, 0o600, "Permissões devem ser restritas 0600");
        }

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_decode_base64_roundtrip_and_invalid() {
        let sample = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n";
        let encoded = crate::sigaa::base64_encode(sample);
        let decoded = decode_base64_bytes(&encoded).expect("decode válido deve passar");
        assert_eq!(decoded, sample);

        assert!(decode_base64_bytes("%%%invalid%%%").is_err());
    }
}
