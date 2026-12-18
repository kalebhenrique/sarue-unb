use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tokio::sync::{Mutex, RwLock};

const CDN_URLS: [&str; 2] = [
    "https://kalebhenrique.github.io/sarue-unb/data/professor-evaluations.json",
    "https://raw.githubusercontent.com/kalebhenrique/sarue-unb/gh-pages/data/professor-evaluations.json",
];

const DISK_CACHE_FILENAME: &str = "professor-evaluations-cache.json";
const DISK_CACHE_TTL: Duration = Duration::from_secs(24 * 60 * 60);

static MEMORY_CACHE: OnceLock<RwLock<Option<String>>> = OnceLock::new();
static FETCH_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static HTTP_CLIENT: OnceLock<reqwest::Client> = OnceLock::new();

fn memory_cache() -> &'static RwLock<Option<String>> {
    MEMORY_CACHE.get_or_init(|| RwLock::new(None))
}

fn fetch_lock() -> &'static Mutex<()> {
    FETCH_LOCK.get_or_init(|| Mutex::new(()))
}

fn http_client() -> Result<reqwest::Client, String> {
    if let Some(client) = HTTP_CLIENT.get() {
        return Ok(client.clone());
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("Sarue-UnB/0.7.3 (App; Tauri)")
        .build()
        .map_err(|e| format!("Falha ao inicializar cliente HTTP: {}", e))?;
    let _ = HTTP_CLIENT.set(client.clone());
    Ok(HTTP_CLIENT.get().cloned().unwrap_or(client))
}

/// Libera o cache em RAM do bundle pré-enriquecido (chamado no onTrimMemory do Android).
pub fn clear_memory_cache() {
    if let Ok(mut lock) = memory_cache().try_write() {
        *lock = None;
    }
}

fn read_disk_cache_sync(path: PathBuf, require_fresh: bool) -> Option<String> {
    let meta = std::fs::metadata(&path).ok()?;
    if require_fresh {
        let is_fresh = meta
            .modified()
            .ok()
            .and_then(|m| m.elapsed().ok())
            .map(|age| age < DISK_CACHE_TTL)
            .unwrap_or(false);
        if !is_fresh {
            return None;
        }
    }

    let content = std::fs::read_to_string(&path).ok()?;
    if content.trim().starts_with('{') {
        Some(content)
    } else {
        None
    }
}

async fn read_disk_cache(app: &AppHandle, require_fresh: bool) -> Option<String> {
    let path = app
        .path()
        .app_local_data_dir()
        .ok()?
        .join(DISK_CACHE_FILENAME);
    tokio::task::spawn_blocking(move || read_disk_cache_sync(path, require_fresh))
        .await
        .ok()
        .flatten()
}

async fn write_disk_cache(app: &AppHandle, content: String) {
    let Ok(dir) = app.path().app_local_data_dir() else {
        return;
    };
    let _ = tokio::task::spawn_blocking(move || {
        let _ = std::fs::create_dir_all(&dir);
        let tmp = dir.join(format!("{}.tmp", DISK_CACHE_FILENAME));
        let target = dir.join(DISK_CACHE_FILENAME);
        if std::fs::write(&tmp, &content).is_ok() {
            let _ = std::fs::rename(&tmp, &target);
        } else {
            let _ = std::fs::write(&target, &content);
        }
    })
    .await;
}

/// Baixa (ou retorna do cache local) o bundle pré-enriquecido `professor-evaluations.json`
/// gerado semanalmente pelo workflow do GitHub Actions, eliminando o download/cruzamento
/// de 39 MB de `professors.json` no dispositivo.
pub async fn fetch_pre_enriched_bundle(
    app: &AppHandle,
    force_refresh: bool,
) -> Result<String, String> {
    if !force_refresh {
        {
            let lock = memory_cache().read().await;
            if let Some(cached) = &*lock {
                return Ok(cached.clone());
            }
        }
    }

    let _guard = fetch_lock().lock().await;

    if !force_refresh {
        {
            let lock = memory_cache().read().await;
            if let Some(cached) = &*lock {
                return Ok(cached.clone());
            }
        }

        if let Some(disk_cached) = read_disk_cache(app, true).await {
            let mut lock = memory_cache().write().await;
            *lock = Some(disk_cached.clone());
            return Ok(disk_cached);
        }
    }

    let client = http_client()?;

    let mut last_err = String::from("Bundle de avaliações indisponível no CDN.");
    for url in CDN_URLS {
        match client.get(url).send().await {
            Ok(resp) if resp.status().is_success() => match resp.text().await {
                Ok(text) if text.trim().starts_with('{') => {
                    write_disk_cache(app, text.clone()).await;
                    let mut lock = memory_cache().write().await;
                    *lock = Some(text.clone());
                    return Ok(text);
                }
                Ok(_) => {
                    last_err = format!("Conteúdo inválido retornado de {}", url);
                }
                Err(e) => {
                    last_err =
                        crate::http_error::describe_reqwest_error("avaliações de docentes", &e);
                }
            },
            Ok(resp) => {
                last_err = format!("HTTP {} ao baixar avaliações de docentes", resp.status());
            }
            Err(e) => {
                last_err = crate::http_error::describe_reqwest_error("avaliações de docentes", &e);
            }
        }
    }

    // Degradação offline: se houver cache em disco mesmo expirado, usa-o
    if let Some(stale) = read_disk_cache(app, false).await {
        let mut lock = memory_cache().write().await;
        *lock = Some(stale.clone());
        return Ok(stale);
    }

    Err(last_err)
}
