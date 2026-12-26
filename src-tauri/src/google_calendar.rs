use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::{Duration as ChronoDuration, NaiveDate, Utc};
use rand::RngCore;
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use specta::Type;
use std::collections::HashMap;

pub const GOOGLE_CALENDAR_SCOPE: &str = "https://www.googleapis.com/auth/calendar.app.created";
const GOOGLE_AUTH_ENDPOINT: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT: &str = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_ENDPOINT: &str = "https://oauth2.googleapis.com/revoke";
const GOOGLE_CALENDAR_API_BASE: &str = "https://www.googleapis.com/calendar/v3";
const DEFAULT_TIMEZONE: &str = "America/Sao_Paulo";
const SARUE_CALENDAR_SUMMARY: &str = "Saruê UnB";
const SARUE_CALENDAR_SUMMARY_PREVIEW: &str = "Saruê UnB (Preview)";
const SARUE_CALENDAR_SUMMARY_DEV: &str = "Saruê UnB (Dev)";
const SARUE_CALENDAR_DESCRIPTION: &str =
    "Agenda acadêmica sincronizada automaticamente pelo Saruê UnB.";

pub fn calendar_summary_for_app_context(
    identifier: &str,
    data_dir: Option<&std::path::Path>,
    is_debug: bool,
) -> &'static str {
    if identifier.ends_with(".preview") {
        return SARUE_CALENDAR_SUMMARY_PREVIEW;
    }
    if identifier.ends_with(".dev") {
        return SARUE_CALENDAR_SUMMARY_DEV;
    }
    // No Android preview/dev, `scripts/tauri-cli.mjs` altera o applicationId no Gradle
    // mantendo `tauri.conf.json` como `br.unb.sarue`; o caminho de dados revela o pacote real.
    if let Some(dir) = data_dir {
        for component in dir.components() {
            if let Some(part) = component.as_os_str().to_str() {
                if part == "br.unb.sarue.preview" {
                    return SARUE_CALENDAR_SUMMARY_PREVIEW;
                }
                if part == "br.unb.sarue.dev" {
                    return SARUE_CALENDAR_SUMMARY_DEV;
                }
            }
        }
    }
    if is_debug {
        SARUE_CALENDAR_SUMMARY_DEV
    } else {
        SARUE_CALENDAR_SUMMARY
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct GoogleOAuthTokenResponse {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub expires_at: String,
    pub scope: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct GoogleCalendarEventInput {
    pub local_event_id: String,
    pub summary: String,
    pub description: Option<String>,
    pub location: Option<String>,
    pub date: String,
    pub end_date: Option<String>,
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    pub all_day: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct GoogleCalendarUpsertResult {
    pub google_event_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct GoogleCalendarInfo {
    pub calendar_id: String,
    pub summary: String,
}

#[cfg(not(target_os = "android"))]
fn desktop_client_id() -> Option<String> {
    option_env!("SARUE_GOOGLE_DESKTOP_CLIENT_ID")
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(String::from)
        .or_else(|| {
            std::env::var("SARUE_GOOGLE_DESKTOP_CLIENT_ID")
                .ok()
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
        })
}

#[cfg(not(target_os = "android"))]
fn desktop_client_secret() -> Option<String> {
    option_env!("SARUE_GOOGLE_DESKTOP_CLIENT_SECRET")
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(String::from)
        .or_else(|| {
            std::env::var("SARUE_GOOGLE_DESKTOP_CLIENT_SECRET")
                .ok()
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
        })
}

#[cfg(target_os = "android")]
fn android_client_id() -> Option<String> {
    option_env!("SARUE_GOOGLE_ANDROID_CLIENT_ID")
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(String::from)
        .or_else(|| {
            std::env::var("SARUE_GOOGLE_ANDROID_CLIENT_ID")
                .ok()
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
        })
}

pub fn is_oauth_configured() -> bool {
    #[cfg(target_os = "android")]
    {
        android_client_id().is_some()
    }
    #[cfg(not(target_os = "android"))]
    {
        desktop_client_id().is_some()
    }
}

fn active_client_credentials() -> Result<(String, Option<String>), String> {
    #[cfg(target_os = "android")]
    {
        let client_id = android_client_id().ok_or_else(|| {
            "Integração com Google Agenda não configurada nesta build (SARUE_GOOGLE_ANDROID_CLIENT_ID ausente)."
                .to_string()
        })?;
        Ok((client_id, None))
    }
    #[cfg(not(target_os = "android"))]
    {
        let client_id = desktop_client_id().ok_or_else(|| {
            "Integração com Google Agenda não configurada nesta build (SARUE_GOOGLE_DESKTOP_CLIENT_ID ausente)."
                .to_string()
        })?;
        Ok((client_id, desktop_client_secret()))
    }
}

pub fn generate_random_base64url(num_bytes: usize) -> String {
    let mut bytes = vec![0u8; num_bytes];
    rand::thread_rng().fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

pub fn compute_pkce_challenge(code_verifier: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(code_verifier.as_bytes());
    let digest = hasher.finalize();
    URL_SAFE_NO_PAD.encode(digest)
}

fn url_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", b));
            }
        }
    }
    out
}

fn url_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len()
                && bytes[i + 1].is_ascii_hexdigit()
                && bytes[i + 2].is_ascii_hexdigit() =>
            {
                if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                    if let Ok(val) = u8::from_str_radix(hex, 16) {
                        out.push(val);
                        i += 3;
                        continue;
                    }
                }
                out.push(b'%');
                i += 1;
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub fn parse_oauth_callback_query(request_target: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Some((_, query)) = request_target.split_once('?') else {
        return map;
    };
    let query = query.split('#').next().unwrap_or(query);
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        if let Some((k, v)) = pair.split_once('=') {
            map.insert(url_decode(k), url_decode(v));
        }
    }
    map
}

pub fn build_authorize_url(
    client_id: &str,
    redirect_uri: &str,
    state: &str,
    code_challenge: &str,
) -> String {
    format!(
        "{}?client_id={}&redirect_uri={}&response_type=code&scope={}&access_type=offline&prompt=consent&code_challenge={}&code_challenge_method=S256&state={}",
        GOOGLE_AUTH_ENDPOINT,
        url_encode(client_id),
        url_encode(redirect_uri),
        url_encode(GOOGLE_CALENDAR_SCOPE),
        url_encode(code_challenge),
        url_encode(state),
    )
}

#[derive(Deserialize)]
struct RawTokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: Option<i64>,
    scope: Option<String>,
}

static GOOGLE_HTTP_CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();

fn build_http_client() -> Result<reqwest::Client, String> {
    if let Some(client) = GOOGLE_HTTP_CLIENT.get() {
        return Ok(client.clone());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| format!("Falha ao inicializar cliente HTTP: {e}"))?;
    let _ = GOOGLE_HTTP_CLIENT.set(client.clone());
    Ok(GOOGLE_HTTP_CLIENT.get().cloned().unwrap_or(client))
}

async fn exchange_code_for_tokens(
    client_id: &str,
    client_secret: Option<&str>,
    code: &str,
    code_verifier: &str,
    redirect_uri: &str,
) -> Result<GoogleOAuthTokenResponse, String> {
    let client = build_http_client()?;
    let mut form: Vec<(&str, &str)> = vec![
        ("client_id", client_id),
        ("code", code),
        ("code_verifier", code_verifier),
        ("grant_type", "authorization_code"),
        ("redirect_uri", redirect_uri),
    ];
    if let Some(secret) = client_secret {
        form.push(("client_secret", secret));
    }

    let resp = client
        .post(GOOGLE_TOKEN_ENDPOINT)
        .form(&form)
        .send()
        .await
        .map_err(|e| format!("Falha ao comunicar com o Google OAuth: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Erro ao trocar código OAuth (HTTP {}): {}",
            status.as_u16(),
            body
        ));
    }

    let raw: RawTokenResponse = resp
        .json()
        .await
        .map_err(|e| format!("Resposta inválida do Google OAuth: {e}"))?;

    let expires_in = raw.expires_in.unwrap_or(3600).max(60);
    let expires_at = (Utc::now() + ChronoDuration::seconds(expires_in)).to_rfc3339();

    Ok(GoogleOAuthTokenResponse {
        access_token: raw.access_token,
        refresh_token: raw.refresh_token,
        expires_at,
        scope: raw.scope,
    })
}

#[cfg(desktop)]
const CALLBACK_SUCCESS_HTML: &str = r#"<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Saruê UnB — Google Agenda conectado</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #fffdf5; color: #111; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; }
    .card { max-width: 420px; background: #fff; border: 3px solid #111; border-radius: 16px; padding: 28px; box-shadow: 6px 6px 0 #111; text-align: center; }
    h1 { font-size: 20px; margin: 0 0 10px; }
    p { font-size: 14px; color: #444; line-height: 1.5; margin: 0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Google Agenda conectado!</h1>
    <p>Você já pode fechar esta aba e voltar para o Saruê UnB.</p>
  </div>
</body>
</html>"#;

#[cfg(desktop)]
const CALLBACK_ERROR_HTML: &str = r#"<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Saruê UnB — Autorização cancelada</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #fffdf5; color: #111; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; }
    .card { max-width: 420px; background: #fff; border: 3px solid #111; border-radius: 16px; padding: 28px; box-shadow: 6px 6px 0 #111; text-align: center; }
    h1 { font-size: 20px; margin: 0 0 10px; }
    p { font-size: 14px; color: #444; line-height: 1.5; margin: 0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Conexão não concluída</h1>
    <p>A autorização foi cancelada ou expirou. Você pode fechar esta aba e tentar novamente no Saruê UnB.</p>
  </div>
</body>
</html>"#;

#[cfg(desktop)]
pub async fn start_oauth_flow(app: &tauri::AppHandle) -> Result<GoogleOAuthTokenResponse, String> {
    use tauri_plugin_opener::OpenerExt;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    let (client_id, client_secret) = active_client_credentials()?;

    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Não foi possível abrir porta local para OAuth: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Falha ao obter porta local OAuth: {e}"))?
        .port();

    let redirect_uri = format!("http://127.0.0.1:{port}/callback");
    let code_verifier = generate_random_base64url(32);
    let code_challenge = compute_pkce_challenge(&code_verifier);
    let expected_state = generate_random_base64url(24);

    let auth_url = build_authorize_url(&client_id, &redirect_uri, &expected_state, &code_challenge);

    app.opener()
        .open_url(&auth_url, None::<&str>)
        .map_err(|e| format!("Não foi possível abrir o navegador para login no Google: {e}"))?;

    let accept_result = tokio::time::timeout(
        std::time::Duration::from_secs(180),
        async {
            loop {
                let (mut stream, _) = listener
                    .accept()
                    .await
                    .map_err(|e| format!("Erro ao aguardar retorno do navegador: {e}"))?;

                let mut buf = vec![0u8; 4096];
                let n = stream
                    .read(&mut buf)
                    .await
                    .map_err(|e| format!("Erro ao ler callback OAuth: {e}"))?;
                let req_str = String::from_utf8_lossy(&buf[..n]);
                let first_line = req_str.lines().next().unwrap_or("");
                let target = first_line.split_whitespace().nth(1).unwrap_or("");

                // Ignora requisições paralelas como /favicon.ico
                if !target.starts_with("/callback") {
                    let _ = stream
                        .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                        .await;
                    continue;
                }

                let params = parse_oauth_callback_query(target);
                let is_ok = params.contains_key("code")
                    && params.get("state").map(String::as_str) == Some(expected_state.as_str());

                let html = if is_ok {
                    CALLBACK_SUCCESS_HTML
                } else {
                    CALLBACK_ERROR_HTML
                };
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    html.len(),
                    html
                );
                let _ = stream.write_all(response.as_bytes()).await;
                let _ = stream.flush().await;

                if let Some(err) = params.get("error") {
                    if err == "access_denied" {
                        return Err("Autorização cancelada pelo usuário.".to_string());
                    }
                    return Err(format!("Google retornou erro na autorização: {err}"));
                }

                if params.get("state").map(String::as_str) != Some(expected_state.as_str()) {
                    return Err("Validação de segurança OAuth (state) falhou. Tente novamente.".to_string());
                }

                let code = params
                    .get("code")
                    .cloned()
                    .ok_or_else(|| "Código de autorização não recebido do Google.".to_string())?;

                return Ok(code);
            }
        },
    )
    .await
    .map_err(|_| "Tempo esgotado aguardando autorização no navegador (3 minutos).".to_string())??;

    exchange_code_for_tokens(
        &client_id,
        client_secret.as_deref(),
        &accept_result,
        &code_verifier,
        &redirect_uri,
    )
    .await
}

pub fn extract_oauth_code_from_redirect(
    redirect_uri: &str,
    expected_state: &str,
) -> Result<String, String> {
    let params = parse_oauth_callback_query(redirect_uri);
    if let Some(err) = params.get("error") {
        if err == "access_denied" {
            return Err("Autorização cancelada pelo usuário.".to_string());
        }
        return Err(format!("Google retornou erro na autorização: {err}"));
    }

    if params.get("state").map(String::as_str) != Some(expected_state) {
        return Err("Validação de segurança OAuth (state) falhou. Tente novamente.".to_string());
    }

    params
        .get("code")
        .cloned()
        .ok_or_else(|| "Código de autorização não recebido do Google.".to_string())
}

#[cfg(target_os = "android")]
fn pending_android_oauth() -> &'static std::sync::Mutex<Option<tokio::sync::oneshot::Sender<String>>>
{
    static CELL: std::sync::OnceLock<
        std::sync::Mutex<Option<tokio::sync::oneshot::Sender<String>>>,
    > = std::sync::OnceLock::new();
    CELL.get_or_init(|| std::sync::Mutex::new(None))
}

#[cfg(target_os = "android")]
pub fn deliver_android_oauth_redirect(uri: String) {
    if let Ok(mut guard) = pending_android_oauth().lock() {
        if let Some(tx) = guard.take() {
            let _ = tx.send(uri);
        }
    }
}

#[cfg(target_os = "android")]
pub fn build_android_redirect_uri(client_id: &str) -> String {
    let trimmed = client_id.trim();
    let prefix = trimmed
        .strip_suffix(".apps.googleusercontent.com")
        .unwrap_or(trimmed);
    format!("com.googleusercontent.apps.{prefix}:/oauth2redirect")
}

#[cfg(target_os = "android")]
pub async fn start_oauth_flow(app: &tauri::AppHandle) -> Result<GoogleOAuthTokenResponse, String> {
    use tauri_plugin_opener::OpenerExt;

    let (client_id, _) = active_client_credentials()?;
    let redirect_uri = build_android_redirect_uri(&client_id);
    let code_verifier = generate_random_base64url(32);
    let code_challenge = compute_pkce_challenge(&code_verifier);
    let expected_state = generate_random_base64url(24);

    let (tx, rx) = tokio::sync::oneshot::channel::<String>();
    if let Ok(mut guard) = pending_android_oauth().lock() {
        *guard = Some(tx);
    }

    let auth_url = build_authorize_url(&client_id, &redirect_uri, &expected_state, &code_challenge);
    if let Err(e) = app.opener().open_url(&auth_url, None::<&str>) {
        if let Ok(mut guard) = pending_android_oauth().lock() {
            let _ = guard.take();
        }
        return Err(format!(
            "Não foi possível abrir o navegador para login no Google: {e}"
        ));
    }

    let received_uri = match tokio::time::timeout(std::time::Duration::from_secs(180), rx).await {
        Ok(Ok(uri)) => uri,
        Ok(Err(_)) => {
            return Err("Fluxo de autorização interrompido. Tente novamente.".to_string());
        }
        Err(_) => {
            if let Ok(mut guard) = pending_android_oauth().lock() {
                let _ = guard.take();
            }
            return Err(
                "Tempo esgotado aguardando autorização no navegador (3 minutos).".to_string(),
            );
        }
    };

    let code = extract_oauth_code_from_redirect(&received_uri, &expected_state)?;

    exchange_code_for_tokens(&client_id, None, &code, &code_verifier, &redirect_uri).await
}

#[cfg(not(any(desktop, target_os = "android")))]
pub async fn start_oauth_flow(_app: &tauri::AppHandle) -> Result<GoogleOAuthTokenResponse, String> {
    let (_client_id, _) = active_client_credentials()?;
    Err("Login interativo do Google Agenda não suportado nesta plataforma.".to_string())
}

pub async fn refresh_access_token(refresh_token: &str) -> Result<GoogleOAuthTokenResponse, String> {
    let (client_id, client_secret) = active_client_credentials()?;
    let client = build_http_client()?;

    let mut form: Vec<(&str, &str)> = vec![
        ("client_id", client_id.as_str()),
        ("refresh_token", refresh_token),
        ("grant_type", "refresh_token"),
    ];
    if let Some(ref secret) = client_secret {
        form.push(("client_secret", secret.as_str()));
    }

    let resp = client
        .post(GOOGLE_TOKEN_ENDPOINT)
        .form(&form)
        .send()
        .await
        .map_err(|e| format!("Falha ao renovar token do Google: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        if status == StatusCode::BAD_REQUEST && body.contains("invalid_grant") {
            return Err("GOOGLE_TOKEN_REVOKED: Sua sessão com o Google Agenda expirou ou foi revogada. Conecte novamente.".to_string());
        }
        return Err(format!(
            "Erro ao renovar token do Google (HTTP {}): {}",
            status.as_u16(),
            body
        ));
    }

    let raw: RawTokenResponse = resp
        .json()
        .await
        .map_err(|e| format!("Resposta inválida ao renovar token: {e}"))?;

    let expires_in = raw.expires_in.unwrap_or(3600).max(60);
    let expires_at = (Utc::now() + ChronoDuration::seconds(expires_in)).to_rfc3339();

    Ok(GoogleOAuthTokenResponse {
        access_token: raw.access_token,
        refresh_token: raw
            .refresh_token
            .or_else(|| Some(refresh_token.to_string())),
        expires_at,
        scope: raw.scope,
    })
}

pub async fn revoke_token(token: &str) -> Result<(), String> {
    if token.trim().is_empty() {
        return Ok(());
    }
    let client = build_http_client()?;
    let _ = client
        .post(GOOGLE_REVOKE_ENDPOINT)
        .form(&[("token", token)])
        .send()
        .await;
    Ok(())
}

#[derive(Deserialize)]
struct GoogleCalendarResource {
    id: String,
    summary: Option<String>,
}

pub async fn ensure_sarue_calendar(
    access_token: &str,
    existing_calendar_id: Option<&str>,
    calendar_summary: &str,
) -> Result<GoogleCalendarInfo, String> {
    let client = build_http_client()?;

    if let Some(cal_id) = existing_calendar_id.filter(|s| !s.trim().is_empty()) {
        let url = format!(
            "{}/calendars/{}",
            GOOGLE_CALENDAR_API_BASE,
            url_encode(cal_id)
        );
        let resp = client
            .get(&url)
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Falha ao verificar agenda no Google: {e}"))?;

        if resp.status().is_success() {
            let cal: GoogleCalendarResource = resp
                .json()
                .await
                .map_err(|e| format!("Resposta inválida ao verificar agenda: {e}"))?;
            return Ok(GoogleCalendarInfo {
                calendar_id: cal.id,
                summary: cal.summary.unwrap_or_else(|| calendar_summary.to_string()),
            });
        }

        if resp.status() == StatusCode::UNAUTHORIZED {
            return Err("GOOGLE_UNAUTHORIZED: Token de acesso expirado.".to_string());
        }
        // Se 404/410, cai para criação de uma nova agenda secundária do canal atual
    }

    let create_url = format!("{}/calendars", GOOGLE_CALENDAR_API_BASE);
    let payload = serde_json::json!({
        "summary": calendar_summary,
        "description": SARUE_CALENDAR_DESCRIPTION,
        "timeZone": DEFAULT_TIMEZONE,
    });

    let resp = client
        .post(&create_url)
        .bearer_auth(access_token)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Falha ao criar agenda '{calendar_summary}' no Google: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Erro ao criar agenda no Google (HTTP {}): {}",
            status.as_u16(),
            body
        ));
    }

    let cal: GoogleCalendarResource = resp
        .json()
        .await
        .map_err(|e| format!("Resposta inválida ao criar agenda: {e}"))?;

    Ok(GoogleCalendarInfo {
        calendar_id: cal.id,
        summary: cal.summary.unwrap_or_else(|| calendar_summary.to_string()),
    })
}

pub async fn delete_sarue_calendar(access_token: &str, calendar_id: &str) -> Result<(), String> {
    if calendar_id.trim().is_empty() {
        return Ok(());
    }
    let client = build_http_client()?;
    let url = format!(
        "{}/calendars/{}",
        GOOGLE_CALENDAR_API_BASE,
        url_encode(calendar_id)
    );
    let resp = client
        .delete(&url)
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|e| format!("Falha ao excluir agenda no Google: {e}"))?;

    if resp.status().is_success()
        || resp.status() == StatusCode::NOT_FOUND
        || resp.status() == StatusCode::GONE
    {
        return Ok(());
    }

    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    Err(format!(
        "Erro ao excluir agenda no Google (HTTP {}): {}",
        status.as_u16(),
        body
    ))
}

fn add_days_iso(iso_date: &str, days: i64) -> String {
    NaiveDate::parse_from_str(iso_date, "%Y-%m-%d")
        .ok()
        .and_then(|d| d.checked_add_signed(ChronoDuration::days(days)))
        .map(|d| d.format("%Y-%m-%d").to_string())
        .unwrap_or_else(|| iso_date.to_string())
}

fn parse_hhmm(raw: Option<&str>) -> Option<(u32, u32)> {
    let s = raw?.trim();
    let (h_str, m_str) = s.split_once(':')?;
    let h: u32 = h_str.parse().ok()?;
    let m: u32 = m_str.get(0..2)?.parse().ok()?;
    if h < 24 && m < 60 {
        Some((h, m))
    } else {
        None
    }
}

pub fn build_google_event_payload(event: &GoogleCalendarEventInput) -> serde_json::Value {
    let start_hm = if event.all_day {
        None
    } else {
        parse_hhmm(event.start_time.as_deref())
    };

    let (start_obj, end_obj) = if let Some((sh, sm)) = start_hm {
        let mut end_date = event
            .end_date
            .as_deref()
            .filter(|d| !d.is_empty() && *d >= event.date.as_str())
            .unwrap_or(&event.date)
            .to_string();

        let (eh, em) = if let Some((h, m)) = parse_hhmm(event.end_time.as_deref()) {
            if end_date == event.date && (h < sh || (h == sh && m <= sm)) {
                let total = sh * 60 + sm + 60;
                if total >= 24 * 60 {
                    end_date = add_days_iso(&event.date, 1);
                    ((total - 24 * 60) / 60, (total - 24 * 60) % 60)
                } else {
                    (total / 60, total % 60)
                }
            } else {
                (h, m)
            }
        } else {
            let total = sh * 60 + sm + 60;
            if total >= 24 * 60 {
                end_date = add_days_iso(&event.date, 1);
                ((total - 24 * 60) / 60, (total - 24 * 60) % 60)
            } else {
                (total / 60, total % 60)
            }
        };

        (
            serde_json::json!({
                "dateTime": format!("{}T{:02}:{:02}:00-03:00", event.date, sh, sm),
                "timeZone": DEFAULT_TIMEZONE,
            }),
            serde_json::json!({
                "dateTime": format!("{}T{:02}:{:02}:00-03:00", end_date, eh, em),
                "timeZone": DEFAULT_TIMEZONE,
            }),
        )
    } else {
        let end_inclusive = event
            .end_date
            .as_deref()
            .filter(|d| !d.is_empty() && *d >= event.date.as_str())
            .unwrap_or(&event.date);
        let end_exclusive = add_days_iso(end_inclusive, 1);
        (
            serde_json::json!({ "date": event.date }),
            serde_json::json!({ "date": end_exclusive }),
        )
    };

    let mut body = serde_json::json!({
        "summary": event.summary,
        "start": start_obj,
        "end": end_obj,
        "extendedProperties": {
            "private": {
                "sarueEventId": event.local_event_id,
            }
        }
    });

    if let Some(desc) = event
        .description
        .as_deref()
        .filter(|s| !s.trim().is_empty())
    {
        body["description"] = serde_json::Value::String(desc.to_string());
    }
    if let Some(loc) = event.location.as_deref().filter(|s| !s.trim().is_empty()) {
        body["location"] = serde_json::Value::String(loc.to_string());
    }

    body
}

#[derive(Deserialize)]
struct GoogleEventResource {
    id: String,
}

pub async fn upsert_google_event(
    access_token: &str,
    calendar_id: &str,
    event: &GoogleCalendarEventInput,
    existing_google_event_id: Option<&str>,
) -> Result<GoogleCalendarUpsertResult, String> {
    let client = build_http_client()?;
    let payload = build_google_event_payload(event);
    let encoded_cal = url_encode(calendar_id);

    if let Some(existing_id) = existing_google_event_id.filter(|s| !s.trim().is_empty()) {
        let patch_url = format!(
            "{}/calendars/{}/events/{}",
            GOOGLE_CALENDAR_API_BASE,
            encoded_cal,
            url_encode(existing_id)
        );
        let resp = client
            .patch(&patch_url)
            .bearer_auth(access_token)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Falha ao atualizar evento no Google Calendar: {e}"))?;

        if resp.status().is_success() {
            let res: GoogleEventResource = resp
                .json()
                .await
                .map_err(|e| format!("Resposta inválida ao atualizar evento: {e}"))?;
            return Ok(GoogleCalendarUpsertResult {
                google_event_id: res.id,
            });
        }

        if resp.status() == StatusCode::UNAUTHORIZED {
            return Err("GOOGLE_UNAUTHORIZED: Token expirado.".to_string());
        }
        // Se 404/410 (evento deletado manualmente pelo usuário), tenta recriar via POST abaixo
        if resp.status() != StatusCode::NOT_FOUND && resp.status() != StatusCode::GONE {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!(
                "Erro ao atualizar evento no Google Calendar (HTTP {}): {}",
                status.as_u16(),
                body
            ));
        }
    }

    let post_url = format!(
        "{}/calendars/{}/events",
        GOOGLE_CALENDAR_API_BASE, encoded_cal
    );
    let resp = client
        .post(&post_url)
        .bearer_auth(access_token)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Falha ao criar evento no Google Calendar: {e}"))?;

    if resp.status() == StatusCode::NOT_FOUND {
        return Err("CALENDAR_NOT_FOUND: Agenda 'Saruê UnB' não encontrada no Google.".to_string());
    }
    if resp.status() == StatusCode::UNAUTHORIZED {
        return Err("GOOGLE_UNAUTHORIZED: Token expirado.".to_string());
    }
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Erro ao criar evento no Google Calendar (HTTP {}): {}",
            status.as_u16(),
            body
        ));
    }

    let res: GoogleEventResource = resp
        .json()
        .await
        .map_err(|e| format!("Resposta inválida ao criar evento: {e}"))?;

    Ok(GoogleCalendarUpsertResult {
        google_event_id: res.id,
    })
}

pub async fn delete_google_event(
    access_token: &str,
    calendar_id: &str,
    google_event_id: &str,
) -> Result<(), String> {
    if google_event_id.trim().is_empty() {
        return Ok(());
    }
    let client = build_http_client()?;
    let url = format!(
        "{}/calendars/{}/events/{}",
        GOOGLE_CALENDAR_API_BASE,
        url_encode(calendar_id),
        url_encode(google_event_id)
    );
    let resp = client
        .delete(&url)
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|e| format!("Falha ao remover evento no Google Calendar: {e}"))?;

    if resp.status().is_success()
        || resp.status() == StatusCode::NOT_FOUND
        || resp.status() == StatusCode::GONE
    {
        return Ok(());
    }
    if resp.status() == StatusCode::UNAUTHORIZED {
        return Err("GOOGLE_UNAUTHORIZED: Token expirado.".to_string());
    }

    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    Err(format!(
        "Erro ao remover evento no Google Calendar (HTTP {}): {}",
        status.as_u16(),
        body
    ))
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct GoogleCalendarRemoteEvent {
    pub google_event_id: String,
    pub sarue_event_id: Option<String>,
}

pub async fn list_sarue_events(
    access_token: &str,
    calendar_id: &str,
) -> Result<Vec<GoogleCalendarRemoteEvent>, String> {
    let client = build_http_client()?;
    let encoded_cal = url_encode(calendar_id);
    let mut out: Vec<GoogleCalendarRemoteEvent> = Vec::new();
    let mut page_token: Option<String> = None;

    loop {
        let mut url = format!(
            "{}/calendars/{}/events?maxResults=250&singleEvents=true&showDeleted=false",
            GOOGLE_CALENDAR_API_BASE, encoded_cal
        );
        if let Some(token) = &page_token {
            url.push_str(&format!("&pageToken={}", url_encode(token)));
        }

        let resp = client
            .get(&url)
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Falha ao listar eventos no Google Calendar: {e}"))?;

        if resp.status() == StatusCode::UNAUTHORIZED {
            return Err("GOOGLE_UNAUTHORIZED: Token expirado.".to_string());
        }
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!(
                "Erro ao listar eventos no Google Calendar (HTTP {}): {}",
                status.as_u16(),
                body
            ));
        }

        let body: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("Resposta inválida ao listar eventos: {e}"))?;

        if let Some(items) = body["items"].as_array() {
            for item in items {
                let google_event_id = item["id"].as_str().unwrap_or_default().to_string();
                if google_event_id.is_empty() {
                    continue;
                }
                let sarue_event_id = item["extendedProperties"]["private"]["sarueEventId"]
                    .as_str()
                    .map(|s| s.to_string());
                out.push(GoogleCalendarRemoteEvent {
                    google_event_id,
                    sarue_event_id,
                });
            }
        }

        match body["nextPageToken"].as_str() {
            Some(token) => page_token = Some(token.to_string()),
            None => break,
        }
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_challenge_matches_rfc7636_vector() {
        // Vetor oficial RFC 7636 Appendix B
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        let expected = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
        assert_eq!(compute_pkce_challenge(verifier), expected);
    }

    #[test]
    fn parses_oauth_callback_query_params() {
        let params = parse_oauth_callback_query(
            "/callback?state=abc123&code=4%2F0AfJohX_test&scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fcalendar.app.created",
        );
        assert_eq!(params.get("state").map(String::as_str), Some("abc123"));
        assert_eq!(
            params.get("code").map(String::as_str),
            Some("4/0AfJohX_test")
        );
        assert_eq!(
            params.get("scope").map(String::as_str),
            Some(GOOGLE_CALENDAR_SCOPE)
        );
    }

    #[test]
    fn url_decode_handles_invalid_utf8_after_percent_without_panic() {
        let params = parse_oauth_callback_query("/callback?bad=%aé&ok=1");
        assert_eq!(params.get("bad").map(String::as_str), Some("%aé"));
        assert_eq!(params.get("ok").map(String::as_str), Some("1"));
    }

    #[test]
    fn extracts_oauth_code_and_rejects_bad_state_or_cancel() {
        let uri =
            "com.googleusercontent.apps.12345-abc:/oauth2redirect?state=st_ok&code=4%2F0CodeVal";
        assert_eq!(
            extract_oauth_code_from_redirect(uri, "st_ok").unwrap(),
            "4/0CodeVal"
        );
        assert!(extract_oauth_code_from_redirect(uri, "wrong_state").is_err());

        let denied = "com.googleusercontent.apps.12345-abc:/oauth2redirect?error=access_denied";
        let err = extract_oauth_code_from_redirect(denied, "st_ok").unwrap_err();
        assert!(err.contains("cancelada"));
    }

    #[test]
    fn builds_all_day_google_event_with_exclusive_end_date() {
        let input = GoogleCalendarEventInput {
            local_event_id: "acad_2026.2_aulas_ini".to_string(),
            summary: "Início das Aulas (2026.2)".to_string(),
            description: Some("Primeiro dia".to_string()),
            location: None,
            date: "2026-08-10".to_string(),
            end_date: Some("2026-08-12".to_string()),
            start_time: None,
            end_time: None,
            all_day: true,
        };
        let payload = build_google_event_payload(&input);
        assert_eq!(payload["start"]["date"], "2026-08-10");
        assert_eq!(payload["end"]["date"], "2026-08-13");
        assert_eq!(
            payload["extendedProperties"]["private"]["sarueEventId"],
            "acad_2026.2_aulas_ini"
        );
    }

    #[test]
    fn resolves_calendar_summary_by_channel() {
        assert_eq!(
            calendar_summary_for_app_context("br.unb.sarue", None, false),
            "Saruê UnB"
        );
        assert_eq!(
            calendar_summary_for_app_context("br.unb.sarue.preview", None, false),
            "Saruê UnB (Preview)"
        );
        assert_eq!(
            calendar_summary_for_app_context("br.unb.sarue.dev", None, false),
            "Saruê UnB (Dev)"
        );
        assert_eq!(
            calendar_summary_for_app_context("br.unb.sarue", None, true),
            "Saruê UnB (Dev)"
        );
        assert_eq!(
            calendar_summary_for_app_context(
                "br.unb.sarue",
                Some(std::path::Path::new(
                    "/data/user/0/br.unb.sarue.preview/files"
                )),
                false
            ),
            "Saruê UnB (Preview)"
        );
        assert_eq!(
            calendar_summary_for_app_context(
                "br.unb.sarue",
                Some(std::path::Path::new("/data/user/0/br.unb.sarue.dev/files")),
                false
            ),
            "Saruê UnB (Dev)"
        );
    }

    #[test]
    fn builds_timed_google_event_with_fallback_duration() {
        let input = GoogleCalendarEventInput {
            local_event_id: "evt_1".to_string(),
            summary: "[CIC0004] Prova 1".to_string(),
            description: None,
            location: Some("PJC BT 015".to_string()),
            date: "2026-09-15".to_string(),
            end_date: None,
            start_time: Some("10:00".to_string()),
            end_time: None,
            all_day: false,
        };
        let payload = build_google_event_payload(&input);
        assert_eq!(payload["start"]["dateTime"], "2026-09-15T10:00:00-03:00");
        assert_eq!(payload["end"]["dateTime"], "2026-09-15T11:00:00-03:00");
        assert_eq!(payload["location"], "PJC BT 015");
    }
}
