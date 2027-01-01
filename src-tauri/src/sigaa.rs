use crate::models::{
    AcademicHistoryPayload, Course, CourseDocument, CourseDocumentDownloadDto, FeedAttachment,
    FeedItem, FeedItemType, PlatformType, RuStatementEntry, RuStatementStatus, SigaaAcademicLink,
    StudentProfile, StudentWalletSyncPayload, TeachingPlan, TeachingPlanAssessment,
    TeachingPlanReference, TeachingPlanScheduleEntry,
};
use chrono::Datelike;
use regex::Regex;
use reqwest::header::{HeaderMap, HeaderValue, CONTENT_TYPE, REFERER, USER_AGENT};
use std::collections::HashMap;

const USER_AGENT_STR: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const CAS_LOGIN_URL: &str = "https://autenticacao.unb.br/sso-server/login?service=https%3A%2F%2Fsig.unb.br%2Fsigaa%2Flogin%2Fcas";
const DISCENTE_URL: &str = "https://sigaa.unb.br/sigaa/portais/discente/discente.jsf";
const AVA_INDEX_URL: &str = "https://sigaa.unb.br/sigaa/ava/index.jsf";
const MAPA_FREQUENCIA_URL: &str = "https://sigaa.unb.br/sigaa/ava/FrequenciaAluno/mapa.jsf";
const NOTICIAS_TURMA_URL: &str = "https://sigaa.unb.br/sigaa/ava/NoticiaTurma/listar.jsf";
const LINKS_MARKER: &str = "tabela-selecao-vinculo";
const LINK_CHOICE_PATH: &str = "/sigaa/escolhaVinculo.do";
pub const LINK_CHOICE_REQUIRED_PREFIX: &str = "LINK_CHOICE_REQUIRED:";
const SESSION_TTL_SECS: u64 = 90;
type AbsencesBySemesterMap = HashMap<(Option<String>, String), u32>;

#[derive(Debug, Clone)]
struct SelectedSigaaLink {
    link_id: String,
    expected_registration: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ParsedSigaaLink {
    public: SigaaAcademicLink,
    path: String,
}

static SELECTED_SIGAA_LINKS: std::sync::OnceLock<
    tokio::sync::Mutex<HashMap<String, SelectedSigaaLink>>,
> = std::sync::OnceLock::new();

fn selected_sigaa_links() -> &'static tokio::sync::Mutex<HashMap<String, SelectedSigaaLink>> {
    SELECTED_SIGAA_LINKS.get_or_init(|| tokio::sync::Mutex::new(HashMap::new()))
}

pub async fn set_selected_sigaa_link(
    matricula: &str,
    link_id: &str,
    expected_registration: Option<String>,
) {
    let key = matricula.trim().to_string();
    let id = link_id.trim().to_string();
    if key.is_empty() || id.is_empty() {
        return;
    }
    let expected = expected_registration
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    {
        let mut links = selected_sigaa_links().lock().await;
        links.insert(
            key.clone(),
            SelectedSigaaLink {
                link_id: id,
                expected_registration: expected,
            },
        );
    }
    let mut cache = sigaa_session_cache().lock().await;
    if cache.as_ref().is_some_and(|c| c.matricula == key) {
        *cache = None;
    }
}

pub async fn clear_selected_sigaa_link(matricula: &str) {
    let key = matricula.trim();
    if key.is_empty() {
        return;
    }
    {
        let mut links = selected_sigaa_links().lock().await;
        links.remove(key);
    }
    let mut cache = sigaa_session_cache().lock().await;
    if cache.as_ref().is_some_and(|c| c.matricula == key) {
        *cache = None;
    }
}

fn format_link_choice_required(links: &[ParsedSigaaLink]) -> String {
    let public_links: Vec<&SigaaAcademicLink> = links.iter().map(|l| &l.public).collect();
    let payload = serde_json::to_string(&public_links).unwrap_or_else(|_| "[]".to_string());
    format!("{LINK_CHOICE_REQUIRED_PREFIX}{payload}")
}

fn is_allowed_link_choice_url(base_url: &str, href: &str) -> Result<reqwest::Url, String> {
    let base = reqwest::Url::parse(base_url)
        .map_err(|_| "URL de retorno inválida na seleção de vínculo.".to_string())?;
    let target = base
        .join(href)
        .map_err(|_| "Destino do vínculo inválido.".to_string())?;
    let host_ok = target.host_str().is_some_and(|h| {
        h.eq_ignore_ascii_case("sigaa.unb.br") || h.eq_ignore_ascii_case("sig.unb.br")
    });
    if !host_ok || !target.path().starts_with(LINK_CHOICE_PATH) {
        return Err("Destino do vínculo não permitido.".to_string());
    }
    Ok(target)
}

fn parse_vinculos_html(html: &str) -> Result<Vec<ParsedSigaaLink>, String> {
    let doc = scraper::Html::parse_document(html);
    let table_sel = scraper::Selector::parse(&format!("table.{LINKS_MARKER} tr")).unwrap();
    let anchor_sel = scraper::Selector::parse("a[href]").unwrap();
    let cell_sel = scraper::Selector::parse("td").unwrap();
    let mut links = Vec::new();

    for row in doc.select(&table_sel) {
        let Some(anchor) = row.select(&anchor_sel).find(|a| {
            a.value()
                .attr("href")
                .is_some_and(|h| h.contains(LINK_CHOICE_PATH) && h.contains("vinculo="))
        }) else {
            continue;
        };
        let href = anchor.value().attr("href").unwrap_or("").to_string();
        let number = href
            .split_once("vinculo=")
            .map(|(_, rest)| rest.split('&').next().unwrap_or(""))
            .unwrap_or("")
            .trim()
            .to_string();

        let texts: Vec<String> = row
            .select(&cell_sel)
            .map(|cell| {
                cell.text()
                    .collect::<String>()
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ")
            })
            .filter(|t| !t.is_empty())
            .collect();

        let registration = texts
            .iter()
            .find(|t| !t.is_empty() && t.chars().all(|c| c.is_ascii_digit()))
            .cloned();
        let rest: Vec<&str> = texts
            .iter()
            .filter(|t| registration.as_deref() != Some(t.as_str()))
            .map(String::as_str)
            .collect();
        let kind = rest.first().copied().unwrap_or("Vínculo").to_string();
        let description = if rest.len() > 1 {
            let joined = rest[1..].join(" · ");
            joined
                .strip_prefix("Curso: ")
                .unwrap_or(&joined)
                .to_string()
        } else {
            String::new()
        };
        let active = !row
            .value()
            .classes()
            .any(|cls| cls.eq_ignore_ascii_case("inativo"));
        let supported = kind.to_lowercase().contains("discente");
        let id = registration.clone().unwrap_or(number);

        links.push(ParsedSigaaLink {
            public: SigaaAcademicLink {
                id,
                kind,
                registration,
                description,
                active,
                supported,
            },
            path: href,
        });
    }

    if links.is_empty() {
        return Err("Tela de vínculos sem nenhum vínculo reconhecido.".to_string());
    }
    Ok(links)
}

fn choose_sigaa_link<'a>(
    links: &'a [ParsedSigaaLink],
    selected: Option<&SelectedSigaaLink>,
) -> Result<&'a ParsedSigaaLink, String> {
    let wanted_id = selected.map(|s| s.link_id.as_str());
    let expected_reg = selected.and_then(|s| s.expected_registration.as_deref());

    let mut candidates: Vec<&ParsedSigaaLink> =
        links.iter().filter(|l| l.public.supported).collect();

    if let Some(wanted) = wanted_id {
        candidates.retain(|l| l.public.id == wanted);
    } else {
        candidates.retain(|l| l.public.active);
        if let Some(exp) = expected_reg {
            if candidates.len() > 1 {
                candidates.retain(|l| l.public.registration.as_deref() == Some(exp));
            }
        }
    }

    if candidates.len() != 1 {
        return Err(format_link_choice_required(links));
    }

    let chosen = candidates[0];
    if let (Some(exp), Some(reg)) = (expected_reg, chosen.public.registration.as_deref()) {
        if reg != exp {
            return Err(
                "O vínculo selecionado mudou no SIGAA. Saia e entre novamente.".to_string(),
            );
        }
    }
    Ok(chosen)
}

#[derive(Clone)]
struct CachedSigaaPortal {
    matricula: String,
    senha_hash: u64,
    client: reqwest::Client,
    portal_html: String,
    created_at: std::time::Instant,
}

static SIGAA_SESSION_CACHE: std::sync::OnceLock<tokio::sync::Mutex<Option<CachedSigaaPortal>>> =
    std::sync::OnceLock::new();

fn sigaa_session_cache() -> &'static tokio::sync::Mutex<Option<CachedSigaaPortal>> {
    SIGAA_SESSION_CACHE.get_or_init(|| tokio::sync::Mutex::new(None))
}

#[derive(Debug, Clone)]
pub struct FeedAttachmentDownloadRequest<'a> {
    pub matricula: &'a str,
    pub senha: &'a str,
    pub turma_id: &'a str,
    pub course_name: &'a str,
    pub post_title: &'a str,
    pub attachment_name: &'a str,
    pub url: Option<&'a str>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AvaNewsItem {
    pub title: String,
    pub body: String,
    pub date_iso: Option<String>,
    pub attachments: Vec<FeedAttachment>,
}

#[derive(Debug, Clone)]
pub struct ListedAvaNews {
    pub news_id: String,
    pub title: String,
    pub date_iso: Option<String>,
    pub action_url: String,
    pub form_data: HashMap<String, String>,
}

fn clean_sigaa_html_to_text(raw_html: &str) -> String {
    if raw_html.trim().is_empty() {
        return String::new();
    }
    static SCRIPTS_RE: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    static BREAKS_RE: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    static TAGS_RE: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();

    let scripts_re = SCRIPTS_RE
        .get_or_init(|| Regex::new(r"(?is)<(?:script|style)[^>]*>.*?</(?:script|style)>").unwrap());
    let breaks_re = BREAKS_RE.get_or_init(|| {
        Regex::new(r"(?i)<(br\s*/?|/p|/div|/li|/h[1-6]|/tr|/blockquote)>").unwrap()
    });
    let tags_re = TAGS_RE.get_or_init(|| Regex::new(r"<[^>]+>").unwrap());

    let no_scripts = scripts_re.replace_all(raw_html, "");
    let with_breaks = breaks_re.replace_all(&no_scripts, "\n");
    let no_tags = tags_re.replace_all(&with_breaks, "");
    let decoded = decode_html_entities(&no_tags)
        .replace('\u{00A0}', " ")
        .replace('\u{200B}', "");

    let mut clean_lines = Vec::new();
    for line in decoded.lines() {
        let trimmed = line.trim();
        if !trimmed.is_empty() {
            clean_lines.push(trimmed);
        }
    }
    clean_lines.join("\n")
}

pub fn fallback_current_semester() -> String {
    let now = chrono::Utc::now();
    let period = if now.month() <= 6 { 1 } else { 2 };
    format!("{}.{}", now.year(), period)
}

fn parse_br_datetime_to_iso(raw: &str) -> Option<String> {
    static BR_DATETIME_RE: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    let re = BR_DATETIME_RE
        .get_or_init(|| Regex::new(r"(\d{2})/(\d{2})/(\d{4})(?:\s+(\d{2}):(\d{2}))?").unwrap());
    let cap = re.captures(raw)?;
    let day: u32 = cap.get(1)?.as_str().parse().ok()?;
    let month: u32 = cap.get(2)?.as_str().parse().ok()?;
    let year: i32 = cap.get(3)?.as_str().parse().ok()?;
    let hour: u32 = cap
        .get(4)
        .and_then(|m| m.as_str().parse().ok())
        .unwrap_or(9);
    let min: u32 = cap
        .get(5)
        .and_then(|m| m.as_str().parse().ok())
        .unwrap_or(0);
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || min > 59 {
        return None;
    }
    Some(format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:00-03:00",
        year, month, day, hour, min
    ))
}

pub struct SigaaClient {
    client: reqwest::Client,
}

impl Default for SigaaClient {
    fn default() -> Self {
        Self::new()
    }
}

impl SigaaClient {
    pub fn new() -> Self {
        let mut default_headers = HeaderMap::new();
        default_headers.insert(USER_AGENT, HeaderValue::from_static(USER_AGENT_STR));

        let client = reqwest::Client::builder()
            .cookie_store(true)
            .default_headers(default_headers)
            .connect_timeout(std::time::Duration::from_secs(12))
            .timeout(std::time::Duration::from_secs(25))
            .redirect(reqwest::redirect::Policy::limited(10))
            .build()
            .expect("Falha ao criar cliente HTTP reqwest para SIGAA");

        Self { client }
    }

    async fn update_or_clear_session_cache(
        client: &reqwest::Client,
        candidate_portal_html: Option<String>,
    ) {
        let refreshed = match candidate_portal_html {
            Some(html)
                if html.contains("menu:form_menu_discente")
                    && html.contains("javax.faces.ViewState") =>
            {
                Some(html)
            }
            _ => Self::reload_portal_discente(client).await.ok(),
        };

        let mut lock = sigaa_session_cache().lock().await;
        if let (Some(cached), Some(valid_html)) = (lock.as_mut(), refreshed) {
            cached.portal_html = valid_html;
            cached.created_at = std::time::Instant::now();
        } else {
            *lock = None;
        }
    }

    pub(crate) async fn get_authenticated_portal(
        &self,
        matricula: &str,
        senha: &str,
    ) -> Result<(reqwest::Client, String, Option<FeedItem>), String> {
        let clean_matricula = matricula.trim();
        let clean_senha = senha.trim();
        let pwd_hash = fnv1a_hash(clean_senha);

        {
            let lock = sigaa_session_cache().lock().await;
            if let Some(cached) = lock.as_ref() {
                if cached.matricula == clean_matricula
                    && cached.senha_hash == pwd_hash
                    && cached.created_at.elapsed().as_secs() < SESSION_TTL_SECS
                {
                    log::info!(
                        "[SigaaClient] Reutilizando sessão CAS recente em cache para matrícula {}.",
                        clean_matricula
                    );
                    return Ok((cached.client.clone(), cached.portal_html.clone(), None));
                }
            }
        }

        let mut active_client = self.client.clone();
        let (page_html, aviso_item) = match self
            .login_to_portal_with_client(&active_client, matricula, senha)
            .await
        {
            Ok(res) => res,
            Err(first_err) => {
                let is_auth_rejection = first_err.contains("Credenciais inválidas")
                    || first_err.contains("Matrícula ou senha")
                    || first_err.contains(LINK_CHOICE_REQUIRED_PREFIX)
                    || first_err.contains("vínculo selecionado mudou");
                if is_auth_rejection {
                    return Err(first_err);
                }
                log::warn!(
                    "[SigaaClient] Falha transitória no login SIGAA ({}). Tentando novamente em 1.5s...",
                    first_err
                );
                tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
                active_client = Self::new().client;
                self.login_to_portal_with_client(&active_client, matricula, senha)
                    .await?
            }
        };

        {
            let mut lock = sigaa_session_cache().lock().await;
            *lock = Some(CachedSigaaPortal {
                matricula: clean_matricula.to_string(),
                senha_hash: pwd_hash,
                client: active_client.clone(),
                portal_html: page_html.clone(),
                created_at: std::time::Instant::now(),
            });
        }

        Ok((active_client, page_html, aviso_item))
    }

    /// Realiza a autenticação CAS SSO, contorna eventuais telas de aviso e garante que o portal discente esteja carregado
    pub async fn login_to_portal(
        &self,
        matricula: &str,
        senha: &str,
    ) -> Result<(String, Option<FeedItem>), String> {
        let (_client, page_html, aviso_item) =
            self.get_authenticated_portal(matricula, senha).await?;
        Ok((page_html, aviso_item))
    }

    async fn login_to_portal_with_client(
        &self,
        active_client: &reqwest::Client,
        matricula: &str,
        senha: &str,
    ) -> Result<(String, Option<FeedItem>), String> {
        let clean_matricula = matricula.trim();
        let clean_senha = senha.trim();

        if clean_matricula.is_empty() || clean_senha.is_empty() {
            return Err("Matrícula ou senha do SIGAA não fornecidas.".into());
        }

        // 1. Obter página inicial do CAS SSO
        log::info!("[SigaaClient] Obtendo formulário de login CAS SSO...");
        let res_cas = active_client
            .get(CAS_LOGIN_URL)
            .send()
            .await
            .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;

        crate::http_error::check_http_status("SIGAA", res_cas.status())?;

        let cas_url = res_cas.url().to_string();
        let cas_html = res_cas
            .text()
            .await
            .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;

        if cas_html.contains("form_acessarTurmaVirtual")
            || cas_html.contains("Turmas do Semestre")
            || cas_html.contains("verPortalDiscente.do")
            || cas_url.contains("discente.jsf")
        {
            log::info!("[SigaaClient] Sessão já autenticada no SIGAA.");
            return Ok((cas_html, None));
        }

        // 2. Extrair campos de segurança do formulário CAS
        let (action_url, lt, execution, event_id) = Self::extract_cas_form_params(&cas_html)?;

        // 3. Submeter credenciais ao CAS SSO
        let clean_action_log = action_url.split('?').next().unwrap_or(&action_url);
        log::info!(
            "[SigaaClient] Submetendo credenciais para {}",
            clean_action_log
        );
        let mut form_data = HashMap::new();
        form_data.insert("username", clean_matricula);
        form_data.insert("password", clean_senha);
        form_data.insert("lt", &lt);
        form_data.insert("execution", &execution);
        form_data.insert("_eventId", &event_id);
        form_data.insert("submit", "Submit");

        let res_login = active_client
            .post(&action_url)
            .header(REFERER, CAS_LOGIN_URL)
            .header(CONTENT_TYPE, "application/x-www-form-urlencoded")
            .form(&form_data)
            .send()
            .await
            .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;

        crate::http_error::check_http_status("SIGAA", res_login.status())?;

        let mut landing_url = res_login.url().to_string();
        let mut page_html = res_login
            .text()
            .await
            .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;

        if page_html.contains("Credenciais inválidas")
            || page_html.contains("name=\"lt\"")
            || landing_url.contains("autenticacao.unb.br/sso-server/login")
        {
            return Err("Credenciais inválidas ou falha de login no SIGAA. Verifique matrícula e senha (lembre-se de respeitar maiúsculas/minúsculas).".into());
        }

        let mut aviso_item = None;
        let selected_link = {
            let links = selected_sigaa_links().lock().await;
            links.get(clean_matricula).cloned()
        };
        let mut chosen_link: Option<SigaaAcademicLink> = None;

        // 4. Se o usuário tem múltiplos vínculos, resolve a escolha antes de seguir para o portal
        if landing_url.contains("vinculos.jsf") || page_html.contains(LINKS_MARKER) {
            log::info!("[SigaaClient] Detectada tela de seleção de vínculo (vinculos.jsf).");
            let links = parse_vinculos_html(&page_html)?;
            let chosen = choose_sigaa_link(&links, selected_link.as_ref())?;
            let target_url = is_allowed_link_choice_url(&landing_url, &chosen.path)?;
            let res_link = active_client
                .get(target_url)
                .header(REFERER, &landing_url)
                .send()
                .await
                .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;
            crate::http_error::check_http_status("SIGAA", res_link.status())?;
            landing_url = res_link.url().to_string();
            page_html = res_link
                .text()
                .await
                .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;
            if page_html.contains(LINKS_MARKER) || landing_url.contains("vinculos.jsf") {
                return Err("Falha ao selecionar vínculo no SIGAA.".into());
            }
            chosen_link = Some(chosen.public.clone());
        }

        // 5. Verificar se caímos na tela de aviso institucional (telaAvisoLogon.jsf)
        if landing_url.contains("telaAvisoLogon.jsf")
            || page_html.contains("telaAvisoLogon.jsf")
            || page_html.contains("Continuar >>")
        {
            log::info!("[SigaaClient] Detectada tela intermediária de avisos institucionais (telaAvisoLogon.jsf).");
            aviso_item = Self::extract_aviso_logon(&page_html);

            if let Ok((action, params)) = Self::extract_aviso_form_submit(&page_html, &landing_url)
            {
                log::info!(
                    "[SigaaClient] Submetendo confirmação do aviso para {}",
                    action
                );
                let res_aviso = active_client
                    .post(&action)
                    .header(REFERER, &landing_url)
                    .header(CONTENT_TYPE, "application/x-www-form-urlencoded")
                    .form(&params)
                    .send()
                    .await
                    .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;

                crate::http_error::check_http_status("SIGAA", res_aviso.status())?;

                landing_url = res_aviso.url().to_string();
                page_html = res_aviso
                    .text()
                    .await
                    .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;
            }
        }

        // 5b. Alguns fluxos exibem a tela de vínculos somente após o aviso de logon
        if chosen_link.is_none()
            && (landing_url.contains("vinculos.jsf") || page_html.contains(LINKS_MARKER))
        {
            log::info!(
                "[SigaaClient] Detectada tela de seleção de vínculo após aviso institucional."
            );
            let links = parse_vinculos_html(&page_html)?;
            let chosen = choose_sigaa_link(&links, selected_link.as_ref())?;
            let target_url = is_allowed_link_choice_url(&landing_url, &chosen.path)?;
            let res_link = active_client
                .get(target_url)
                .header(REFERER, &landing_url)
                .send()
                .await
                .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;
            crate::http_error::check_http_status("SIGAA", res_link.status())?;
            landing_url = res_link.url().to_string();
            page_html = res_link
                .text()
                .await
                .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;
            if page_html.contains(LINKS_MARKER) || landing_url.contains("vinculos.jsf") {
                return Err("Falha ao selecionar vínculo no SIGAA.".into());
            }
            chosen_link = Some(chosen.public.clone());
        }

        // 6. Garantir que estamos no portal discente
        if !landing_url.contains("discente.jsf") {
            log::info!(
                "[SigaaClient] Navegando explicitamente para o portal discente: {}",
                DISCENTE_URL
            );
            let res_portal = active_client
                .get(DISCENTE_URL)
                .send()
                .await
                .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;

            crate::http_error::check_http_status("SIGAA", res_portal.status())?;

            page_html = res_portal
                .text()
                .await
                .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;
        }

        if !page_html.contains("form_acessarTurmaVirtual")
            && !page_html.contains("Turmas do Semestre")
        {
            return Err("Login SIGAA não concluído — portal discente não foi carregado.".into());
        }

        let expected_registration = selected_link
            .as_ref()
            .and_then(|s| s.expected_registration.as_deref())
            .or_else(|| chosen_link.as_ref().and_then(|l| l.registration.as_deref()));
        if let Some(expected) = expected_registration {
            let portal_profile = Self::parse_discente_profile(&page_html, clean_matricula);
            if portal_profile.matricula.trim() != expected {
                return Err(
                    "O vínculo selecionado mudou no SIGAA. Saia e entre novamente para escolher o vínculo."
                        .into(),
                );
            }
        }

        Ok((page_html, aviso_item))
    }

    /// Sincroniza o SIGAA realizando o login CAS SSO, avançando por avisos e extraindo turmas e avisos
    /// Normaliza nome de disciplina para casar com a oferta (maiúsculas, sem acento)
    fn normalize_discipline_name(s: &str) -> String {
        let mut out = String::with_capacity(s.len());
        for ch in s.chars() {
            let mapped = match ch {
                'á' | 'à' | 'â' | 'ã' | 'ä' | 'Á' | 'À' | 'Â' | 'Ã' | 'Ä' => 'A',
                'é' | 'è' | 'ê' | 'ë' | 'É' | 'È' | 'Ê' | 'Ë' => 'E',
                'í' | 'ì' | 'î' | 'ï' | 'Í' | 'Ì' | 'Î' | 'Ï' => 'I',
                'ó' | 'ò' | 'ô' | 'õ' | 'ö' | 'Ó' | 'Ò' | 'Ô' | 'Õ' | 'Ö' => 'O',
                'ú' | 'ù' | 'û' | 'ü' | 'Ú' | 'Ù' | 'Û' | 'Ü' => 'U',
                'ç' | 'Ç' => 'C',
                c => c,
            };
            if mapped.is_ascii_alphanumeric() {
                for upper in mapped.to_uppercase() {
                    out.push(upper);
                }
            } else if mapped == ' ' && !out.ends_with(' ') {
                out.push(' ');
            }
        }
        out.trim().to_string()
    }

    /// Extrai o token de horário (ex.: "35T45", "235M34", "3M12 56M12") do campo de horário do portal
    fn extract_schedule_token(schedule: &str) -> Option<String> {
        let re = Regex::new(r"([2-7]{1,6}[MTN][1-6]{1,6})").unwrap();
        let tokens: Vec<&str> = re
            .captures_iter(schedule)
            .filter_map(|c| c.get(1).map(|m| m.as_str()))
            .collect();
        if tokens.is_empty() {
            None
        } else {
            Some(tokens.join(" "))
        }
    }

    /// "02" -> "Turma 2"; códigos não numéricos passam como estão
    fn turma_label_from_class_code(class_code: &str) -> String {
        let digits: String = class_code.chars().filter(|c| c.is_ascii_digit()).collect();
        match digits.parse::<u32>() {
            Ok(n) => format!("Turma {}", n),
            Err(_) => format!("Turma {}", class_code.trim()),
        }
    }

    /// "Prof. Carla Rocha" -> "Carla Rocha" (o card da disciplina já prefixa)
    fn clean_teacher_name(name: &str) -> String {
        let s = name.trim();
        let lower = s.to_lowercase();
        for prefix in [
            "prof.ª",
            "profª",
            "profa.",
            "prof.",
            "prof ",
            "professora ",
            "professor ",
        ] {
            if lower.starts_with(prefix) {
                let prefix_chars = prefix.chars().count();
                let remaining: String = s.chars().skip(prefix_chars).collect();
                return remaining.trim_start().to_string();
            }
        }
        s.to_string()
    }

    /// Preenche código, turma e docente das turmas matriculadas casando com a
    /// oferta de turmas do SIGAA (dataset estático usado pela Monte sua Grade):
    /// nome normalizado + horário igual, desambiguado por sala. Evita abrir a
    /// aba Participantes de cada disciplina. Não encontrou, fica como está.
    fn apply_offer_link(courses: &mut [Course], offer: &[crate::grade_scraper::ScrapedDiscipline]) {
        for course in courses.iter_mut() {
            // Se já tem professor, turma e código oficial (diferente de name), nada a fazer
            if course.professor.is_some()
                && course.class_group.is_some()
                && course.code != course.name
            {
                continue;
            }

            // Sem horário legível não há como casar com a oferta com segurança
            let Some(token) = course
                .schedule
                .as_deref()
                .and_then(Self::extract_schedule_token)
            else {
                continue;
            };
            let norm_course = Self::normalize_discipline_name(&course.name);

            let mut candidates: Vec<&crate::grade_scraper::ScrapedClass> = Vec::new();
            let mut linked_code: Option<&str> = None;
            for discipline in offer.iter() {
                if Self::normalize_discipline_name(&discipline.name) != norm_course {
                    continue;
                }
                for class in discipline.classes.iter() {
                    if class.schedule_code == token {
                        candidates.push(class);
                        linked_code = Some(discipline.code.as_str());
                    }
                }
            }

            let linked = if candidates.len() == 1 {
                candidates.first().copied()
            } else if candidates.len() > 1 {
                let local_norm = course
                    .classroom
                    .as_deref()
                    .map(Self::normalize_discipline_name);
                candidates
                    .iter()
                    .find(|c| {
                        local_norm
                            .as_deref()
                            .map(|l| {
                                let c_room = Self::normalize_discipline_name(&c.classroom);
                                c_room == l
                                    || (!l.is_empty()
                                        && (c_room.contains(l) || l.contains(&c_room)))
                            })
                            .unwrap_or(false)
                    })
                    .copied()
                    .or_else(|| candidates.first().copied())
            } else {
                None
            };

            if let Some(code) = linked_code {
                course.code = code.to_string();
            }

            let Some(class) = linked else {
                continue;
            };

            if course.class_group.is_none() {
                course.class_group = Some(Self::turma_label_from_class_code(&class.class_code));
            }
            if course.professor.is_none() && !class.teachers.is_empty() {
                course.professor = Some(
                    class
                        .teachers
                        .iter()
                        .map(|t| Self::clean_teacher_name(t))
                        .collect::<Vec<_>>()
                        .join(", "),
                );
            }

            let credits =
                Self::estimate_credits_from_schedule(&class.schedule_code, &course.semester);
            let hours_per_class =
                Self::estimate_hours_per_class_from_schedule(&class.schedule_code);
            course.max_absences = Some(Self::calculate_max_absences_for_course(
                credits,
                hours_per_class,
            ));
        }

        for course in courses.iter_mut() {
            if course.max_absences.is_none() {
                let credits = course
                    .schedule
                    .as_deref()
                    .map(|s| Self::estimate_credits_from_schedule(s, &course.semester))
                    .unwrap_or(4);
                let hours_per_class = course
                    .schedule
                    .as_deref()
                    .map(Self::estimate_hours_per_class_from_schedule)
                    .unwrap_or(2);
                course.max_absences = Some(Self::calculate_max_absences_for_course(
                    credits,
                    hours_per_class,
                ));
            }
        }
    }

    pub fn is_summer_semester(semester: &str) -> bool {
        matches!(semester.trim().rsplit_once('.'), Some((_, "3" | "4")))
    }

    /// Em períodos de férias (.3/.4) a carga horária é concentrada em 3–5 semanas,
    /// portanto slots semanais altos (ex.: 23456M1234 = 20 slots/sem) não equivalem a 20 créditos.
    pub fn estimate_credits_from_schedule(schedule: &str, semester: &str) -> u32 {
        let slots = Self::estimate_slots_from_schedule(schedule);
        if Self::is_summer_semester(semester) && slots > 8 {
            return if slots >= 24 {
                6
            } else if slots <= 10 {
                2
            } else {
                4
            };
        }
        if slots > 8 {
            return if slots >= 24 {
                6
            } else if slots <= 10 {
                2
            } else {
                4
            };
        }
        if slots > 0 {
            slots
        } else {
            4
        }
    }

    /// Calcula o limite máximo de faltas (em dias/encontros) pela regra de 25% da carga horária da UnB
    pub fn calculate_max_absences_for_course(credits: u32, hours_per_class: u32) -> u32 {
        let safe_credits = credits.max(1);
        let safe_hours = hours_per_class.max(1);
        let max_hours_allowed = (safe_credits * 15) / 4; // 25% de safe_credits * 15h
        (max_hours_allowed / safe_hours).max(1)
    }

    /// Estima a duração de cada encontro em horas (1, 2 ou 4) a partir do código de horário
    fn estimate_hours_per_class_from_schedule(code: &str) -> u32 {
        let Ok(re) = Regex::new(r"([2-7]+)[MTN]([1-6]+)") else {
            return 2;
        };
        let mut max_periods = 0;
        for cap in re.captures_iter(code) {
            let periods = cap.get(2).map(|m| m.as_str().len() as u32).unwrap_or(0);
            if periods > max_periods {
                max_periods = periods;
            }
        }
        if max_periods >= 4 {
            4
        } else if max_periods == 1 {
            1
        } else {
            2
        }
    }

    /// Estima a quantidade de créditos/slots semanais a partir do código de horário SIGAA (ex: 24M34, 35T45).
    /// Quando o SIGAA separa dois blocos com exatamente o mesmo sufixo de turno e períodos (ex.: "3M12 56M12"
    /// em vez do bloco único "356M12") ou intervalos de datas distintos, trata-se de uma disciplina de 60h
    /// (4 créditos) com vigências ou subturmas separadas no portal.
    fn estimate_slots_from_schedule(code: &str) -> u32 {
        let Ok(block_re) = Regex::new(
            r"([2-7]+)(?:([MTN][1-6]+))(?:\s*\((\d{2}/\d{2}/\d{4}\s*-\s*\d{2}/\d{2}/\d{4})\))?",
        ) else {
            return 4;
        };

        let mut total = 0u32;
        let mut max_block = 0u32;
        let mut suffixes: Vec<String> = Vec::new();
        let mut date_ranges: Vec<String> = Vec::new();

        for cap in block_re.captures_iter(code) {
            let days = cap.get(1).map(|m| m.as_str().len() as u32).unwrap_or(0);
            let suffix = cap.get(2).map(|m| m.as_str()).unwrap_or("");
            let periods = suffix.len().saturating_sub(1) as u32;
            let block_slots = days * periods;
            total += block_slots;
            if block_slots > max_block {
                max_block = block_slots;
            }
            suffixes.push(suffix.to_string());
            if let Some(dr) = cap.get(3) {
                let dr_str = dr.as_str().trim().to_string();
                if !date_ranges.contains(&dr_str) {
                    date_ranges.push(dr_str);
                }
            }
        }

        if total == 0 {
            return 4;
        }

        // Se houver intervalos de datas distintos entre os blocos ou blocos separados que
        // repetem o mesmo turno+período (ex.: "3M12 56M12" -> ambos "M12"), usa o bloco principal (4 créditos).
        let has_duplicate_suffix = suffixes.len() > 1 && {
            let mut seen = std::collections::HashSet::new();
            suffixes.iter().any(|s| !seen.insert(s.as_str()))
        };
        if date_ranges.len() > 1 || (has_duplicate_suffix && total == 6 && max_block == 4) {
            return max_block;
        }

        total
    }

    async fn enrich_courses_with_offer(mut courses: Vec<Course>) -> Vec<Course> {
        let mut by_semester: HashMap<String, Vec<usize>> = HashMap::new();
        for (idx, course) in courses.iter().enumerate() {
            by_semester
                .entry(course.semester.trim().to_string())
                .or_default()
                .push(idx);
        }

        for (sem, indices) in by_semester {
            let mut slice: Vec<Course> = indices.iter().map(|&i| courses[i].clone()).collect();
            let offer_result = if let Some((year, period)) = sem.split_once('.') {
                if year.len() == 4
                    && year.chars().all(|c| c.is_ascii_digit())
                    && matches!(period, "1" | "2" | "3" | "4")
                {
                    crate::grade_scraper::SigaaGradeScraper::with_semester_offer(
                        year,
                        period,
                        |offer| {
                            Self::apply_offer_link(&mut slice, offer);
                        },
                    )
                    .await
                } else {
                    crate::grade_scraper::SigaaGradeScraper::with_current_semester_offer(|offer| {
                        Self::apply_offer_link(&mut slice, offer);
                    })
                    .await
                }
            } else {
                crate::grade_scraper::SigaaGradeScraper::with_current_semester_offer(|offer| {
                    Self::apply_offer_link(&mut slice, offer);
                })
                .await
            };

            if let Err(e) = offer_result {
                log::warn!(
                    "[SigaaClient] Oferta de turmas indisponível para {} ao linkar docente/turma: {}",
                    sem,
                    e
                );
            } else {
                for (slot, course) in indices.into_iter().zip(slice) {
                    courses[slot] = course;
                }
            }
        }
        courses
    }

    /// Extrai parâmetros passados para jsfcljs({...}) em atributos onclick do JSF.
    pub fn extract_jsf_params_from_onclick(onclick_str: &str) -> HashMap<String, String> {
        static PARAMS_RE: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
        static PAIR_RE: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();

        let mut map = HashMap::new();
        let decoded = decode_html_entities(onclick_str);
        let params_re =
            PARAMS_RE.get_or_init(|| Regex::new(r#"jsfcljs\([^,]+,\s*\{([^}]+)\}"#).unwrap());
        let Some(cap) = params_re.captures(&decoded) else {
            return map;
        };
        let inner = cap.get(1).unwrap().as_str();
        let pair_re = PAIR_RE
            .get_or_init(|| Regex::new(r#"['"]([^'"]+)['"]\s*:\s*['"]([^'"]*)['"]"#).unwrap());
        for pair in pair_re.captures_iter(inner) {
            let k = pair.get(1).unwrap().as_str();
            let v = pair.get(2).unwrap().as_str();
            map.insert(k.to_string(), v.to_string());
        }
        map
    }

    /// Extrai os parâmetros necessários para submeter o formulário de acesso à Turma Virtual
    /// a partir do HTML do portal discente (discente.jsf), retornando (form_id, target_url, form_data).
    pub fn extract_course_access_form_params_full(
        portal_html: &str,
        turma_id: &str,
        course_name: &str,
    ) -> (String, String, HashMap<String, String>) {
        let mut form_data = HashMap::new();
        let default_form_name = "form_acessarTurmaVirtual".to_string();

        // Extrai ViewState
        let vs_re = Regex::new(r#"(?:id|name)="javax\.faces\.ViewState"[^>]*value="([^"]+)""#)
            .or_else(|_| {
                Regex::new(r#"value="([^"]+)"[^>]*(?:id|name)="javax\.faces\.ViewState""#)
            });
        let vs = vs_re
            .ok()
            .and_then(|re| re.captures(portal_html))
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string())
            .unwrap_or_else(|| "j_id1".to_string());
        form_data.insert("javax.faces.ViewState".to_string(), vs);

        let clean_turma_id = turma_id.strip_prefix("sigaa-").unwrap_or(turma_id);
        let access_map = Self::extract_courses_access_map(portal_html);
        let found = access_map
            .get(turma_id)
            .or_else(|| access_map.get(clean_turma_id))
            .or_else(|| {
                let norm = Self::normalize_discipline_name(course_name);
                if !norm.is_empty() {
                    access_map.get(&norm)
                } else {
                    None
                }
            });

        let form_id = if let Some((fid, params)) = found {
            for (k, v) in params {
                form_data.insert(k.clone(), v.clone());
            }
            form_data.insert(fid.clone(), fid.clone());
            fid.clone()
        } else {
            form_data.insert(default_form_name.clone(), default_form_name.clone());
            form_data.insert(
                "form_acessarTurmaVirtual:frontEndIdTurma".to_string(),
                clean_turma_id.to_string(),
            );
            form_data.insert("frontEndIdTurma".to_string(), clean_turma_id.to_string());
            default_form_name
        };

        // Identifica action URL do formulário
        let form_action_re = Regex::new(&format!(
            r#"(?is)<form\b[^>]*?id="{}"[^>]*?action="([^"]+)""#,
            regex::escape(&form_id)
        ))
        .ok();
        let form_action_rev_re = Regex::new(&format!(
            r#"(?is)<form\b[^>]*?action="([^"]+)"[^>]*?id="{}"#,
            regex::escape(&form_id)
        ))
        .ok();
        let action_url = form_action_re
            .as_ref()
            .and_then(|re| re.captures(portal_html))
            .or_else(|| {
                form_action_rev_re
                    .as_ref()
                    .and_then(|re| re.captures(portal_html))
            })
            .and_then(|c| c.get(1))
            .map(|m| {
                let act = m.as_str();
                if act.starts_with("http") {
                    act.to_string()
                } else if act.starts_with('/') {
                    format!("https://sigaa.unb.br{}", act)
                } else {
                    DISCENTE_URL.to_string()
                }
            })
            .unwrap_or_else(|| DISCENTE_URL.to_string());

        (form_id, action_url, form_data)
    }

    /// Extrai os parâmetros necessários para submeter o formulário de acesso à Turma Virtual
    /// a partir do HTML do portal discente (discente.jsf).
    pub fn extract_course_access_form_params(
        portal_html: &str,
        turma_id: &str,
        course_name: &str,
    ) -> HashMap<String, String> {
        let (_, _, form_data) =
            Self::extract_course_access_form_params_full(portal_html, turma_id, course_name);
        form_data
    }

    /// Mapeia todas as turmas presentes no portal discente para seus respectivos parâmetros JSF de acesso,
    /// associando cada link de turma com o seu respectivo id="linha_XYZ" e parâmetros frontEndIdTurma
    pub fn extract_courses_access_map(
        portal_html: &str,
    ) -> HashMap<String, (String, HashMap<String, String>)> {
        let mut map = HashMap::new();
        let clean_portal = decode_html_entities(portal_html);

        let vs_re = Regex::new(r#"(?:id|name)="javax\.faces\.ViewState"[^>]*value="([^"]+)""#)
            .or_else(|_| {
                Regex::new(r#"value="([^"]+)"[^>]*(?:id|name)="javax\.faces\.ViewState""#)
            });
        let vs = vs_re
            .ok()
            .and_then(|re| re.captures(&clean_portal))
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string())
            .unwrap_or_else(|| "j_id1".to_string());

        // Extrai estritamente os links de entrada na Turma Virtual (contendo frontEndIdTurma ou form_acessarTurmaVirtual)
        // Isso evita a contaminação por links de avisos/notícias do rotator (#atualizacoes-turma com idTurma)
        let mut links: Vec<(usize, String, String, String)> = Vec::new();
        if let Ok(link_re) = Regex::new(
            r#"(?is)<a\s+[^>]*?onclick=(?:"([^"]*(?:frontEndIdTurma|form_acessarTurmaVirtual)[^"]*)"|'([^']*(?:frontEndIdTurma|form_acessarTurmaVirtual)[^']*)')[^>]*>(.*?)</a>"#,
        ) {
            let tag_strip_re = Regex::new(r#"<[^>]+>"#).unwrap();
            let form_id_re = Regex::new(r#"jsfcljs\((?:document\.getElementById\(['"]([^'"]+)['"]\)|document\.forms\['([^']+)']|'([^']+)'|([^,)]+)),"#).ok();

            for cap in link_re.captures_iter(&clean_portal) {
                let pos = cap.get(0).unwrap().start();
                let onclick = cap
                    .get(1)
                    .or_else(|| cap.get(2))
                    .map(|m| m.as_str())
                    .unwrap_or("")
                    .to_string();
                let raw_content = cap.get(3).map(|m| m.as_str()).unwrap_or("");
                let clean_name = tag_strip_re.replace_all(raw_content, "").trim().to_string();

                let form_id = form_id_re
                    .as_ref()
                    .and_then(|re| re.captures(&onclick))
                    .and_then(|c| {
                        c.get(1)
                            .or_else(|| c.get(2))
                            .or_else(|| c.get(3))
                            .or_else(|| c.get(4))
                    })
                    .map(|m| m.as_str().trim().to_string())
                    .unwrap_or_else(|| "form_acessarTurmaVirtual".to_string());

                links.push((pos, onclick, clean_name, form_id));
            }
        }

        // 1. Mapeamento direto de cada link baseado em seus próprios parâmetros e texto
        for (_, onclick, raw_name, form_id) in &links {
            let mut params = Self::extract_jsf_params_from_onclick(onclick);
            params.insert("javax.faces.ViewState".to_string(), vs.clone());
            params.insert(form_id.clone(), form_id.clone());

            // Indexa por frontEndIdTurma
            for id_key in &[
                "frontEndIdTurma",
                "form_acessarTurmaVirtual:frontEndIdTurma",
            ] {
                if let Some(fid) = params.get(*id_key) {
                    if !fid.is_empty() {
                        map.insert(fid.clone(), (form_id.clone(), params.clone()));
                    }
                }
            }

            let norm_name = Self::normalize_discipline_name(raw_name);
            if !norm_name.is_empty() {
                map.insert(norm_name, (form_id.clone(), params.clone()));
            }

            for sep in &['-', '–', '—'] {
                if let Some((code_part, name_part)) = raw_name.split_once(*sep) {
                    let norm_code = Self::normalize_discipline_name(code_part);
                    let norm_sub = Self::normalize_discipline_name(name_part);
                    if !norm_code.is_empty() {
                        map.insert(norm_code, (form_id.clone(), params.clone()));
                    }
                    if !norm_sub.is_empty() {
                        map.insert(norm_sub, (form_id.clone(), params.clone()));
                    }
                }
            }
        }

        // 2. Mapeamento correlacionado com id="linha_(\d+)"
        let mut linhas: Vec<(usize, String)> = Vec::new();
        if let Ok(linha_re) = Regex::new(r#"id="linha_(\d+)""#) {
            for cap in linha_re.captures_iter(&clean_portal) {
                let pos = cap.get(0).unwrap().start();
                let turma_id = cap
                    .get(1)
                    .map(|m| m.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                linhas.push((pos, turma_id));
            }
        }

        for (linha_pos, turma_id) in &linhas {
            if let Some((_, onclick, _, form_id)) = links
                .iter()
                .rfind(|(link_pos, _, _, _)| *link_pos < *linha_pos)
            {
                let mut params = Self::extract_jsf_params_from_onclick(onclick);
                params.insert("javax.faces.ViewState".to_string(), vs.clone());
                params.insert(form_id.clone(), form_id.clone());
                if !turma_id.is_empty() {
                    map.insert(turma_id.clone(), (form_id.clone(), params.clone()));
                }
            }
        }

        map
    }

    /// Extrai o total de faltas do HTML da Turma Virtual (https://sigaa.unb.br/sigaa/ava/index.jsf)
    /// ou de seu relatório/extrato de frequência.
    pub fn extract_absences_from_ava_html(html: &str) -> Option<u32> {
        let clean = decode_html_entities(html);
        let clean_lower = clean.to_lowercase();

        let has_presence_table =
            Regex::new(r#"(?i)<td[^>]*>(?:<[^>]+>)*\s*Presente\s*(?:<[^>]+>)*</td>"#)
                .ok()
                .map(|re| re.is_match(&clean))
                .unwrap_or(false)
                && (clean_lower.contains("situa")
                    || clean_lower.contains("data")
                    || clean_lower.contains("frequ"));

        let is_frequencia_page = clean_lower.contains("mapa de frequ")
            || clean_lower.contains("frequência do aluno")
            || clean_lower.contains("frequencia do aluno")
            || (clean_lower.contains("presenças registradas")
                && clean_lower.contains("registro de frequ"))
            || has_presence_table;

        // 1. Padrões expressos: "Total de Faltas: X" ou "Número de Faltas: X" ou "Total de Faltas (h): X"
        let total_re = Regex::new(
            r#"(?i)(?:Total|N[úu]mero|N[ºo]|Carga\s+Hor[áa]ria)\s+de\s+[Ff]altas(?:\s*\(h\))?\s*:?(?:[^<0-9]*<[^>]+>)*\s*(\d+)"#,
        )
        .ok()?;
        if let Some(cap) = total_re.captures(&clean) {
            if let Some(m) = cap.get(1) {
                if let Ok(val) = m.as_str().parse::<u32>() {
                    return Some(val);
                }
            }
        }

        // 2. Rótulo direto "Faltas: X"
        let faltas_label_re =
            Regex::new(r#"(?i)\b[Ff]altas\s*:(?:[^<0-9]*<[^>]+>)*\s*(\d+)"#).ok()?;
        if let Some(cap) = faltas_label_re.captures(&clean) {
            if let Some(m) = cap.get(1) {
                if let Ok(val) = m.as_str().parse::<u32>() {
                    return Some(val);
                }
            }
        }

        // 3. Coluna tabular em tabelas de diário ou resumo: <td>Faltas</td><td>X</td>
        let td_re =
            Regex::new(r#"(?i)<td[^>]*>[^<]*[Ff]altas?[^<]*</td>\s*<td[^>]*>\s*(\d+)\s*</td>"#)
                .ok()?;
        if let Some(cap) = td_re.captures(&clean) {
            if let Some(m) = cap.get(1) {
                if let Ok(val) = m.as_str().parse::<u32>() {
                    return Some(val);
                }
            }
        }

        // 4. Tabela de frequência diária da turma (Data | Situação):
        // Padrão capturado do SIGAA: "13/08/2026: 2 Falta(s)", "21/10/2026: 4 Falta(s)", etc.
        let row_falta_numbered_re = Regex::new(r#"(?i)\b(\d+)\s+Falta(?:\(s\)|s)?"#).ok()?;
        let mut total_from_rows = 0;
        let mut found_any_falta = false;
        for cap in row_falta_numbered_re.captures_iter(&clean) {
            if let Some(m) = cap.get(1) {
                if let Ok(num) = m.as_str().parse::<u32>() {
                    total_from_rows += num;
                    found_any_falta = true;
                }
            }
        }

        // Padrão: Falta(s): 2 ou Falta (2)
        let row_falta_colon_re =
            Regex::new(r#"(?i)\bFalta(?:\(s\)|s)?\s*[:(]\s*(\d+)\s*\)?"#).ok()?;
        for cap in row_falta_colon_re.captures_iter(&clean) {
            if let Some(m) = cap.get(1) {
                if let Ok(num) = m.as_str().parse::<u32>() {
                    total_from_rows += num;
                    found_any_falta = true;
                }
            }
        }

        // Faltas não numeradas: <td>Falta(s)</td> ou <td>Falta</td> (suportando tags aninhadas como <span> ou <font>)
        let row_just_falta_re =
            Regex::new(r#"(?i)<td[^>]*>(?:<[^>]+>)*\s*Falta(?:\(s\)|s)?\s*(?:<[^>]+>)*</td>"#)
                .ok()?;
        for _ in row_just_falta_re.find_iter(&clean) {
            total_from_rows += 1;
            found_any_falta = true;
        }

        if found_any_falta {
            return Some(total_from_rows);
        }

        // 5. Classes CSS que empacotam o contador de faltas
        let class_re = Regex::new(
            r#"(?i)class="[^"]*(?:falta|frequencia)[^"]*"[^>]*>(?:[^0-9]*\b[Ff]altas?\b[^0-9]*)?\s*(\d+)"#,
        )
        .ok()?;
        if let Some(cap) = class_re.captures(&clean) {
            if let Some(m) = cap.get(1) {
                if let Ok(val) = m.as_str().parse::<u32>() {
                    return Some(val);
                }
            }
        }

        // 6. Resumo oficial do rodapé do Mapa de Frequências (conforme tela do SIGAA):
        // "Presenças Registradas: 28" e "Número de Aulas com Registro de Frequência: 32" -> 32 - 28 = 4 faltas
        let presencas_re = Regex::new(r#"(?i)Presen[çc]as\s+Registradas\s*:\s*(\d+)"#).ok()?;
        let total_aulas_re = Regex::new(
            r#"(?i)N[úu]mero\s+de\s+Aulas\s+com\s+Registro\s+de\s+Frequ[êe]ncia\s*:\s*(\d+)"#,
        )
        .ok()?;
        if let (Some(cap_p), Some(cap_a)) = (
            presencas_re.captures(&clean),
            total_aulas_re.captures(&clean),
        ) {
            if let (Ok(p), Ok(a)) = (cap_p[1].parse::<u32>(), cap_a[1].parse::<u32>()) {
                if a > p {
                    return Some(a - p);
                } else if a == p && is_frequencia_page {
                    return Some(0);
                }
            }
        }

        // 7. Se a página é comprovadamente o Mapa de Frequências e nenhuma falta foi encontrada:
        if is_frequencia_page {
            return Some(0);
        }

        None
    }

    /// Acessa a Turma Virtual (AVA) de uma disciplina no SIGAA (https://sigaa.unb.br/sigaa/ava/index.jsf)
    /// e captura as faltas registradas do aluno para o semestre.
    /// Realiza o parse da tabela do relatório oficial "Consultar Minhas Notas" (Boletim)
    /// extraindo o total de faltas consolidado por componente curricular / código.
    pub fn parse_minhas_notas_html(html: &str) -> HashMap<String, u32> {
        Self::parse_minhas_notas_with_workload_html(html).0
    }

    pub fn parse_minhas_notas_with_workload_html(
        html: &str,
    ) -> (HashMap<String, u32>, HashMap<String, u32>) {
        let (by_semester, workloads) = Self::parse_minhas_notas_by_semester_html(html);
        let mut flat = HashMap::new();
        for ((_, key), abs) in by_semester {
            flat.insert(key, abs);
        }
        (flat, workloads)
    }

    pub fn parse_minhas_notas_by_semester_html(
        html: &str,
    ) -> (AbsencesBySemesterMap, HashMap<String, u32>) {
        let clean = decode_html_entities(html);
        let mut results: AbsencesBySemesterMap = HashMap::new();
        let mut workloads = HashMap::new();

        let table_re = Regex::new(r#"(?is)<table\b[^>]*>(.*?)</table>"#).unwrap();
        let caption_re = Regex::new(r#"(?is)<caption\b[^>]*>(.*?)</caption>"#).unwrap();
        let semester_re = Regex::new(r"\b(20\d{2}\.[1-4])\b").unwrap();
        let tr_re = Regex::new(r#"(?is)<tr\b[^>]*>(.*?)</tr>"#).unwrap();
        let th_re = Regex::new(r#"(?is)<th\b[^>]*>(.*?)</th>"#).unwrap();
        let td_re = Regex::new(r#"(?is)<td\b[^>]*>(.*?)</td>"#).unwrap();
        let tag_strip_re = Regex::new(r#"<[^>]+>"#).unwrap();

        for table_cap in table_re.captures_iter(&clean) {
            let full_match = table_cap.get(0).unwrap();
            let table_content = table_cap.get(1).unwrap().as_str();

            if !table_content.to_lowercase().contains("falta") {
                continue;
            }

            let table_semester = caption_re
                .captures(table_content)
                .and_then(|c| {
                    let cap_text = tag_strip_re.replace_all(c.get(1)?.as_str(), " ");
                    semester_re
                        .captures(&cap_text)
                        .and_then(|m| m.get(1))
                        .map(|m| m.as_str().to_string())
                })
                .or_else(|| {
                    let prefix_start = full_match.start().saturating_sub(300);
                    let safe_start = clean
                        .char_indices()
                        .map(|(i, _)| i)
                        .find(|&i| i >= prefix_start)
                        .unwrap_or(0);
                    let prefix = &clean[safe_start..full_match.start()];
                    semester_re
                        .captures_iter(prefix)
                        .last()
                        .and_then(|m| m.get(1))
                        .map(|m| m.as_str().to_string())
                });

            let mut header_falta_idx: Option<usize> = None;
            let mut header_name_idx: Option<usize> = None;
            let mut header_code_idx: Option<usize> = None;
            let mut header_ch_idx: Option<usize> = None;

            let mut rows = Vec::new();

            for tr_cap in tr_re.captures_iter(table_content) {
                let row_content = tr_cap.get(1).unwrap().as_str();

                let ths: Vec<String> = th_re
                    .captures_iter(row_content)
                    .map(|c| {
                        tag_strip_re
                            .replace_all(c.get(1).unwrap().as_str(), "")
                            .trim()
                            .to_string()
                    })
                    .collect();

                if !ths.is_empty() && header_falta_idx.is_none() {
                    for (idx, th) in ths.iter().enumerate() {
                        let lower = th.to_lowercase();
                        if lower.contains("falta") {
                            header_falta_idx = Some(idx);
                        } else if lower.contains("componente")
                            || lower.contains("disciplina")
                            || lower.contains("matéria")
                            || lower.contains("materia")
                        {
                            header_name_idx = Some(idx);
                        } else if lower.contains("código") || lower.contains("codigo") {
                            header_code_idx = Some(idx);
                        } else if lower == "ch"
                            || lower == "c.h."
                            || lower == "ch."
                            || lower.contains("carga hor")
                        {
                            header_ch_idx = Some(idx);
                        }
                    }
                    continue;
                }

                let tds: Vec<String> = td_re
                    .captures_iter(row_content)
                    .map(|c| {
                        tag_strip_re
                            .replace_all(c.get(1).unwrap().as_str(), "")
                            .trim()
                            .to_string()
                    })
                    .collect();

                if !tds.is_empty() {
                    if header_falta_idx.is_none()
                        && tds.iter().any(|t| t.to_lowercase().contains("falta"))
                    {
                        for (idx, td) in tds.iter().enumerate() {
                            let lower = td.to_lowercase();
                            if lower.contains("falta") {
                                header_falta_idx = Some(idx);
                            } else if lower.contains("componente")
                                || lower.contains("disciplina")
                                || lower.contains("matéria")
                                || lower.contains("materia")
                            {
                                header_name_idx = Some(idx);
                            } else if lower.contains("código") || lower.contains("codigo") {
                                header_code_idx = Some(idx);
                            } else if lower == "ch"
                                || lower == "c.h."
                                || lower == "ch."
                                || lower.contains("carga hor")
                            {
                                header_ch_idx = Some(idx);
                            }
                        }
                        continue;
                    }
                    rows.push(tds);
                }
            }

            if let Some(falta_idx) = header_falta_idx {
                for cells in &rows {
                    let mut row_keys: Vec<String> = Vec::new();
                    if let Some(name_idx) = header_name_idx {
                        if name_idx < cells.len() {
                            let raw_name = &cells[name_idx];
                            let norm = Self::normalize_discipline_name(raw_name);
                            if !norm.is_empty() {
                                row_keys.push(norm);
                            }
                            for sep in &['-', '–', '—'] {
                                if let Some((code_part, name_part)) = raw_name.split_once(*sep) {
                                    let norm_code = Self::normalize_discipline_name(code_part);
                                    let norm_subname = Self::normalize_discipline_name(name_part);
                                    if !norm_code.is_empty() {
                                        row_keys.push(norm_code);
                                    }
                                    if !norm_subname.is_empty() {
                                        row_keys.push(norm_subname);
                                    }
                                }
                            }
                        }
                    }
                    if let Some(code_idx) = header_code_idx {
                        if code_idx < cells.len() {
                            let norm_code = Self::normalize_discipline_name(&cells[code_idx]);
                            if !norm_code.is_empty() {
                                row_keys.push(norm_code);
                            }
                        }
                    }

                    if falta_idx < cells.len() {
                        let falta_str = &cells[falta_idx];
                        let absences = falta_str
                            .chars()
                            .filter(|c| c.is_ascii_digit())
                            .collect::<String>()
                            .parse::<u32>()
                            .ok();

                        if let Some(abs) = absences {
                            for key in &row_keys {
                                results.insert((table_semester.clone(), key.clone()), abs);
                            }
                        }
                    }

                    if let Some(ch_idx) = header_ch_idx {
                        if ch_idx < cells.len() {
                            let ch_val = cells[ch_idx]
                                .chars()
                                .filter(|c| c.is_ascii_digit())
                                .collect::<String>()
                                .parse::<u32>()
                                .ok();
                            if let Some(ch) = ch_val {
                                if (15..=600).contains(&ch) {
                                    for key in &row_keys {
                                        workloads.insert(key.clone(), ch);
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        (results, workloads)
    }

    /// Auxiliar para extrair o action URL de um formulário específico no HTML
    fn extract_form_action_url(html: &str, form_id: &str) -> String {
        let form_action_re = Regex::new(&format!(
            r#"(?is)<form\b[^>]*?id="{}"[^>]*?action="([^"]+)""#,
            regex::escape(form_id)
        ))
        .ok();
        let form_action_rev_re = Regex::new(&format!(
            r#"(?is)<form\b[^>]*?action="([^"]+)"[^>]*?id="{}"#,
            regex::escape(form_id)
        ))
        .ok();
        form_action_re
            .as_ref()
            .and_then(|re| re.captures(html))
            .or_else(|| form_action_rev_re.as_ref().and_then(|re| re.captures(html)))
            .and_then(|c| c.get(1))
            .map(|m| {
                let act = m.as_str();
                if act.starts_with("http") {
                    act.to_string()
                } else if act.starts_with('/') {
                    format!("https://sigaa.unb.br{}", act)
                } else {
                    "https://sigaa.unb.br/sigaa/ava/index.jsf".to_string()
                }
            })
            .unwrap_or_else(|| "https://sigaa.unb.br/sigaa/ava/index.jsf".to_string())
    }

    /// Consulta as notas e faltas consolidadas do semestre através do menu
    /// "Consultar Minhas Notas" (Boletim) do Portal Discente
    pub async fn fetch_absences_from_minhas_notas(
        client: &reqwest::Client,
        portal_html: &str,
    ) -> HashMap<String, u32> {
        Self::fetch_absences_and_workload_from_minhas_notas(client, portal_html)
            .await
            .0
    }

    pub async fn fetch_absences_and_workload_from_minhas_notas(
        client: &reqwest::Client,
        portal_html: &str,
    ) -> (HashMap<String, u32>, HashMap<String, u32>) {
        let (by_sem, workloads) =
            Self::fetch_absences_by_semester_and_workload_from_minhas_notas(client, portal_html)
                .await;
        let mut flat = HashMap::new();
        for ((_, key), abs) in by_sem {
            flat.insert(key, abs);
        }
        (flat, workloads)
    }

    async fn fetch_absences_by_semester_and_workload_from_minhas_notas(
        client: &reqwest::Client,
        portal_html: &str,
    ) -> (AbsencesBySemesterMap, HashMap<String, u32>) {
        let (vs, id_val) = Self::extract_portal_viewstate_and_id(portal_html);

        let jscook_re = Regex::new(
            r#"(menu_form_menu_discente_discente_menu:A\]#\{[^}]*(?:consultarNotas|relatorioNotasAluno[^}]*gerarRelatorio|gerarRelatorio)[^}]*\})"#,
        );
        let action = jscook_re
            .ok()
            .and_then(|re| re.captures(portal_html))
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string())
            .unwrap_or_else(|| {
                "menu_form_menu_discente_discente_menu:A]#{ relatorioNotasAluno.gerarRelatorio }"
                    .to_string()
            });

        let mut form_data = HashMap::new();
        form_data.insert(
            "menu:form_menu_discente",
            "menu:form_menu_discente".to_string(),
        );
        if !id_val.is_empty() {
            form_data.insert("id", id_val);
        }
        form_data.insert("jscook_action", action.clone());
        form_data.insert("javax.faces.ViewState", vs.clone());

        log::info!("[SigaaClient] Submetendo requisição para Consultar Minhas Notas...");
        let mut map = HashMap::new();
        let mut workloads = HashMap::new();
        let mut portal_blocked = false;

        if let Ok(res_notas) = client
            .post(DISCENTE_URL)
            .header(REFERER, DISCENTE_URL)
            .form(&form_data)
            .send()
            .await
        {
            if let Ok(notas_bytes) = res_notas.bytes().await {
                let notas_html = crate::sigaa_documents::decode_sigaa_html_bytes(&notas_bytes);
                if let Some(portal_msg) = Self::extract_sigaa_portal_errors(&notas_html) {
                    log::info!(
                        "[SigaaClient] Minhas Notas indisponível no SIGAA (sem retry): {}",
                        portal_msg
                    );
                    portal_blocked = true;
                } else {
                    (map, workloads) = Self::parse_minhas_notas_by_semester_html(&notas_html);
                }
            }
        }

        if map.is_empty() && !portal_blocked {
            let alt_action = if action.contains(' ') {
                action.replace(' ', "")
            } else {
                "menu_form_menu_discente_discente_menu:A]#{ relatorioNotasAluno.gerarRelatorio }"
                    .to_string()
            };
            form_data.insert("jscook_action", alt_action);
            if let Ok(res_notas2) = client
                .post(DISCENTE_URL)
                .header(REFERER, DISCENTE_URL)
                .form(&form_data)
                .send()
                .await
            {
                if let Ok(notas_bytes) = res_notas2.bytes().await {
                    let notas_html = crate::sigaa_documents::decode_sigaa_html_bytes(&notas_bytes);
                    (map, workloads) = Self::parse_minhas_notas_by_semester_html(&notas_html);
                }
            }
        }

        log::info!(
            "[SigaaClient] Minhas Notas retornou {} registros de faltas e {} com CH mapeadas.",
            map.len(),
            workloads.len()
        );
        (map, workloads)
    }

    /// Extrai de forma resiliente o `javax.faces.ViewState` e o `id` (idDiscente) do HTML do Portal Discente.
    pub fn extract_portal_viewstate_and_id(portal_html: &str) -> (String, String) {
        let vs_re = Regex::new(
            r#"(?:(?:id|name)="javax\.faces\.ViewState"[^>]*value="([^"]+)"|value="([^"]+)"[^>]*(?:id|name)="javax\.faces\.ViewState")"#,
        );
        let vs = vs_re
            .ok()
            .and_then(|re| re.captures(portal_html))
            .and_then(|c| c.get(1).or_else(|| c.get(2)))
            .map(|m| m.as_str().to_string())
            .unwrap_or_else(|| "j_id1".to_string());

        let id_re = Regex::new(
            r#"(?:name="id"[^>]*value="([^"]+)"|value="([^"]+)"[^>]*name="id"|<input[^>]*id="id"[^>]*value="([^"]+)")"#,
        );
        let mut id_val = id_re
            .ok()
            .and_then(|re| re.captures(portal_html))
            .and_then(|c| c.get(1).or_else(|| c.get(2)).or_else(|| c.get(3)))
            .map(|m| m.as_str().to_string())
            .unwrap_or_default();

        if id_val.is_empty() {
            if let Ok(discente_id_re) = Regex::new(r#"(?:id_discente|idDiscente)=(\d+)"#) {
                if let Some(c) = discente_id_re.captures(portal_html) {
                    if let Some(m) = c.get(1) {
                        id_val = m.as_str().to_string();
                    }
                }
            }
        }

        (vs, id_val)
    }

    /// Extrai o valor de um atributo HTML específico de uma string de atributos.
    pub fn extract_attribute_value(attrs: &str, attr_name: &str) -> Option<String> {
        let pattern = format!(
            r#"(?i)\b{}\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+))"#,
            regex::escape(attr_name)
        );
        let Ok(re) = Regex::new(&pattern) else {
            return None;
        };
        let cap = re.captures(attrs)?;
        cap.get(1)
            .or_else(|| cap.get(2))
            .or_else(|| cap.get(3))
            .map(|m| m.as_str().to_string())
    }

    /// Retorna ao Portal Discente a partir de qualquer submódulo (AVA, Minhas Notas, etc.),
    /// redefinindo o módulo ativo e obtendo um novo HTML com formulário e ViewState atualizados.
    pub async fn reload_portal_discente(client: &reqwest::Client) -> Result<String, String> {
        // 1. Tenta verPortalDiscente.do com diferentes referers (ação do Struts que faz o switch de módulo e redireciona para discente.jsf)
        for referer in &[
            "https://sigaa.unb.br/sigaa/ava/FrequenciaAluno/mapa.jsf",
            "https://sigaa.unb.br/sigaa/ava/index.jsf",
            DISCENTE_URL,
        ] {
            if let Ok(res_do) = client
                .get("https://sigaa.unb.br/sigaa/verPortalDiscente.do")
                .header(REFERER, *referer)
                .send()
                .await
            {
                if let Ok(html) = res_do.text().await {
                    let h_low = html.to_lowercase();
                    if h_low.contains("form_acessarturmavirtual")
                        || h_low.contains("portaldiscente")
                        || h_low.contains("turmas-portal")
                        || h_low.contains("linha_")
                    {
                        return Ok(html);
                    }
                }
            }
        }

        // 2. Fallback: requisição direta ao portal discente
        for url in &[
            DISCENTE_URL,
            "https://sigaa.unb.br/sigaa/portais/discente/discente.jsf",
            "https://sigaa.unb.br/sigaa/discente.jsf",
        ] {
            if let Ok(res_jsf) = client.get(*url).header(REFERER, DISCENTE_URL).send().await {
                if let Ok(html) = res_jsf.text().await {
                    let h_low = html.to_lowercase();
                    if h_low.contains("form_acessarturmavirtual")
                        || h_low.contains("portaldiscente")
                        || h_low.contains("turmas-portal")
                        || h_low.contains("linha_")
                    {
                        return Ok(html);
                    }
                }
            }
        }

        Err("Não foi possível recarregar o portal discente com formulário de turmas".to_string())
    }

    /// Extrai os parâmetros do item de menu "Frequência" da barra lateral do AVA
    pub fn extract_frequencia_menu_item(
        ava_html: &str,
    ) -> Option<(String, String, HashMap<String, String>)> {
        let clean = decode_html_entities(ava_html);

        let vs_re = Regex::new(r#"(?:id|name)="javax\.faces\.ViewState"[^>]*value="([^"]+)""#)
            .or_else(|_| {
                Regex::new(r#"value="([^"]+)"[^>]*(?:id|name)="javax\.faces\.ViewState""#)
            });
        let vs = vs_re
            .ok()
            .and_then(|re| re.captures(ava_html))
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string())
            .unwrap_or_else(|| "j_id1".to_string());

        let onclick_re =
            Regex::new(r#"(?i)onclick=(?:"([^"]*jsfcljs[^"]*)"|'([^']*jsfcljs[^']*)')"#).ok()?;
        let form_id_re = Regex::new(r#"jsfcljs\((?:document\.getElementById\(['"]([^'"]+)['"]\)|document\.forms\['([^']+)']|'([^']+)'|([^,)]+)),"#).ok()?;

        // Estratégia 1: Procura pela palavra "frequência" / "frequencia" (ex: <div class="itemMenu">Frequência</div>)
        // e pega o onclick mais próximo imediatamente anterior no HTML
        let freq_re = Regex::new(r#"(?i)frequ[êe]ncia"#).ok()?;
        for m in freq_re.find_iter(&clean) {
            let idx = m.start();
            let start = idx.saturating_sub(400);
            let window = &clean[start..idx];

            if let Some(cap) = onclick_re.captures_iter(window).last() {
                let onclick = cap
                    .get(1)
                    .or_else(|| cap.get(2))
                    .map(|c| c.as_str())
                    .unwrap_or("");
                let params = Self::extract_jsf_params_from_onclick(onclick);
                if !params.is_empty() {
                    let form_id = form_id_re
                        .captures(onclick)
                        .and_then(|c| {
                            c.get(1)
                                .or_else(|| c.get(2))
                                .or_else(|| c.get(3))
                                .or_else(|| c.get(4))
                        })
                        .map(|c| c.as_str().trim().to_string())
                        .unwrap_or_else(|| "formMenu".to_string());

                    let action_url = Self::extract_form_action_url(ava_html, &form_id);

                    let mut form_data = HashMap::new();
                    form_data.insert(form_id.clone(), form_id.clone());
                    form_data.insert("javax.faces.ViewState".to_string(), vs.clone());
                    for (k, v) in params {
                        form_data.insert(k, v);
                    }

                    return Some((form_id, action_url, form_data));
                }
            }
        }

        // Estratégia 2: Procura por tag com atributo title="Frequência"
        let title_re =
            Regex::new(r#"(?is)<[^>]*?title=["'][^"']*frequ[êe]ncia[^"']*["'][^>]*>"#).ok()?;
        for m in title_re.find_iter(&clean) {
            let tag_snippet = m.as_str();
            if let Some(cap) = onclick_re.captures(tag_snippet) {
                let onclick = cap
                    .get(1)
                    .or_else(|| cap.get(2))
                    .map(|c| c.as_str())
                    .unwrap_or("");
                let params = Self::extract_jsf_params_from_onclick(onclick);
                if !params.is_empty() {
                    let form_id = form_id_re
                        .captures(onclick)
                        .and_then(|c| {
                            c.get(1)
                                .or_else(|| c.get(2))
                                .or_else(|| c.get(3))
                                .or_else(|| c.get(4))
                        })
                        .map(|c| c.as_str().trim().to_string())
                        .unwrap_or_else(|| "formMenu".to_string());

                    let action_url = Self::extract_form_action_url(ava_html, &form_id);

                    let mut form_data = HashMap::new();
                    form_data.insert(form_id.clone(), form_id.clone());
                    form_data.insert("javax.faces.ViewState".to_string(), vs.clone());
                    for (k, v) in params {
                        form_data.insert(k, v);
                    }

                    return Some((form_id, action_url, form_data));
                }
            }
        }

        // Estratégia 3: JSCookMenu no script
        let jscook_re = Regex::new(
            r#"(formMenu[^"']*A\]#\{[^}]*(?:frequencia|mapaFrequencia|Frequencia)[^}]*\})"#,
        )
        .ok()?;
        if let Some(cap) = jscook_re.captures(ava_html) {
            if let Some(action) = cap.get(1) {
                let mut form_data = HashMap::new();
                form_data.insert("formMenu".to_string(), "formMenu".to_string());
                form_data.insert("jscook_action".to_string(), action.as_str().to_string());
                form_data.insert("javax.faces.ViewState".to_string(), vs);
                return Some((
                    "formMenu".to_string(),
                    "https://sigaa.unb.br/sigaa/ava/index.jsf".to_string(),
                    form_data,
                ));
            }
        }

        None
    }

    /// Executa o fluxo oficial do SIGAA na Turma Virtual:
    /// na barra lateral (menu), clica em "Estudantes > Frequência" para inicializar o backing bean
    /// da disciplina e carregar o mapa de frequência oficial.
    pub async fn navigate_to_frequencia_from_ava(
        client: &reqwest::Client,
        ava_html: &str,
        current_ava_url: &str,
    ) -> Option<String> {
        // 1. Tenta acionar o item Estudantes > Frequência via POST
        if let Some((form_id, action_url, form_data)) = Self::extract_frequencia_menu_item(ava_html)
        {
            log::info!(
                "[SigaaClient] Clicando no item Estudantes > Frequência via form '{}'...",
                form_id
            );
            if let Ok(res) = client
                .post(&action_url)
                .header(REFERER, current_ava_url)
                .form(&form_data)
                .send()
                .await
            {
                if let Ok(html) = res.text().await {
                    let h_low = decode_html_entities(&html).to_lowercase();
                    if h_low.contains("mapa de frequ")
                        || h_low.contains("presenças registradas")
                        || h_low.contains("presencas registradas")
                    {
                        return Some(html);
                    }
                }
            }

            // Após post do menu, o backing bean da frequência é inicializado no servidor.
            // Acessa MAPA_FREQUENCIA_URL para obter a visualização completa
            log::info!("[SigaaClient] Acessando MAPA_FREQUENCIA_URL após acionamento do menu...");
            if let Ok(res_map) = client
                .get(MAPA_FREQUENCIA_URL)
                .header(REFERER, &action_url)
                .send()
                .await
            {
                if let Ok(html) = res_map.text().await {
                    let h_low = decode_html_entities(&html).to_lowercase();
                    if h_low.contains("mapa de frequ")
                        || h_low.contains("presenças registradas")
                        || h_low.contains("presencas registradas")
                    {
                        return Some(html);
                    }
                }
            }
        }

        // 2. Acesso direto ao MAPA_FREQUENCIA_URL (com a turma ativa na sessão)
        log::info!("[SigaaClient] Acessando MAPA_FREQUENCIA_URL diretamente...");
        if let Ok(res) = client
            .get(MAPA_FREQUENCIA_URL)
            .header(REFERER, current_ava_url)
            .send()
            .await
        {
            if let Ok(html) = res.text().await {
                let h_low = decode_html_entities(&html).to_lowercase();
                if h_low.contains("mapa de frequ")
                    || h_low.contains("presenças registradas")
                    || h_low.contains("presencas registradas")
                {
                    return Some(html);
                }
            }
        }

        None
    }

    /// Extrai os parâmetros do item de menu "Notícias" da barra lateral do AVA
    pub fn extract_noticias_menu_item(
        ava_html: &str,
    ) -> Option<(String, String, HashMap<String, String>)> {
        let clean = decode_html_entities(ava_html);

        let vs_re = Regex::new(r#"(?:id|name)="javax\.faces\.ViewState"[^>]*value="([^"]+)""#)
            .or_else(|_| {
                Regex::new(r#"value="([^"]+)"[^>]*(?:id|name)="javax\.faces\.ViewState""#)
            });
        let vs = vs_re
            .ok()
            .and_then(|re| re.captures(ava_html))
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string())
            .unwrap_or_else(|| "j_id1".to_string());

        let onclick_re =
            Regex::new(r#"(?i)onclick=(?:"([^"]*jsfcljs[^"]*)"|'([^']*jsfcljs[^']*)')"#).ok()?;
        let form_id_re = Regex::new(r#"jsfcljs\((?:document\.getElementById\(['"]([^'"]+)['"]\)|document\.forms\['([^']+)']|'([^']+)'|([^,)]+)),"#).ok()?;

        // Estratégia 1: item de menu com texto "Notícias" (ex: <div class="itemMenu">Notícias</div>)
        let menu_re = Regex::new(r#"(?i)>\s*not[íi]cias\s*<"#).ok()?;
        for m in menu_re.find_iter(&clean) {
            let idx = m.start();
            let start = idx.saturating_sub(450);
            let window = &clean[start..idx];

            if let Some(cap) = onclick_re.captures_iter(window).last() {
                let onclick = cap
                    .get(1)
                    .or_else(|| cap.get(2))
                    .map(|c| c.as_str())
                    .unwrap_or("");
                let params = Self::extract_jsf_params_from_onclick(onclick);
                if !params.is_empty() {
                    let form_id = form_id_re
                        .captures(onclick)
                        .and_then(|c| {
                            c.get(1)
                                .or_else(|| c.get(2))
                                .or_else(|| c.get(3))
                                .or_else(|| c.get(4))
                        })
                        .map(|c| c.as_str().trim().to_string())
                        .unwrap_or_else(|| "formMenu".to_string());

                    let action_url = Self::extract_form_action_url(ava_html, &form_id);

                    let mut form_data = HashMap::new();
                    form_data.insert(form_id.clone(), form_id.clone());
                    form_data.insert("javax.faces.ViewState".to_string(), vs.clone());
                    for (k, v) in params {
                        form_data.insert(k, v);
                    }

                    return Some((form_id, action_url, form_data));
                }
            }
        }

        // Estratégia 2: atributo title="Notícias"
        let title_re =
            Regex::new(r#"(?is)<[^>]*?title=["'][^"']*not[íi]cias[^"']*["'][^>]*>"#).ok()?;
        for m in title_re.find_iter(&clean) {
            let tag_snippet = m.as_str();
            if let Some(cap) = onclick_re.captures(tag_snippet) {
                let onclick = cap
                    .get(1)
                    .or_else(|| cap.get(2))
                    .map(|c| c.as_str())
                    .unwrap_or("");
                let params = Self::extract_jsf_params_from_onclick(onclick);
                if !params.is_empty() {
                    let form_id = form_id_re
                        .captures(onclick)
                        .and_then(|c| {
                            c.get(1)
                                .or_else(|| c.get(2))
                                .or_else(|| c.get(3))
                                .or_else(|| c.get(4))
                        })
                        .map(|c| c.as_str().trim().to_string())
                        .unwrap_or_else(|| "formMenu".to_string());

                    let action_url = Self::extract_form_action_url(ava_html, &form_id);

                    let mut form_data = HashMap::new();
                    form_data.insert(form_id.clone(), form_id.clone());
                    form_data.insert("javax.faces.ViewState".to_string(), vs.clone());
                    for (k, v) in params {
                        form_data.insert(k, v);
                    }

                    return Some((form_id, action_url, form_data));
                }
            }
        }

        // Estratégia 3: JSCookMenu no script
        let jscook_re = Regex::new(
            r#"(formMenu[^"']*A\]#\{[^}]*(?:noticiaTurma|NoticiaTurma|listarNoticias)[^}]*\})"#,
        )
        .ok()?;
        if let Some(cap) = jscook_re.captures(ava_html) {
            if let Some(action) = cap.get(1) {
                let mut form_data = HashMap::new();
                form_data.insert("formMenu".to_string(), "formMenu".to_string());
                form_data.insert("jscook_action".to_string(), action.as_str().to_string());
                form_data.insert("javax.faces.ViewState".to_string(), vs);
                return Some((
                    "formMenu".to_string(),
                    "https://sigaa.unb.br/sigaa/ava/index.jsf".to_string(),
                    form_data,
                ));
            }
        }

        None
    }

    /// Navega pela barra lateral do AVA até "Turma > Notícias" (`/sigaa/ava/NoticiaTurma/listar.jsf`).
    pub async fn navigate_to_noticias_from_ava(
        client: &reqwest::Client,
        ava_html: &str,
        current_ava_url: &str,
    ) -> Option<String> {
        if let Some((form_id, action_url, form_data)) = Self::extract_noticias_menu_item(ava_html) {
            log::info!(
                "[SigaaClient] Clicando no item Turma > Notícias via form '{}'...",
                form_id
            );
            if let Ok(res) = client
                .post(&action_url)
                .header(REFERER, current_ava_url)
                .form(&form_data)
                .send()
                .await
            {
                if let Ok(html) = res.text().await {
                    let low = decode_html_entities(&html).to_lowercase();
                    if low.contains("notícia") || low.contains("noticia") {
                        return Some(html);
                    }
                }
            }
        }

        if let Ok(res) = client
            .get(NOTICIAS_TURMA_URL)
            .header(REFERER, current_ava_url)
            .send()
            .await
        {
            if let Ok(html) = res.text().await {
                let low = decode_html_entities(&html).to_lowercase();
                if low.contains("notícia") || low.contains("noticia") {
                    return Some(html);
                }
            }
        }

        None
    }

    /// Acessa a Turma Virtual e captura as faltas do aluno diretamente em
    /// https://sigaa.unb.br/sigaa/ava/FrequenciaAluno/mapa.jsf
    pub async fn fetch_course_absences_from_ava(
        client: &reqwest::Client,
        turma_id: &str,
        course_name: &str,
        portal_html: &str,
    ) -> Option<u32> {
        let (abs, _, _, _) =
            Self::fetch_course_ava_data(client, turma_id, course_name, portal_html).await;
        abs
    }

    /// Extrai os parâmetros do item de menu "Plano de Ensino" da barra lateral do AVA.
    pub fn extract_plano_ensino_menu_item(
        ava_html: &str,
    ) -> Option<(String, String, HashMap<String, String>)> {
        let clean = decode_html_entities(ava_html);

        let vs_re = Regex::new(r#"(?:id|name)="javax\.faces\.ViewState"[^>]*value="([^"]+)""#)
            .or_else(|_| {
                Regex::new(r#"value="([^"]+)"[^>]*(?:id|name)="javax\.faces\.ViewState""#)
            });
        let vs = vs_re
            .ok()
            .and_then(|re| re.captures(ava_html))
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string())
            .unwrap_or_else(|| "j_id1".to_string());

        let onclick_re =
            Regex::new(r#"(?i)onclick=(?:"([^"]*jsfcljs[^"]*)"|'([^']*jsfcljs[^']*)')"#).ok()?;
        let form_id_re = Regex::new(
            r#"jsfcljs\((?:document\.getElementById\(['"]([^'"]+)['"]\)|document\.forms\['([^']+)']|'([^']+)'|([^,)]+)),"#,
        )
        .ok()?;

        // Estratégia 1: item de menu com texto "Plano de Ensino" (ex: <div class="itemMenu">Plano de Ensino</div>)
        let menu_re = Regex::new(r#"(?i)>\s*plano\s+de\s+ensino\s*<"#).ok()?;
        for m in menu_re.find_iter(&clean) {
            let idx = m.start();
            let start = idx.saturating_sub(450);
            let window = &clean[start..idx];

            if let Some(cap) = onclick_re.captures_iter(window).last() {
                let onclick = cap
                    .get(1)
                    .or_else(|| cap.get(2))
                    .map(|c| c.as_str())
                    .unwrap_or("");
                let params = Self::extract_jsf_params_from_onclick(onclick);
                if !params.is_empty() {
                    let form_id = form_id_re
                        .captures(onclick)
                        .and_then(|c| {
                            c.get(1)
                                .or_else(|| c.get(2))
                                .or_else(|| c.get(3))
                                .or_else(|| c.get(4))
                        })
                        .map(|c| c.as_str().trim().to_string())
                        .unwrap_or_else(|| "formMenu".to_string());

                    let action_url = Self::extract_form_action_url(ava_html, &form_id);

                    let mut form_data = HashMap::new();
                    form_data.insert(form_id.clone(), form_id.clone());
                    form_data.insert("javax.faces.ViewState".to_string(), vs.clone());
                    for (k, v) in params {
                        form_data.insert(k, v);
                    }

                    return Some((form_id, action_url, form_data));
                }
            }
        }

        // Estratégia 2: <a ... onclick="...jsfcljs...">Plano de Ensino</a> via scraper DOM
        {
            use scraper::{Html, Selector};
            let doc = Html::parse_document(&clean);
            if let Ok(a_sel) = Selector::parse("a[onclick]") {
                for a in doc.select(&a_sel) {
                    let text = a
                        .text()
                        .collect::<Vec<_>>()
                        .join(" ")
                        .split_whitespace()
                        .collect::<Vec<_>>()
                        .join(" ")
                        .to_lowercase();
                    if text == "plano de ensino" {
                        if let Some(onclick) = a.value().attr("onclick") {
                            let params = Self::extract_jsf_params_from_onclick(onclick);
                            if !params.is_empty() {
                                let form_id = form_id_re
                                    .captures(onclick)
                                    .and_then(|c| {
                                        c.get(1)
                                            .or_else(|| c.get(2))
                                            .or_else(|| c.get(3))
                                            .or_else(|| c.get(4))
                                    })
                                    .map(|c| c.as_str().trim().to_string())
                                    .unwrap_or_else(|| "formMenu".to_string());

                                let action_url = Self::extract_form_action_url(ava_html, &form_id);
                                let mut form_data = HashMap::new();
                                form_data.insert(form_id.clone(), form_id.clone());
                                form_data.insert("javax.faces.ViewState".to_string(), vs.clone());
                                for (k, v) in params {
                                    form_data.insert(k, v);
                                }
                                return Some((form_id, action_url, form_data));
                            }
                        }
                    }
                }
            }
        }

        // Estratégia 3: JSCookMenu no script
        let jscook_re =
            Regex::new(r#"(formMenu[^"']*A\]#\{[^}]*(?:planoEnsino|PlanoEnsino)[^}]*\})"#).ok()?;
        if let Some(cap) = jscook_re.captures(ava_html) {
            if let Some(action) = cap.get(1) {
                let mut form_data = HashMap::new();
                form_data.insert("formMenu".to_string(), "formMenu".to_string());
                form_data.insert("jscook_action".to_string(), action.as_str().to_string());
                form_data.insert("javax.faces.ViewState".to_string(), vs);
                return Some(("formMenu".to_string(), AVA_INDEX_URL.to_string(), form_data));
            }
        }

        None
    }

    /// Navega no AVA da Turma Virtual para a tela de "Plano de Ensino".
    pub async fn navigate_to_plano_ensino_from_ava(
        client: &reqwest::Client,
        ava_html: &str,
        current_ava_url: &str,
    ) -> Option<String> {
        // Se o HTML atual já possui o item de menu "Plano de Ensino", faz apenas 1 POST.
        // Evita roundtrips extras de fallback por disciplina quando o servidor já respondeu.
        if let Some((form_id, action_url, form_data)) =
            Self::extract_plano_ensino_menu_item(ava_html)
        {
            log::info!(
                "[SigaaClient] Clicando no item 'Plano de Ensino' via form '{}'...",
                form_id
            );
            if let Ok(res) = client
                .post(&action_url)
                .header(REFERER, current_ava_url)
                .form(&form_data)
                .send()
                .await
            {
                return res.text().await.ok();
            }
            return None;
        }

        // Fallback apenas quando a página atual não contém o menu lateral do AVA.
        if let Ok(res_idx) = client
            .get(AVA_INDEX_URL)
            .header(REFERER, current_ava_url)
            .send()
            .await
        {
            if let Ok(idx_html) = res_idx.text().await {
                if let Some((form_id, action_url, form_data)) =
                    Self::extract_plano_ensino_menu_item(&idx_html)
                {
                    log::info!(
                        "[SigaaClient] Clicando no item 'Plano de Ensino' (via ava/index.jsf) via form '{}'...",
                        form_id
                    );
                    if let Ok(res) = client
                        .post(&action_url)
                        .header(REFERER, AVA_INDEX_URL)
                        .form(&form_data)
                        .send()
                        .await
                    {
                        return res.text().await.ok();
                    }
                }
            }
        }

        None
    }

    /// Extrai documentos (arquivos anexados nos tópicos de aula) da página principal da Turma Virtual (`#formAva`).
    pub fn parse_course_documents_html(ava_html: &str, turma_id: &str) -> Vec<CourseDocument> {
        use scraper::{Html, Selector};

        let doc = Html::parse_document(ava_html);
        let Ok(form_sel) = Selector::parse("form#formAva") else {
            return Vec::new();
        };
        let Some(form) = doc.select(&form_sel).next() else {
            return Vec::new();
        };

        let Ok(topic_sel) = Selector::parse(".topico-aula") else {
            return Vec::new();
        };
        let Ok(title_sel) = Selector::parse(".titulo") else {
            return Vec::new();
        };
        let Ok(item_sel) = Selector::parse(".item") else {
            return Vec::new();
        };
        let Ok(a_sel) = Selector::parse("a") else {
            return Vec::new();
        };
        let Ok(desc_sel) = Selector::parse(".descricao-item") else {
            return Vec::new();
        };
        let topic_dates_re =
            Regex::new(r"^(.*?)\s*\((\d{2}/\d{2}/\d{4}(?:\s*-\s*\d{2}/\d{2}/\d{4})?)\)\s*$").ok();

        let clean_ws = |raw: String| -> String {
            decode_html_entities(&raw)
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
        };

        let mut documents = Vec::new();
        let mut seen_keys: HashMap<String, usize> = HashMap::new();

        for topic in form.select(&topic_sel) {
            let raw_heading = topic
                .select(&title_sel)
                .next()
                .map(|el| clean_ws(el.text().collect::<Vec<_>>().join(" ")))
                .unwrap_or_default();

            let (topic_title, topic_period) = if let Some(cap) = topic_dates_re
                .as_ref()
                .and_then(|re| re.captures(&raw_heading))
            {
                let t = cap
                    .get(1)
                    .map(|m| m.as_str().trim().to_string())
                    .unwrap_or_default();
                let p = cap
                    .get(2)
                    .map(|m| m.as_str().trim().to_string())
                    .unwrap_or_default();
                ((!t.is_empty()).then_some(t), (!p.is_empty()).then_some(p))
            } else {
                (
                    (!raw_heading.is_empty()).then_some(raw_heading.clone()),
                    None,
                )
            };

            for item in topic.select(&item_sel) {
                let Some(anchor) = item.select(&a_sel).next() else {
                    continue;
                };

                // Links externos não são arquivos hospedados no SIGAA
                if let Some(href) = anchor.value().attr("href") {
                    let href_trim = href.trim();
                    if href_trim.starts_with("http://") || href_trim.starts_with("https://") {
                        continue;
                    }
                }

                // Links de ação (ex.: enviar tarefa) trazem `id` próprio no <a>
                if anchor
                    .value()
                    .attr("id")
                    .is_some_and(|id_attr| !id_attr.trim().is_empty())
                {
                    continue;
                }

                let Some(onclick) = anchor.value().attr("onclick") else {
                    continue;
                };
                if !onclick.contains("jsfcljs") {
                    continue;
                }
                let jsf_params = Self::extract_jsf_params_from_onclick(onclick);
                if jsf_params.is_empty() {
                    continue;
                }

                let title = clean_ws(anchor.text().collect::<Vec<_>>().join(" "));
                if title.is_empty() {
                    continue;
                }

                let sigaa_id = jsf_params
                    .get("id")
                    .map(|v| v.trim().to_string())
                    .filter(|v| !v.is_empty());

                let description = item
                    .select(&desc_sel)
                    .next()
                    .map(|el| clean_ws(el.text().collect::<Vec<_>>().join(" ")))
                    .filter(|s| !s.is_empty());

                let base_key = format!(
                    "{}:{}:{}",
                    turma_id,
                    topic_title.as_deref().unwrap_or(""),
                    sigaa_id.as_deref().unwrap_or(&title)
                );
                let occ = seen_keys.entry(base_key.clone()).or_insert(0);
                let suffix = if *occ == 0 {
                    String::new()
                } else {
                    format!("#{}", *occ)
                };
                *occ += 1;

                documents.push(CourseDocument {
                    id: format!("sigaa-doc:{}{}", base_key, suffix),
                    sigaa_id,
                    title,
                    description,
                    topic_title: topic_title.clone(),
                    topic_period: topic_period.clone(),
                    turma_id: turma_id.to_string(),
                });
            }
        }

        documents
    }

    fn percent_decode_utf8(input: &str) -> String {
        let mut bytes = Vec::with_capacity(input.len());
        let raw = input.as_bytes();
        let mut i = 0;
        while i < raw.len() {
            if raw[i] == b'%' && i + 2 < raw.len() {
                if let (Some(hi), Some(lo)) = (
                    (raw[i + 1] as char).to_digit(16),
                    (raw[i + 2] as char).to_digit(16),
                ) {
                    bytes.push(((hi << 4) | lo) as u8);
                    i += 3;
                    continue;
                }
            }
            bytes.push(raw[i]);
            i += 1;
        }
        String::from_utf8(bytes).unwrap_or_else(|_| input.to_string())
    }

    fn infer_filename_from_response(headers: &HeaderMap, fallback_title: &str) -> (String, String) {
        let mime_type = headers
            .get(CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.split(';').next())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "application/octet-stream".to_string());

        let mut extracted_name: Option<String> = None;
        if let Some(cd) = headers
            .get("content-disposition")
            .and_then(|v| v.to_str().ok())
        {
            if let Some(cap) = Regex::new(r#"(?i)filename\*=(?:UTF-8''|utf-8'')?([^;\r\n]+)"#)
                .ok()
                .and_then(|re| re.captures(cd))
            {
                let raw = cap.get(1).unwrap().as_str().trim().trim_matches('"');
                if !raw.is_empty() {
                    extracted_name = Some(Self::percent_decode_utf8(raw));
                }
            } else if let Some(cap) = Regex::new(r#"(?i)filename="?([^";\r\n]+)"?"#)
                .ok()
                .and_then(|re| re.captures(cd))
            {
                let raw = cap.get(1).unwrap().as_str().trim();
                if !raw.is_empty() {
                    extracted_name = Some(raw.to_string());
                }
            }
        }

        let mut filename = extracted_name
            .unwrap_or_else(|| fallback_title.trim().to_string())
            .replace(['\\', '/'], "_");
        filename = filename
            .chars()
            .filter(|c| !c.is_control() && !matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
            .collect::<String>()
            .trim()
            .to_string();

        if filename.is_empty() {
            filename = "documento".to_string();
        }

        // Garante extensão se o título não trouxer uma
        if !filename.contains('.') {
            let ext = match mime_type.as_str() {
                "application/pdf" => Some("pdf"),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document" => {
                    Some("docx")
                }
                "application/msword" => Some("doc"),
                "application/vnd.openxmlformats-officedocument.presentationml.presentation" => {
                    Some("pptx")
                }
                "application/vnd.ms-powerpoint" => Some("ppt"),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" => Some("xlsx"),
                "application/vnd.ms-excel" => Some("xls"),
                "application/zip" => Some("zip"),
                "text/plain" => Some("txt"),
                "image/png" => Some("png"),
                "image/jpeg" => Some("jpg"),
                _ => None,
            };
            if let Some(ext) = ext {
                filename = format!("{filename}.{ext}");
            }
        }

        (filename, mime_type)
    }

    /// Baixa sob demanda um documento (arquivo de tópico de aula) da Turma Virtual do SIGAA.
    #[allow(clippy::too_many_arguments)]
    pub async fn download_course_document<F: Fn(&str, u8)>(
        &self,
        matricula: &str,
        senha: &str,
        turma_id: &str,
        course_name: &str,
        sigaa_id: Option<&str>,
        title: &str,
        on_progress: F,
    ) -> Result<CourseDocumentDownloadDto, String> {
        use base64::Engine as _;
        use scraper::{Html, Selector};

        on_progress("Conectando ao SIGAA...", 25);
        let (client, portal_html, _) = self.get_authenticated_portal(matricula, senha).await?;
        let (_form_id, target_url, form_data) =
            Self::extract_course_access_form_params_full(&portal_html, turma_id, course_name);

        on_progress("Acessando turma virtual...", 50);
        let ava_res = client
            .post(&target_url)
            .header(REFERER, DISCENTE_URL)
            .form(&form_data)
            .send()
            .await
            .map_err(|e| format!("Falha ao acessar a turma no SIGAA: {e}"))?;

        let ava_url = ava_res.url().to_string();
        let ava_html = ava_res
            .text()
            .await
            .map_err(|e| format!("Falha ao ler página da turma no SIGAA: {e}"))?;

        let (post_action, mut post_params) = {
            let doc = Html::parse_document(&ava_html);
            let form_sel = Selector::parse("form#formAva").map_err(|e| e.to_string())?;
            let form = doc.select(&form_sel).next().ok_or_else(|| {
                "Página principal da turma (#formAva) não encontrada.".to_string()
            })?;

            let action_attr = form
                .value()
                .attr("action")
                .unwrap_or("/sigaa/ava/index.jsf");
            let post_url = if action_attr.starts_with("http") {
                action_attr.to_string()
            } else if action_attr.starts_with('/') {
                format!("https://sigaa.unb.br{}", action_attr)
            } else {
                AVA_INDEX_URL.to_string()
            };

            let mut inputs: HashMap<String, String> = HashMap::new();
            if let Ok(input_sel) = Selector::parse("input") {
                for input in form.select(&input_sel) {
                    if let Some(name) = input.value().attr("name") {
                        let input_type = input.value().attr("type").unwrap_or("").to_lowercase();
                        if matches!(input_type.as_str(), "submit" | "button" | "image" | "reset") {
                            continue;
                        }
                        let val = input.value().attr("value").unwrap_or("");
                        inputs.insert(name.to_string(), val.to_string());
                    }
                }
            }

            let item_sel = Selector::parse(".item a").map_err(|e| e.to_string())?;
            let clean_target_title = title.split_whitespace().collect::<Vec<_>>().join(" ");
            let mut matched_jsf: Option<HashMap<String, String>> = None;

            for anchor in form.select(&item_sel) {
                if anchor
                    .value()
                    .attr("id")
                    .is_some_and(|id_attr| !id_attr.trim().is_empty())
                {
                    continue;
                }
                let Some(onclick) = anchor.value().attr("onclick") else {
                    continue;
                };
                if !onclick.contains("jsfcljs") {
                    continue;
                }
                let jsf = Self::extract_jsf_params_from_onclick(onclick);
                if jsf.is_empty() {
                    continue;
                }
                let anchor_title =
                    decode_html_entities(&anchor.text().collect::<Vec<_>>().join(" "))
                        .split_whitespace()
                        .collect::<Vec<_>>()
                        .join(" ");

                let id_matches = sigaa_id
                    .filter(|s| !s.trim().is_empty())
                    .is_some_and(|wanted| jsf.get("id").map(|v| v.trim()) == Some(wanted.trim()));

                if id_matches
                    || (!clean_target_title.is_empty() && anchor_title == clean_target_title)
                {
                    matched_jsf = Some(jsf);
                    break;
                }
            }

            let jsf = matched_jsf.ok_or_else(|| {
                "Arquivo não encontrado na Turma Virtual. Sincronize a disciplina novamente."
                    .to_string()
            })?;

            for (k, v) in jsf {
                inputs.insert(k, v);
            }
            (post_url, inputs)
        };

        // Garante que formAva=formAva esteja presente
        post_params
            .entry("formAva".to_string())
            .or_insert_with(|| "formAva".to_string());

        on_progress("Baixando arquivo...", 75);
        let file_res = client
            .post(&post_action)
            .header(REFERER, &ava_url)
            .form(&post_params)
            .send()
            .await
            .map_err(|e| format!("Falha ao baixar o arquivo do SIGAA: {e}"))?;

        if !file_res.status().is_success() {
            return Err(format!(
                "O SIGAA retornou status {} ao baixar o arquivo.",
                file_res.status()
            ));
        }

        let headers = file_res.headers().clone();
        let (filename, mime_type) = Self::infer_filename_from_response(&headers, title);
        let bytes = file_res
            .bytes()
            .await
            .map_err(|e| format!("Falha ao ler conteúdo do arquivo: {e}"))?;

        if bytes.is_empty() {
            return Err("O arquivo retornado pelo SIGAA está vazio.".to_string());
        }

        if mime_type.starts_with("text/html") && !filename.to_lowercase().ends_with(".html") {
            return Err(
                "O SIGAA retornou uma página HTML em vez do arquivo. Tente sincronizar novamente."
                    .to_string(),
            );
        }

        let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
        Ok(CourseDocumentDownloadDto {
            base64: encoded,
            filename,
            mime_type,
        })
    }

    pub async fn download_feed_attachment<F: Fn(&str, u8)>(
        &self,
        req: FeedAttachmentDownloadRequest<'_>,
        on_progress: F,
    ) -> Result<CourseDocumentDownloadDto, String> {
        let matricula = req.matricula;
        let senha = req.senha;
        let turma_id = req.turma_id;
        let course_name = req.course_name;
        let post_title = req.post_title;
        let attachment_name = req.attachment_name;
        let url = req.url;
        use base64::Engine as _;

        on_progress("Conectando ao SIGAA...", 20);
        let (client, portal_html, _) = self.get_authenticated_portal(matricula, senha).await?;

        let mut ava_html = String::new();
        let mut ava_url = AVA_INDEX_URL.to_string();
        if !course_name.trim().is_empty() || !turma_id.trim().is_empty() {
            on_progress("Acessando turma virtual...", 40);
            let (_form_id, target_url, form_data) =
                Self::extract_course_access_form_params_full(&portal_html, turma_id, course_name);
            if let Ok(ava_res) = client
                .post(&target_url)
                .header(REFERER, DISCENTE_URL)
                .form(&form_data)
                .send()
                .await
            {
                ava_url = ava_res.url().to_string();
                ava_html = ava_res.text().await.unwrap_or_default();
            }
        }

        let try_fetch_url = |target: &str| {
            let full = if target.starts_with('/') {
                format!("https://sigaa.unb.br{}", target)
            } else {
                target.to_string()
            };
            full
        };

        let mut candidate_url = url
            .map(str::trim)
            .filter(|u| !u.is_empty())
            .map(try_fetch_url)
            .filter(|u| u.starts_with("https://sigaa.unb.br/"));

        if let Some(ref direct_url) = candidate_url {
            on_progress("Baixando arquivo...", 70);
            if let Ok(file_res) = client
                .get(direct_url)
                .header(REFERER, &ava_url)
                .send()
                .await
            {
                if file_res.status().is_success() {
                    let headers = file_res.headers().clone();
                    let (filename, mime_type) =
                        Self::infer_filename_from_response(&headers, attachment_name);
                    if let Ok(bytes) = file_res.bytes().await {
                        if !bytes.is_empty()
                            && !(mime_type.starts_with("text/html")
                                && !filename.to_lowercase().ends_with(".html"))
                        {
                            let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
                            return Ok(CourseDocumentDownloadDto {
                                base64: encoded,
                                filename,
                                mime_type,
                            });
                        }
                    }
                }
            }
            // Se o link direto falhou/expirou, tenta resolver novamente pela Turma Virtual
            candidate_url = None;
        }

        if candidate_url.is_none() && !ava_html.is_empty() {
            on_progress("Localizando anexo na notícia...", 55);
            if let Some(mut noticias_html) =
                Self::navigate_to_noticias_from_ava(&client, &ava_html, &ava_url).await
            {
                let listed = Self::extract_news_list_from_listar_html(&noticias_html);
                let norm_post = Self::normalize_discipline_name(
                    post_title
                        .trim()
                        .strip_prefix("Nova Notícia:")
                        .or_else(|| post_title.trim().strip_prefix("Nova Noticia:"))
                        .unwrap_or(post_title),
                );
                let norm_att = Self::normalize_discipline_name(attachment_name);

                // Prioriza a notícia cujo título bate com o post; senão verifica as recentes
                let mut ordered_ids: Vec<String> = Vec::new();
                for n in &listed {
                    let norm_n = Self::normalize_discipline_name(&n.title);
                    if !norm_post.is_empty()
                        && (norm_n.contains(&norm_post) || norm_post.contains(&norm_n))
                    {
                        ordered_ids.push(n.news_id.clone());
                    }
                }
                for n in listed.iter().take(6) {
                    if !ordered_ids.contains(&n.news_id) {
                        ordered_ids.push(n.news_id.clone());
                    }
                }

                for (idx, news_id) in ordered_ids.iter().enumerate() {
                    let current_listed = if idx == 0 {
                        listed.clone()
                    } else {
                        Self::extract_news_list_from_listar_html(&noticias_html)
                    };
                    let Some(entry) = current_listed.into_iter().find(|n| &n.news_id == news_id)
                    else {
                        continue;
                    };

                    if let Ok(res) = client
                        .post(&entry.action_url)
                        .header(REFERER, NOTICIAS_TURMA_URL)
                        .form(&entry.form_data)
                        .send()
                        .await
                    {
                        if let Ok(detail_html) = res.text().await {
                            if let Some(detail) = Self::extract_news_detail_from_html(&detail_html)
                            {
                                if let Some(att) = detail.attachments.iter().find(|a| {
                                    let norm_a = Self::normalize_discipline_name(&a.name);
                                    a.url.is_some()
                                        && (norm_a == norm_att
                                            || norm_a.contains(&norm_att)
                                            || norm_att.contains(&norm_a))
                                }) {
                                    candidate_url = att.url.clone();
                                    break;
                                }
                            }
                            if idx + 1 < ordered_ids.len() {
                                if let Some(refreshed) = Self::navigate_to_noticias_from_ava(
                                    &client,
                                    &detail_html,
                                    NOTICIAS_TURMA_URL,
                                )
                                .await
                                {
                                    noticias_html = refreshed;
                                }
                            }
                        }
                    }
                }
            }
        }

        let final_url = candidate_url.ok_or_else(|| {
            "Anexo não encontrado na Turma Virtual. Tente sincronizar a disciplina novamente."
                .to_string()
        })?;

        on_progress("Baixando arquivo...", 75);
        let file_res = client
            .get(&final_url)
            .header(REFERER, &ava_url)
            .send()
            .await
            .map_err(|e| format!("Falha ao baixar o anexo do SIGAA: {e}"))?;

        if !file_res.status().is_success() {
            return Err(format!(
                "O SIGAA retornou status {} ao baixar o anexo.",
                file_res.status()
            ));
        }

        let headers = file_res.headers().clone();
        let (filename, mime_type) = Self::infer_filename_from_response(&headers, attachment_name);
        let bytes = file_res
            .bytes()
            .await
            .map_err(|e| format!("Falha ao ler conteúdo do anexo: {e}"))?;

        if bytes.is_empty() {
            return Err("O anexo retornado pelo SIGAA está vazio.".to_string());
        }

        if mime_type.starts_with("text/html") && !filename.to_lowercase().ends_with(".html") {
            return Err(
                "O SIGAA retornou uma página HTML em vez do anexo. Tente sincronizar novamente."
                    .to_string(),
            );
        }

        let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
        Ok(CourseDocumentDownloadDto {
            base64: encoded,
            filename,
            mime_type,
        })
    }

    /// Extrai os dados estruturados do "Plano de Ensino" do SIGAA.
    /// Retorna `None` quando a turma não possui plano cadastrado ou não há conteúdo útil.
    pub fn parse_teaching_plan_html(html: &str) -> Option<TeachingPlan> {
        use scraper::{Html, Selector};

        let decoded = decode_html_entities(html);
        let decoded_lower = decoded.to_lowercase();
        if decoded_lower.contains("ainda não possui um plano cadastrado")
            || decoded_lower.contains("ainda nao possui um plano cadastrado")
        {
            return None;
        }

        // Preserva quebras de linha em <br>, </p> e </li> antes de parsear texto rico
        let br_re = Regex::new(r#"(?i)<br\s*/?>"#).unwrap();
        let p_end_re = Regex::new(r#"(?i)</(?:p|li|div)>"#).unwrap();
        let prepared = br_re.replace_all(&decoded, "\n");
        let prepared = p_end_re.replace_all(&prepared, "\n</p>");

        let doc = Html::parse_document(&prepared);
        let Ok(table_sel) = Selector::parse("table") else {
            return None;
        };
        let Ok(caption_sel) = Selector::parse("caption") else {
            return None;
        };
        let Ok(tr_sel) = Selector::parse("tr") else {
            return None;
        };
        let Ok(tbody_tr_sel) = Selector::parse("tbody > tr") else {
            return None;
        };
        let Ok(th_sel) = Selector::parse("th") else {
            return None;
        };
        let Ok(td_sel) = Selector::parse("td") else {
            return None;
        };

        let collapse_inline =
            |raw: &str| -> String { raw.split_whitespace().collect::<Vec<_>>().join(" ") };

        let clean_multiline = |raw: &str| -> Option<String> {
            let lines: Vec<String> = raw
                .lines()
                .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
                .filter(|line| !line.is_empty())
                .collect();
            if lines.is_empty() {
                None
            } else {
                Some(lines.join("\n"))
            }
        };

        let mut plan = TeachingPlan::default();

        for table in doc.select(&table_sel) {
            let Some(cap_el) = table.select(&caption_sel).next() else {
                continue;
            };
            let caption =
                collapse_inline(&cap_el.text().collect::<Vec<_>>().join(" ")).to_lowercase();

            if caption.contains("metodologia de ensino") {
                for row in table.select(&tr_sel) {
                    let Some(th) = row.select(&th_sel).next() else {
                        continue;
                    };
                    let Some(td) = row.select(&td_sel).next() else {
                        continue;
                    };
                    let label =
                        collapse_inline(&th.text().collect::<Vec<_>>().join(" ")).to_lowercase();
                    let val = clean_multiline(&td.text().collect::<Vec<_>>().join(""));
                    if label.starts_with("metodologia") {
                        plan.methodology = val;
                    } else if label.contains("procedimentos de avaliação")
                        || label.contains("procedimentos de avaliacao")
                    {
                        plan.assessment_procedures = val;
                    } else if label.contains("horário de atendimento")
                        || label.contains("horario de atendimento")
                    {
                        plan.office_hours = val;
                    }
                }
            } else if caption.contains("cronograma de aulas") {
                for row in table.select(&tbody_tr_sel) {
                    let cells: Vec<String> = row
                        .select(&td_sel)
                        .map(|td| collapse_inline(&td.text().collect::<Vec<_>>().join(" ")))
                        .collect();
                    if cells.len() >= 3 && cells.iter().any(|c| !c.is_empty()) {
                        plan.schedule.push(TeachingPlanScheduleEntry {
                            start_date: cells[0].clone(),
                            end_date: cells[1].clone(),
                            description: if cells[2].is_empty() {
                                None
                            } else {
                                Some(cells[2].clone())
                            },
                        });
                    }
                }
            } else if caption == "avaliações" || caption == "avaliacoes" {
                for row in table.select(&tbody_tr_sel) {
                    let cells: Vec<String> = row
                        .select(&td_sel)
                        .map(|td| collapse_inline(&td.text().collect::<Vec<_>>().join(" ")))
                        .collect();
                    if cells.len() >= 2 && cells.iter().any(|c| !c.is_empty()) {
                        plan.assessments.push(TeachingPlanAssessment {
                            date: cells[0].clone(),
                            description: if cells[1].is_empty() {
                                None
                            } else {
                                Some(cells[1].clone())
                            },
                        });
                    }
                }
            } else if caption.contains("referências básicas")
                || caption.contains("referencias basicas")
            {
                for row in table.select(&tbody_tr_sel) {
                    let cells: Vec<String> = row
                        .select(&td_sel)
                        .map(|td| collapse_inline(&td.text().collect::<Vec<_>>().join(" ")))
                        .collect();
                    if cells.len() >= 2 && cells.iter().any(|c| !c.is_empty()) {
                        plan.basic_references.push(TeachingPlanReference {
                            material_type: if cells[0].is_empty() {
                                None
                            } else {
                                Some(cells[0].clone())
                            },
                            description: if cells[1].is_empty() {
                                None
                            } else {
                                Some(cells[1].clone())
                            },
                        });
                    }
                }
            } else if caption.contains("referências complementares")
                || caption.contains("referencias complementares")
            {
                for row in table.select(&tbody_tr_sel) {
                    let cells: Vec<String> = row
                        .select(&td_sel)
                        .map(|td| collapse_inline(&td.text().collect::<Vec<_>>().join(" ")))
                        .collect();
                    if cells.len() >= 2 && cells.iter().any(|c| !c.is_empty()) {
                        plan.complementary_references.push(TeachingPlanReference {
                            material_type: if cells[0].is_empty() {
                                None
                            } else {
                                Some(cells[0].clone())
                            },
                            description: if cells[1].is_empty() {
                                None
                            } else {
                                Some(cells[1].clone())
                            },
                        });
                    }
                }
            }
        }

        let has_content = plan.methodology.is_some()
            || plan.assessment_procedures.is_some()
            || plan.office_hours.is_some()
            || !plan.schedule.is_empty()
            || !plan.assessments.is_empty()
            || !plan.basic_references.is_empty()
            || !plan.complementary_references.is_empty();

        if has_content {
            Some(plan)
        } else {
            None
        }
    }

    /// Extrai a listagem de notícias de `/sigaa/ava/NoticiaTurma/listar.jsf`
    /// (seguindo o fluxo real do SIGAA UnB: `<fieldset><legend>Notícias</legend>` + `table.listing tbody tr`).
    /// Cada item carrega os parâmetros JSF (`id` + `ViewState`) para abrir a tela de visualização com o corpo completo.
    pub fn extract_news_list_from_listar_html(html: &str) -> Vec<ListedAvaNews> {
        use scraper::{Html, Selector};

        let doc = Html::parse_document(html);
        let Ok(fieldset_sel) = Selector::parse("fieldset") else {
            return Vec::new();
        };
        let Ok(legend_sel) = Selector::parse("legend") else {
            return Vec::new();
        };
        let Ok(row_sel) = Selector::parse("table.listing tbody tr, table.listagem tbody tr") else {
            return Vec::new();
        };
        let Ok(td_sel) = Selector::parse("td") else {
            return Vec::new();
        };
        let Ok(a_sel) = Selector::parse("a[onclick]") else {
            return Vec::new();
        };

        let vs_re = Regex::new(r#"(?:id|name)="javax\.faces\.ViewState"[^>]*value="([^"]+)""#)
            .or_else(|_| {
                Regex::new(r#"value="([^"]+)"[^>]*(?:id|name)="javax\.faces\.ViewState""#)
            });
        let vs = vs_re
            .ok()
            .and_then(|re| re.captures(html))
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string())
            .unwrap_or_else(|| "j_id1".to_string());

        let form_id_re = Regex::new(
            r#"jsfcljs\((?:document\.getElementById\(['"]([^'"]+)['"]\)|document\.forms\['([^']+)']|'([^']+)'|([^,)]+)),"#,
        )
        .ok();

        let mut results = Vec::new();
        let mut seen_ids = std::collections::HashSet::new();

        for fieldset in doc.select(&fieldset_sel) {
            let legend_text = fieldset
                .select(&legend_sel)
                .next()
                .map(|l| {
                    Self::normalize_discipline_name(&clean_sigaa_html_to_text(&l.inner_html()))
                })
                .unwrap_or_default();
            if legend_text != "NOTICIAS" {
                continue;
            }

            for row in fieldset.select(&row_sel) {
                let cells: Vec<String> = row
                    .select(&td_sel)
                    .map(|td| clean_sigaa_html_to_text(&td.inner_html()))
                    .collect();
                if cells.len() < 2 {
                    continue;
                }

                // Procura o link de visualização da notícia com parâmetro `id`
                let Some(onclick) = row
                    .select(&a_sel)
                    .filter_map(|a| a.value().attr("onclick"))
                    .find(|oc| oc.contains("jsfcljs") && oc.contains("'id'"))
                else {
                    continue;
                };

                let params = Self::extract_jsf_params_from_onclick(onclick);
                let Some(news_id) = params.get("id").cloned() else {
                    continue;
                };
                if news_id.is_empty() || seen_ids.contains(&news_id) {
                    continue;
                }
                seen_ids.insert(news_id.clone());

                let form_id = form_id_re
                    .as_ref()
                    .and_then(|re| re.captures(onclick))
                    .and_then(|c| {
                        c.get(1)
                            .or_else(|| c.get(2))
                            .or_else(|| c.get(3))
                            .or_else(|| c.get(4))
                    })
                    .map(|m| m.as_str().trim().to_string())
                    .unwrap_or_else(|| "form".to_string());

                let action_url = Self::extract_form_action_url(html, &form_id);
                let mut form_data = HashMap::new();
                form_data.insert(form_id.clone(), form_id.clone());
                form_data.insert("javax.faces.ViewState".to_string(), vs.clone());
                for (k, v) in params {
                    form_data.insert(k, v);
                }

                let title = cells[0].trim().to_string();
                let date_iso = parse_br_datetime_to_iso(&cells[1]);

                if !title.is_empty() {
                    results.push(ListedAvaNews {
                        news_id,
                        title,
                        date_iso,
                        action_url,
                        form_data,
                    });
                }
            }
        }

        results
    }

    /// Extrai título, data, anexos e corpo completo da tela "Visualização de Notícia" do SIGAA UnB
    /// (`<fieldset><legend>Visualização de Notícia</legend>` + `td.conteudoNoticia > div`).
    pub fn extract_news_detail_from_html(html: &str) -> Option<AvaNewsItem> {
        use scraper::{Html, Selector};

        let doc = Html::parse_document(html);
        let fieldset_sel = Selector::parse("fieldset").ok()?;
        let legend_sel = Selector::parse("legend").ok()?;
        let li_sel = Selector::parse("ul.form > li").ok()?;
        let label_sel = Selector::parse("label").ok()?;
        let span_sel = Selector::parse("span").ok()?;
        let body_sel = Selector::parse("td.conteudoNoticia > div, td.conteudoNoticia").ok()?;
        let a_sel = Selector::parse("a").ok()?;

        for fieldset in doc.select(&fieldset_sel) {
            let legend_text = fieldset
                .select(&legend_sel)
                .next()
                .map(|l| {
                    Self::normalize_discipline_name(&clean_sigaa_html_to_text(&l.inner_html()))
                })
                .unwrap_or_default();
            if legend_text != "VISUALIZACAO DE NOTICIA" {
                continue;
            }

            let mut title = String::new();
            let mut date_iso: Option<String> = None;
            let mut attachments: Vec<FeedAttachment> = Vec::new();

            for li in fieldset.select(&li_sel) {
                let label_text = li
                    .select(&label_sel)
                    .next()
                    .map(|el| {
                        Self::normalize_discipline_name(
                            clean_sigaa_html_to_text(&el.inner_html()).trim_end_matches(':'),
                        )
                    })
                    .unwrap_or_default();
                let Some(val_el) = li.select(&span_sel).next() else {
                    continue;
                };
                let val_text = clean_sigaa_html_to_text(&val_el.inner_html());

                if label_text == "TITULO" {
                    title = val_text;
                } else if label_text == "DATA" {
                    date_iso = parse_br_datetime_to_iso(&val_text);
                } else if label_text == "ANEXO" {
                    for a in val_el.select(&a_sel) {
                        let name = clean_sigaa_html_to_text(&a.inner_html());
                        if !name.is_empty() {
                            let href = a.value().attr("href").map(str::trim).unwrap_or("");
                            let resolved_url = if href.is_empty()
                                || href == "#"
                                || href.to_lowercase().starts_with("javascript:")
                            {
                                None
                            } else if href.starts_with('/') {
                                Some(format!("https://sigaa.unb.br{}", href))
                            } else if href.starts_with("http://") || href.starts_with("https://") {
                                Some(href.to_string())
                            } else {
                                None
                            };
                            attachments.push(FeedAttachment {
                                name,
                                url: resolved_url,
                            });
                        }
                    }
                }
            }

            let mut body = fieldset
                .select(&body_sel)
                .next()
                .map(|el| clean_sigaa_html_to_text(&el.inner_html()))
                .unwrap_or_default();

            if !attachments.is_empty() {
                if !body.is_empty() {
                    body.push_str("\n\n");
                }
                let names: Vec<&str> = attachments.iter().map(|a| a.name.as_str()).collect();
                body.push_str(&format!("Anexos: {}", names.join(", ")));
            }

            if !title.is_empty() && !body.is_empty() {
                return Some(AvaNewsItem {
                    title,
                    body,
                    date_iso,
                    attachments,
                });
            }
        }

        None
    }

    /// Enriquece os itens do rotator do SIGAA (`sigaa-update-*`) com o corpo real
    /// capturado na Turma Virtual, ou adiciona a notícia se não estiver no rotator.
    pub fn enrich_sigaa_feed_with_ava_news(
        items: &mut Vec<FeedItem>,
        course_name: &str,
        course_code: &str,
        news_list: Vec<AvaNewsItem>,
    ) {
        let norm_course = Self::normalize_discipline_name(course_name);
        for news in news_list {
            let norm_news_title = Self::normalize_discipline_name(&news.title);
            if norm_news_title.is_empty() || news.body.trim().is_empty() {
                continue;
            }

            let mut matched = false;
            for item in items.iter_mut() {
                if item.platform != PlatformType::Sigaa {
                    continue;
                }
                let item_course_norm = Self::normalize_discipline_name(&item.course_name);
                let same_course = item_course_norm == norm_course
                    || (!norm_course.is_empty()
                        && (item_course_norm.contains(&norm_course)
                            || norm_course.contains(&item_course_norm)));
                if !same_course {
                    continue;
                }
                let stripped_item_title = item
                    .title
                    .trim()
                    .strip_prefix("Nova Notícia:")
                    .or_else(|| item.title.trim().strip_prefix("Nova Noticia:"))
                    .unwrap_or(&item.title);
                let norm_item_title = Self::normalize_discipline_name(stripped_item_title);
                if !norm_item_title.is_empty()
                    && (norm_item_title.contains(&norm_news_title)
                        || norm_news_title.contains(&norm_item_title))
                {
                    item.content = news.body.clone();
                    if !news.attachments.is_empty() {
                        item.attachments = Some(news.attachments.clone());
                    }
                    matched = true;
                }
            }

            if !matched {
                let id = format!(
                    "sigaa-ava-news-{}",
                    fnv1a_hash(&format!("{}-{}", course_name, news.title))
                );
                if !items.iter().any(|it| it.id == id) {
                    items.push(FeedItem {
                        id,
                        platform: PlatformType::Sigaa,
                        title: news.title,
                        content: news.body,
                        course_name: course_name.to_string(),
                        course_code: Some(if course_code.is_empty() {
                            course_name.to_string()
                        } else {
                            course_code.to_string()
                        }),
                        author: None,
                        item_type: FeedItemType::Post,
                        created_at: news
                            .date_iso
                            .unwrap_or_else(|| chrono::Utc::now().to_rfc3339()),
                        due_date: None,
                        is_completed: Some(false),
                        external_url: Some(DISCENTE_URL.into()),
                        attachments: if news.attachments.is_empty() {
                            None
                        } else {
                            Some(news.attachments)
                        },
                    });
                }
            }
        }
    }

    /// Acessa a Turma Virtual e captura faltas, notícias com corpo completo, Plano de Ensino e documentos.
    pub async fn fetch_course_ava_data(
        client: &reqwest::Client,
        turma_id: &str,
        course_name: &str,
        portal_html: &str,
    ) -> (
        Option<u32>,
        Vec<AvaNewsItem>,
        Option<TeachingPlan>,
        Vec<CourseDocument>,
    ) {
        let (form_id, target_url, form_data) =
            Self::extract_course_access_form_params_full(portal_html, turma_id, course_name);

        log::info!(
            "[SigaaClient] [AVA] Acessando Turma Virtual: curso='{}', turma_id={}, form='{}', url='{}' ({} params)",
            course_name,
            turma_id,
            form_id,
            target_url,
            form_data.len()
        );

        let res_ava = client
            .post(&target_url)
            .header(REFERER, DISCENTE_URL)
            .form(&form_data)
            .send()
            .await;

        let ava_res = match res_ava {
            Ok(res) => res,
            Err(e) => {
                log::warn!(
                    "[SigaaClient] Falha ao submeter acesso da turma {} no AVA: {}",
                    turma_id,
                    e
                );
                return (None, Vec::new(), None, Vec::new());
            }
        };

        let current_ava_url = ava_res.url().to_string();
        let ava_html = ava_res.text().await.unwrap_or_default();
        let ava_documents = Self::parse_course_documents_html(&ava_html, turma_id);
        log::info!(
            "[SigaaClient] [AVA] Documentos extraídos para '{}': {}",
            course_name,
            ava_documents.len()
        );
        let mut ava_news: Vec<AvaNewsItem> = Vec::new();

        let mut captured_absences: Option<u32> = None;
        let mut latest_ava_html = ava_html.clone();
        let mut latest_ava_url = current_ava_url.clone();

        // Se a página de entrada já for a de frequência ou contiver a tabela
        // (decodifica entidades: o SIGAA serve "Presen&ccedil;as", "Frequ&#234;ncia", etc.)
        let ava_low = decode_html_entities(&ava_html).to_lowercase();
        if current_ava_url.contains("mapa.jsf") || ava_low.contains("mapa de frequ") {
            if let Some(abs) = Self::extract_absences_from_ava_html(&ava_html) {
                log::info!(
                    "[SigaaClient] Faltas capturadas na entrada do AVA para turma {} ({}): {}",
                    turma_id,
                    course_name,
                    abs
                );
                captured_absences = Some(abs);
            }
        }

        // Com a disciplina ativa na sessão, navega na sidebar para "Estudantes > Frequência"
        if captured_absences.is_none() {
            if let Some(mapa_html) =
                Self::navigate_to_frequencia_from_ava(client, &ava_html, &current_ava_url).await
            {
                latest_ava_html = mapa_html.clone();
                latest_ava_url = MAPA_FREQUENCIA_URL.to_string();

                // Decodifica entidades antes de normalizar: sem isso "C&Aacute;LCULO"
                // vira "CAACUTELCULO" e nunca casa com o nome da disciplina
                let norm_mapa = Self::normalize_discipline_name(&decode_html_entities(&mapa_html));
                let norm_course = Self::normalize_discipline_name(course_name);

                let matches_course = norm_mapa.contains(&norm_course)
                    || mapa_html.contains(turma_id)
                    || (!norm_course.is_empty()
                        && norm_course
                            .split_whitespace()
                            .filter(|w| w.len() > 3)
                            .any(|w| norm_mapa.contains(w)));

                if !matches_course {
                    log::warn!(
                        "[SigaaClient] A página mapa.jsf carregada não parece corresponder à disciplina '{}'. Contexto pode não ter trocado.",
                        course_name
                    );
                } else if let Some(abs) = Self::extract_absences_from_ava_html(&mapa_html) {
                    log::info!(
                        "[SigaaClient] Faltas capturadas via mapa.jsf para turma {} ({}): {}",
                        turma_id,
                        course_name,
                        abs
                    );
                    captured_absences = Some(abs);
                } else {
                    log::warn!(
                        "[SigaaClient] extract_absences_from_ava_html retornou None para turma {} ({}) apesar do mapa.jsf ter sido carregado (tamanho: {} bytes)",
                        turma_id,
                        course_name,
                        mapa_html.len()
                    );
                }
            } else {
                log::warn!(
                    "[SigaaClient] navigate_to_frequencia_from_ava retornou None para turma {} ({})",
                    turma_id,
                    course_name
                );
            }
        }

        // Navega para "Turma > Notícias" (/sigaa/ava/NoticiaTurma/listar.jsf) e abre
        // a visualização de cada notícia recente (até 6) para capturar o corpo real (`td.conteudoNoticia`).
        if let Some(mut noticias_html) =
            Self::navigate_to_noticias_from_ava(client, &latest_ava_html, &latest_ava_url).await
        {
            latest_ava_html = noticias_html.clone();
            latest_ava_url = NOTICIAS_TURMA_URL.to_string();

            let listed = Self::extract_news_list_from_listar_html(&noticias_html);
            let target_ids: Vec<String> =
                listed.iter().take(6).map(|n| n.news_id.clone()).collect();

            for (idx, news_id) in target_ids.iter().enumerate() {
                let current_listed = if idx == 0 {
                    listed.clone()
                } else {
                    Self::extract_news_list_from_listar_html(&noticias_html)
                };
                let Some(entry) = current_listed.into_iter().find(|n| &n.news_id == news_id) else {
                    continue;
                };

                let mut parsed_detail: Option<AvaNewsItem> = None;
                if let Ok(res) = client
                    .post(&entry.action_url)
                    .header(REFERER, NOTICIAS_TURMA_URL)
                    .form(&entry.form_data)
                    .send()
                    .await
                {
                    if let Ok(detail_html) = res.text().await {
                        latest_ava_html = detail_html.clone();
                        latest_ava_url = NOTICIAS_TURMA_URL.to_string();
                        parsed_detail = Self::extract_news_detail_from_html(&detail_html);
                        // Prepara o ViewState atualizado para a próxima notícia voltando à listagem
                        if idx + 1 < target_ids.len() {
                            if let Some(refreshed) = Self::navigate_to_noticias_from_ava(
                                client,
                                &detail_html,
                                NOTICIAS_TURMA_URL,
                            )
                            .await
                            {
                                noticias_html = refreshed.clone();
                                latest_ava_html = refreshed;
                                latest_ava_url = NOTICIAS_TURMA_URL.to_string();
                            }
                        }
                    }
                }

                if let Some(detail) = parsed_detail {
                    ava_news.push(detail);
                }
            }
        }

        log::info!(
            "[SigaaClient] [AVA] Notícias com corpo extraídas para '{}': {}",
            course_name,
            ava_news.len()
        );

        let teaching_plan = if let Some(plan_html) =
            Self::navigate_to_plano_ensino_from_ava(client, &latest_ava_html, &latest_ava_url).await
        {
            let parsed = Self::parse_teaching_plan_html(&plan_html);
            log::info!(
                "[SigaaClient] [AVA] Plano de Ensino para '{}': {}",
                course_name,
                if parsed.is_some() {
                    "capturado"
                } else {
                    "não cadastrado"
                }
            );
            parsed
        } else {
            None
        };

        (captured_absences, ava_news, teaching_plan, ava_documents)
    }

    pub async fn sync_sigaa(
        &self,
        matricula: &str,
        senha: &str,
    ) -> Result<(Vec<FeedItem>, Vec<Course>), String> {
        let sync_start = std::time::Instant::now();
        let (active_client, page_html, _aviso_item) =
            self.get_authenticated_portal(matricula, senha).await?;
        // O aviso institucional de logon ("Aviso Geral UnB") é intencionalmente ignorado no feed
        let (mut feed_items, courses) = Self::parse_discente_html(&page_html)?;

        // 1. Linka código/turma/docente com a oferta de turmas (dataset estático) ANTES de buscar as faltas,
        // garantindo que course.code (ex: "MAT0027"), professor e max_absences já estejam populados
        let mut courses = Self::enrich_courses_with_offer(courses).await;

        // 2. Consulta o Boletim Consolidado (Minhas Notas) para pré-popular as faltas e a Carga Horária (CH).
        // Funciona como fallback: o Boletim pode estar desatualizado (professor ainda
        // não consolidou faltas lá), enquanto o Mapa de Frequências é o registro oficial.
        log::info!("[SigaaClient] Consultando Boletim Oficial (Minhas Notas) para capturar faltas e CH consolidadas...");
        let (consolidated_absences, consolidated_workloads) =
            Self::fetch_absences_by_semester_and_workload_from_minhas_notas(
                &active_client,
                &page_html,
            )
            .await;
        for course in courses.iter_mut() {
            let norm_name = Self::normalize_discipline_name(&course.name);
            let norm_code = Self::normalize_discipline_name(&course.code);
            let sem_key = Some(course.semester.trim().to_string());

            if let Some(&abs) = consolidated_absences
                .get(&(sem_key.clone(), norm_code.clone()))
                .or_else(|| consolidated_absences.get(&(sem_key, norm_name.clone())))
                .or_else(|| consolidated_absences.get(&(None, norm_code.clone())))
                .or_else(|| consolidated_absences.get(&(None, norm_name.clone())))
            {
                course.absences = Some(abs);
                log::info!(
                    "[SigaaClient] Faltas vinculadas via Boletim para {} ({}): {}",
                    course.name,
                    course.semester,
                    abs
                );
            }

            if let Some(&ch_hours) = consolidated_workloads
                .get(&norm_code)
                .or_else(|| consolidated_workloads.get(&norm_name))
            {
                let credits = (ch_hours / 15).max(1);
                let hours_per_class = course
                    .schedule
                    .as_deref()
                    .map(Self::estimate_hours_per_class_from_schedule)
                    .unwrap_or(2);
                course.max_absences = Some(Self::calculate_max_absences_for_course(
                    credits,
                    hours_per_class,
                ));
            }
        }

        // 3. Captura o Mapa de Frequências oficial (AVA) para TODAS as turmas — fonte canônica
        // da frequência registrada. Sobrescreve o valor do Boletim quando capturado com sucesso;
        // mantém o valor do Boletim se a captura do mapa falhar para a turma.
        let mut current_portal_html = match Self::reload_portal_discente(&active_client).await {
            Ok(refreshed) => refreshed,
            Err(_) => page_html.clone(),
        };

        for course in courses.iter_mut() {
            let turma_id = course.id.trim_start_matches("sigaa-");
            if turma_id.is_empty() {
                continue;
            }

            let (abs_opt, ava_news, teaching_plan_opt, ava_documents) =
                Self::fetch_course_ava_data(
                    &active_client,
                    turma_id,
                    &course.name,
                    &current_portal_html,
                )
                .await;

            if teaching_plan_opt.is_some() {
                course.teaching_plan = teaching_plan_opt;
            }
            course.documents = ava_documents;

            if let Some(abs) = abs_opt {
                log::info!(
                    "[SigaaClient] Faltas via Mapa de Frequências para {} (turma {}): {} (Boletim: {:?})",
                    course.name,
                    turma_id,
                    abs,
                    course.absences
                );
                course.absences = Some(abs);
            }

            if !ava_news.is_empty() {
                Self::enrich_sigaa_feed_with_ava_news(
                    &mut feed_items,
                    &course.name,
                    &course.code,
                    ava_news,
                );
            }

            // Recarrega o portal discente para garantir que o próximo acesso de turma tenha um ViewState atualizado
            // e que a sessão do SIGAA saia do módulo AVA de volta ao portal discente
            if let Ok(refreshed_html) = Self::reload_portal_discente(&active_client).await {
                current_portal_html = refreshed_html;
            }
        }

        // 4. Garante que todas as turmas tenham max_absences calculado pela regra de 25% da UnB em dias/encontros
        for course in courses.iter_mut() {
            if course.max_absences.is_none() {
                let credits = course
                    .schedule
                    .as_deref()
                    .map(Self::estimate_slots_from_schedule)
                    .unwrap_or(4);
                let hours_per_class = course
                    .schedule
                    .as_deref()
                    .map(Self::estimate_hours_per_class_from_schedule)
                    .unwrap_or(2);
                course.max_absences = Some(Self::calculate_max_absences_for_course(
                    credits,
                    hours_per_class,
                ));
            }
        }

        // Atualiza o portal_html no cache de sessão com o último HTML recarregado do portal discente,
        // permitindo que o histórico escolar e a carteirinha reutilizem a mesma sessão CAS.
        Self::update_or_clear_session_cache(&active_client, Some(current_portal_html)).await;

        log::info!(
            "[SigaaClient] Sincronização concluída com sucesso em {:?}: {} turmas e {} itens de feed.",
            sync_start.elapsed(),
            courses.len(),
            feed_items.len()
        );

        Ok((feed_items, courses))
    }

    /// Realiza o parse das informações cadastrais do aluno da caixa institucional (agenda-docente)
    pub fn parse_discente_profile(html: &str, default_matricula: &str) -> StudentProfile {
        let clean_html = decode_html_entities(html);

        let nome_re = Regex::new(r#"class="nome_usuario"[^>]*>([^<]+)</span>"#).unwrap();
        let nome_alt_re = Regex::new(r#"class="usuario"[^>]*>([^<]+)</span>"#).unwrap();
        let nome = nome_re
            .captures(&clean_html)
            .or_else(|| nome_alt_re.captures(&clean_html))
            .map(|c| c.get(1).unwrap().as_str().trim().to_string());

        let mat_re = Regex::new(r#"Matr[íi]cula:\s*</td>\s*<td>\s*(\d+)\s*</td>"#).unwrap();
        let matricula = mat_re
            .captures(&clean_html)
            .map(|c| c.get(1).unwrap().as_str().trim().to_string())
            .unwrap_or_else(|| default_matricula.to_string());

        let curso_re =
            Regex::new(r#"(?s)<td[^>]*valign="top"[^>]*>\s*Curso:\s*</td>\s*<td>\s*([^\n\r<]+)"#)
                .unwrap();
        let curso_alt_re = Regex::new(r#"Curso:\s*</td>\s*<td>\s*([^<]+)</td>"#).unwrap();
        let raw_curso = curso_re
            .captures(&clean_html)
            .or_else(|| curso_alt_re.captures(&clean_html))
            .map(|c| c.get(1).unwrap().as_str().trim().to_string())
            .unwrap_or_else(|| "Graduação UnB".to_string());

        // Limpa o nome do curso removendo sufixos após '/' ou '-'
        let curso = raw_curso
            .split('/')
            .next()
            .unwrap_or(&raw_curso)
            .trim()
            .to_string();

        // Turno informado pelo SIGAA (ex.: "- MT" ou "(NOTURNO)")
        let turno_re = Regex::new(
            r"(?i)\b((?:DIURNO|NOTURNO|INTEGRAL|MATUTINO|VESPERTINO)(?:\s+E\s+(?:DIURNO|NOTURNO|INTEGRAL|MATUTINO|VESPERTINO))?|[MVTNDI]{1,3})\b",
        )
        .ok();
        let turno = turno_re.and_then(|re| {
            let suffix = raw_curso.rsplit_once(" - ").map(|(_, s)| s.trim());
            suffix
                .and_then(|s| re.captures(s))
                .or_else(|| re.captures(&raw_curso))
                .map(|c| c[1].to_uppercase())
        });

        // Remove turno parentesado do nome
        let curso = Regex::new(r"(?i)\s*\((?:DIURNO|NOTURNO|INTEGRAL|MATUTINO|VESPERTINO)\)\s*$")
            .ok()
            .map(|re| re.replace(&curso, "").trim().to_string())
            .unwrap_or(curso);

        let nivel_re = Regex::new(r#"N[íi]vel:\s*</td>\s*<td>\s*([^<]+)</td>"#).unwrap();
        let nivel = nivel_re
            .captures(&clean_html)
            .map(|c| c.get(1).unwrap().as_str().trim().to_string())
            .unwrap_or_else(|| "GRADUAÇÃO".to_string());

        let status_re = Regex::new(r#"Status:\s*</td>\s*<td>\s*([^<]+)</td>"#).unwrap();
        let status = status_re
            .captures(&clean_html)
            .map(|c| c.get(1).unwrap().as_str().trim().to_string())
            .unwrap_or_else(|| "ATIVO".to_string());

        let entrada_re =
            Regex::new(r#"Entrada:\s*</td>\s*<td>\s*(\d{4}(?:\.[12])?)\s*</td>"#).unwrap();
        let entrada = entrada_re
            .captures(&clean_html)
            .map(|c| c.get(1).unwrap().as_str().trim().to_string())
            .unwrap_or_default();

        let email_re = Regex::new(r#"E-Mail:\s*</td>\s*<td>\s*([^<]+)</td>"#).unwrap();
        let email = email_re
            .captures(&clean_html)
            .map(|c| c.get(1).unwrap().as_str().trim().to_string());

        let ira_re =
            Regex::new(r#"IRA:\s*</acronym></td>\s*<td[^>]*><div[^>]*>([\d.,]+)"#).unwrap();
        let ira = ira_re.captures(&clean_html).and_then(|c| {
            let s = c.get(1).unwrap().as_str().replace(',', ".");
            s.parse::<f64>().ok()
        });

        let mp_re = Regex::new(r#"MP:\s*</acronym></td>\s*<td[^>]*><div[^>]*>([\d.,]+)"#).unwrap();
        let mp = mp_re.captures(&clean_html).and_then(|c| {
            let s = c.get(1).unwrap().as_str().replace(',', ".");
            s.parse::<f64>().ok()
        });

        let ch_obrig_re =
            Regex::new(r#"CH\.\s*Obrigat[óo]ria\s*Pendente\s*</td>\s*<td[^>]*>\s*(\d+)"#).unwrap();
        let ch_obrigatoria_pendente = ch_obrig_re
            .captures(&clean_html)
            .and_then(|c| c.get(1).unwrap().as_str().parse::<u32>().ok());

        let ch_opt_re =
            Regex::new(r#"CH\.\s*Optativa\s*Pendente\s*</td>\s*<td[^>]*>\s*(\d+)"#).unwrap();
        let ch_optativa_pendente = ch_opt_re
            .captures(&clean_html)
            .and_then(|c| c.get(1).unwrap().as_str().parse::<u32>().ok());

        let ch_tot_re =
            Regex::new(r#"CH\.\s*Total\s*Curr[íi]culo\s*</td>\s*<td[^>]*>\s*(\d+)"#).unwrap();
        let ch_total_curriculo = ch_tot_re
            .captures(&clean_html)
            .and_then(|c| c.get(1).unwrap().as_str().parse::<u32>().ok());

        let ch_comp_re =
            Regex::new(r#"CH\.\s*Complementar\s*Pendente\s*</td>\s*<td[^>]*>\s*(\d+)"#).unwrap();
        let ch_complementar_pendente = ch_comp_re
            .captures(&clean_html)
            .and_then(|c| c.get(1).unwrap().as_str().parse::<u32>().ok());

        let perc_re = Regex::new(r#"([\d.,]+)%\s*Integralizado"#).unwrap();
        let percentual_integralizado = perc_re.captures(&clean_html).and_then(|c| {
            let s = c.get(1).unwrap().as_str().replace(',', ".");
            s.parse::<f64>().ok()
        });

        StudentProfile {
            matricula,
            name: nome,
            cpf: None,
            course: curso,
            shift: turno,
            level: nivel,
            status,
            admission_semester: entrada,
            email,
            ira,
            mp,
            pending_mandatory_hours: ch_obrigatoria_pendente,
            pending_elective_hours: ch_optativa_pendente,
            total_curriculum_hours: ch_total_curriculo,
            pending_complementary_hours: ch_complementar_pendente,
            completed_percentage: percentual_integralizado,
        }
    }

    /// Emite o Histórico Escolar oficial do discente e extrai os dados cadastrais
    pub async fn fetch_discente_profile_and_historico(
        &self,
        matricula: &str,
        senha: &str,
    ) -> Result<AcademicHistoryPayload, String> {
        let (active_client, page_html, _) = self.get_authenticated_portal(matricula, senha).await?;
        let mut profile = Self::parse_discente_profile(&page_html, matricula);

        let (vs, id_val) = Self::extract_portal_viewstate_and_id(&page_html);

        let mut form_data = HashMap::new();
        form_data.insert("menu:form_menu_discente", "menu:form_menu_discente");
        form_data.insert("id", &id_val);
        form_data.insert(
            "jscook_action",
            "menu_form_menu_discente_discente_menu:A]#{ portalDiscente.historico }",
        );
        form_data.insert("javax.faces.ViewState", &vs);

        log::info!(
            "[SigaaClient] Submetendo requisição de emissão do Histórico Escolar oficial..."
        );
        let res_hist = active_client
            .post(DISCENTE_URL)
            .header(REFERER, DISCENTE_URL)
            .form(&form_data)
            .send()
            .await
            .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;

        crate::http_error::check_http_status("SIGAA", res_hist.status())?;

        let mut bytes = res_hist
            .bytes()
            .await
            .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;

        let mut history_blocked_by_processing = false;
        let mut session_portal_html: Option<String> = None;

        if !bytes.starts_with(b"%PDF") {
            let body_html = crate::sigaa_documents::decode_sigaa_html_bytes(&bytes);
            if let Some(portal_msg) = Self::extract_sigaa_portal_errors(&body_html) {
                history_blocked_by_processing = Self::is_enrollment_processing_message(&portal_msg);
                log::warn!(
                    "[SigaaClient] Histórico indisponível no SIGAA (sem retry, processamento={}): {}",
                    history_blocked_by_processing,
                    portal_msg
                );
                Self::update_or_clear_session_cache(&active_client, Some(body_html)).await;
                return Ok(AcademicHistoryPayload {
                    profile,
                    pdf_base64: None,
                    pdf_text: None,
                    history_blocked_by_processing,
                });
            }

            if let Ok(fresh_html) = Self::reload_portal_discente(&active_client).await {
                let (fresh_vs, fresh_id) = Self::extract_portal_viewstate_and_id(&fresh_html);
                let final_id = if !fresh_id.is_empty() {
                    fresh_id
                } else {
                    id_val.clone()
                };
                let mut retry_form = HashMap::new();
                retry_form.insert("menu:form_menu_discente", "menu:form_menu_discente");
                retry_form.insert("id", &final_id);
                retry_form.insert(
                    "jscook_action",
                    "menu_form_menu_discente_discente_menu:A]#{ portalDiscente.historico }",
                );
                retry_form.insert("javax.faces.ViewState", &fresh_vs);

                if let Ok(retry_res) = active_client
                    .post(DISCENTE_URL)
                    .header(REFERER, DISCENTE_URL)
                    .form(&retry_form)
                    .send()
                    .await
                {
                    if let Ok(retry_bytes) = retry_res.bytes().await {
                        bytes = retry_bytes;
                    }
                }
            }
        }

        if !bytes.starts_with(b"%PDF") {
            let body_html = crate::sigaa_documents::decode_sigaa_html_bytes(&bytes);
            if let Some(portal_msg) = Self::extract_sigaa_portal_errors(&body_html) {
                history_blocked_by_processing = Self::is_enrollment_processing_message(&portal_msg);
                log::warn!(
                    "[SigaaClient] Histórico indisponível após retry (processamento={}): {}",
                    history_blocked_by_processing,
                    portal_msg
                );
            } else {
                log::warn!("[SigaaClient] Resposta do histórico não iniciou com %PDF.");
            }
            session_portal_html = Some(body_html);
            Self::update_or_clear_session_cache(&active_client, session_portal_html).await;
            return Ok(AcademicHistoryPayload {
                profile,
                pdf_base64: None,
                pdf_text: None,
                history_blocked_by_processing,
            });
        }

        Self::update_or_clear_session_cache(&active_client, session_portal_html).await;

        log::info!(
            "[SigaaClient] Histórico escolar obtido com sucesso em formato PDF ({} bytes).",
            bytes.len()
        );

        let bytes_for_b64 = bytes.clone();
        // Extrai o texto em thread bloqueante dedicada do Tokio para não travar o runtime async
        let pdf_text =
            tokio::task::spawn_blocking(move || pdf_extract::extract_text_from_mem(&bytes))
                .await
                .ok()
                .and_then(|res| {
                    res.map_err(|e| {
                        log::warn!("[SigaaClient] Falha ao extrair texto do PDF: {}", e);
                        e
                    })
                    .ok()
                });

        profile.cpf = pdf_text
            .as_deref()
            .and_then(Self::extract_cpf_from_historico_text);

        Ok(AcademicHistoryPayload {
            profile,
            // Base64 só como fallback quando a extração falhou: com texto
            // disponível, o payload IPC fica leve — vários MB de base64+texto
            // atravessando a fronteira estouravam o webview.
            pdf_base64: if pdf_text.is_some() {
                None
            } else {
                Some(base64_encode(&bytes_for_b64))
            },
            pdf_text,
            history_blocked_by_processing: false,
        })
    }

    pub fn extract_cpf_from_historico_text(text: &str) -> Option<String> {
        let header = text
            .split("Componentes Curriculares")
            .next()
            .unwrap_or(text);
        if let Ok(labeled_re) = Regex::new(r"(?i)CPF\s*:?\s*(\d{3}\.?\d{3}\.?\d{3}-?\d{2})") {
            if let Some(cap) = labeled_re.captures(header) {
                let digits: String = cap[1].chars().filter(|c| c.is_ascii_digit()).collect();
                if digits.len() == 11 {
                    return Some(digits);
                }
            }
        }
        if let Ok(formatted_re) = Regex::new(r"\b(\d{3}\.\d{3}\.\d{3}-\d{2})\b") {
            if let Some(cap) = formatted_re.captures(header) {
                let digits: String = cap[1].chars().filter(|c| c.is_ascii_digit()).collect();
                if digits.len() == 11 {
                    return Some(digits);
                }
            }
        }
        None
    }

    pub fn parse_ru_statement_html(
        html: &str,
    ) -> Option<(f64, Option<u32>, Vec<RuStatementEntry>)> {
        let clean_html = decode_html_entities(html);
        let header_re = Regex::new(r"(?i)Extrato\s+no\s+Restaurante\s+Universit[áa]rio").ok()?;
        let header_match = header_re.find(&clean_html)?;

        // Find the table right after "Extrato no Restaurante Universitário"
        let after = &clean_html[header_match.start()..];
        let table_start = after.find("<table")?;
        let table_end = after[table_start..].find("</table>")? + table_start + 8;
        let table_html = &after[table_start..table_end];
        let table_doc = scraper::Html::parse_fragment(table_html);
        let tr_sel = scraper::Selector::parse("tr").ok()?;
        let cell_sel = scraper::Selector::parse("td, th").ok()?;
        let group_re = Regex::new(r"(?i)\bgrupo\s*([1234])\b").ok()?;

        let mut entries = Vec::new();
        for tr in table_doc.select(&tr_sel) {
            let cells: Vec<String> = tr
                .select(&cell_sel)
                .map(|td| {
                    td.text()
                        .collect::<Vec<_>>()
                        .join(" ")
                        .split_whitespace()
                        .collect::<Vec<_>>()
                        .join(" ")
                })
                .collect();

            let (raw_dt, desc, raw_amount_cell) = if cells.len() >= 3 {
                (
                    cells[0].clone(),
                    cells[1].clone(),
                    cells[cells.len() - 1].as_str(),
                )
            } else if cells.len() == 2 {
                (String::new(), cells[0].clone(), cells[1].as_str())
            } else {
                continue;
            };

            let raw_amount = raw_amount_cell
                .replace("R$", "")
                .chars()
                .filter(|c| !c.is_whitespace())
                .collect::<String>()
                .replace('.', "")
                .replace(',', ".");
            let Ok(amount) = raw_amount.parse::<f64>() else {
                continue;
            };
            entries.push(RuStatementEntry {
                occurred_at: raw_dt,
                description: desc,
                amount,
            });
        }

        // Sort entries descending by occurred_at (dd/mm/yyyy HH:MM) to find latest balance & group,
        // preserving table order on ties.
        let parse_dt_key = |s: &str| -> (i32, u32, u32, u32, u32) {
            // "20/09/2026 12:23"
            let parts: Vec<&str> = s.split_whitespace().collect();
            let dmy: Vec<u32> = parts
                .first()
                .map(|d| d.split('/').filter_map(|p| p.parse().ok()).collect())
                .unwrap_or_default();
            let hm: Vec<u32> = parts
                .get(1)
                .map(|t| t.split(':').filter_map(|p| p.parse().ok()).collect())
                .unwrap_or_default();
            if dmy.len() == 3 {
                (
                    dmy[2] as i32,
                    dmy[1],
                    dmy[0],
                    *hm.first().unwrap_or(&0),
                    *hm.get(1).unwrap_or(&0),
                )
            } else {
                (0, 0, 0, 0, 0)
            }
        };

        let mut indexed: Vec<(usize, RuStatementEntry)> =
            entries.iter().cloned().enumerate().collect();
        indexed.sort_by_key(|(idx, b)| (std::cmp::Reverse(parse_dt_key(&b.occurred_at)), *idx));

        let is_current_balance_label = |desc: &str| -> bool {
            let k = desc.trim().trim_end_matches(':').trim().to_lowercase();
            k == "saldo" || k == "saldo atual"
        };

        let balance = indexed
            .iter()
            .find_map(|(_, e)| {
                if is_current_balance_label(&e.description) {
                    Some(e.amount)
                } else {
                    None
                }
            })
            .or_else(|| {
                entries.iter().find_map(|e| {
                    if is_current_balance_label(&e.description) {
                        Some(e.amount)
                    } else {
                        None
                    }
                })
            })?;

        let group = indexed.iter().find_map(|(_, e)| {
            group_re
                .captures(&e.description)
                .and_then(|c| c[1].parse::<u32>().ok())
        });

        // Limite defensivo: se o SIGAA devolver mais linhas que o necessário,
        // mantém só as 10 movimentações mais recentes (ordem original da tabela
        // preservada). Roda depois de saldo/grupo, que olham a lista completa.
        // Linhas de controle contábil ("Saldo"/"Saldo Anterior") não são
        // movimentação e a UI as filtra, então saem primeiro se houver excesso.
        const MAX_RU_ENTRIES: usize = 10;
        if entries.len() > MAX_RU_ENTRIES {
            type DtKey = (i32, u32, u32, u32, u32);
            let mut ranked: Vec<(usize, DtKey)> = entries
                .iter()
                .enumerate()
                .filter(|(idx, _)| !is_current_balance_label(&entries[*idx].description))
                .map(|(idx, e)| (idx, parse_dt_key(&e.occurred_at)))
                .collect();
            ranked.sort_by_key(|(_, key)| std::cmp::Reverse(*key));
            let kept: std::collections::HashSet<usize> = ranked
                .into_iter()
                .take(MAX_RU_ENTRIES)
                .map(|(idx, _)| idx)
                .collect();
            entries = entries
                .into_iter()
                .enumerate()
                .filter(|(idx, _)| kept.contains(idx))
                .map(|(_, e)| e)
                .collect();
        }

        Some((balance, group, entries))
    }

    pub fn parse_student_card_pdf(pdf_bytes: &[u8]) -> Result<(String, String), String> {
        let pdf_start = pdf_bytes
            .windows(5)
            .position(|w| w == b"%PDF-")
            .ok_or_else(|| "PDF da carteirinha estudantil inválido.".to_string())?;
        let clean_bytes = &pdf_bytes[pdf_start..];

        let mut doc = pdf_extract::Document::load_mem(clean_bytes)
            .map_err(|e| format!("Falha ao abrir PDF da carteirinha: {}", e))?;

        // 1. Decode QR code from embedded /Subtype /Image streams
        let mut qr_token: Option<String> = None;
        for object in doc.objects.values() {
            let Ok(stream) = object.as_stream() else {
                continue;
            };
            let is_image = stream
                .dict
                .get(b"Subtype")
                .ok()
                .and_then(|o| o.as_name().ok())
                .map(|n| n == b"Image")
                .unwrap_or(false);
            if !is_image {
                continue;
            }

            let filter_name = stream
                .dict
                .get(b"Filter")
                .ok()
                .and_then(|o| {
                    o.as_name().ok().or_else(|| {
                        o.as_array()
                            .ok()
                            .and_then(|arr| arr.first())
                            .and_then(|first| first.as_name().ok())
                    })
                })
                .unwrap_or(b"");

            let mut candidate_lumas: Vec<image::GrayImage> = Vec::new();
            if filter_name == b"DCTDecode" {
                if let Ok(dyn_img) = image::load_from_memory(&stream.content) {
                    candidate_lumas.push(dyn_img.to_luma8());
                }
            } else if filter_name == b"CCITTFaxDecode" {
                let w = stream
                    .dict
                    .get(b"Width")
                    .ok()
                    .and_then(|o| o.as_i64().ok())
                    .unwrap_or(0) as u32;
                let h = stream
                    .dict
                    .get(b"Height")
                    .ok()
                    .and_then(|o| o.as_i64().ok())
                    .unwrap_or(0) as u32;
                if w > 0 && h > 0 {
                    let mut pixels_normal = Vec::with_capacity((w * h) as usize);
                    let mut pixels_inverted = Vec::with_capacity((w * h) as usize);
                    let _ = fax::decoder::decode_g4(
                        stream.content.iter().copied(),
                        w as u16,
                        Some(h as u16),
                        |transitions| {
                            for c in fax::decoder::pels(transitions, w as u16) {
                                match c {
                                    fax::Color::White => {
                                        pixels_normal.push(255u8);
                                        pixels_inverted.push(0u8);
                                    }
                                    fax::Color::Black => {
                                        pixels_normal.push(0u8);
                                        pixels_inverted.push(255u8);
                                    }
                                }
                            }
                        },
                    );
                    let actual_h = (pixels_normal.len() as u32) / w;
                    if actual_h > 0 {
                        let len = (w * actual_h) as usize;
                        pixels_normal.truncate(len);
                        pixels_inverted.truncate(len);
                        if let Some(img) = image::GrayImage::from_raw(w, actual_h, pixels_normal) {
                            candidate_lumas.push(img);
                        }
                        if let Some(img) = image::GrayImage::from_raw(w, actual_h, pixels_inverted)
                        {
                            candidate_lumas.push(img);
                        }
                    }
                }
            } else {
                let raw = stream
                    .decompressed_content()
                    .unwrap_or_else(|_| stream.content.clone());
                if let Ok(dyn_img) = image::load_from_memory(&raw) {
                    candidate_lumas.push(dyn_img.to_luma8());
                } else {
                    let w = stream
                        .dict
                        .get(b"Width")
                        .ok()
                        .and_then(|o| o.as_i64().ok())
                        .unwrap_or(0) as u32;
                    let h = stream
                        .dict
                        .get(b"Height")
                        .ok()
                        .and_then(|o| o.as_i64().ok())
                        .unwrap_or(0) as u32;
                    let bpc = stream
                        .dict
                        .get(b"BitsPerComponent")
                        .ok()
                        .and_then(|o| o.as_i64().ok())
                        .unwrap_or(8);
                    if w > 0 && h > 0 {
                        let expected_gray = (w * h) as usize;
                        let expected_rgb = (w * h * 3) as usize;
                        let expected_rgba = (w * h * 4) as usize;
                        if bpc == 8 && raw.len() == expected_gray {
                            if let Some(img) = image::GrayImage::from_raw(w, h, raw) {
                                candidate_lumas.push(img);
                            }
                        } else if bpc == 8 && raw.len() == expected_rgb {
                            if let Some(rgb) = image::RgbImage::from_raw(w, h, raw) {
                                candidate_lumas
                                    .push(image::DynamicImage::ImageRgb8(rgb).to_luma8());
                            }
                        } else if bpc == 8 && raw.len() == expected_rgba {
                            if let Some(rgba) = image::RgbaImage::from_raw(w, h, raw) {
                                candidate_lumas
                                    .push(image::DynamicImage::ImageRgba8(rgba).to_luma8());
                            }
                        } else if bpc == 1 {
                            let row_bytes = (w as usize).div_ceil(8);
                            if raw.len() >= row_bytes * (h as usize) {
                                let mut pixels = Vec::with_capacity((w * h) as usize);
                                for y in 0..(h as usize) {
                                    for x in 0..(w as usize) {
                                        let byte = raw[y * row_bytes + (x / 8)];
                                        let bit = (byte >> (7 - (x % 8))) & 1;
                                        pixels.push(if bit == 1 { 255u8 } else { 0u8 });
                                    }
                                }
                                if let Some(img) = image::GrayImage::from_raw(w, h, pixels) {
                                    candidate_lumas.push(img);
                                }
                            }
                        }
                    }
                }
            }

            for mut luma in candidate_lumas {
                if luma.width() < 240 || luma.height() < 240 {
                    let scale = (240 / luma.width().max(1)).clamp(4, 12);
                    luma = image::imageops::resize(
                        &luma,
                        luma.width() * scale,
                        luma.height() * scale,
                        image::imageops::FilterType::Nearest,
                    );
                }
                // Add white quiet zone border so QR codes cropped tight to the finder patterns decode reliably
                let pad = 32u32;
                let mut padded = image::GrayImage::from_pixel(
                    luma.width() + pad * 2,
                    luma.height() + pad * 2,
                    image::Luma([255u8]),
                );
                for y in 0..luma.height() {
                    for x in 0..luma.width() {
                        padded.put_pixel(x + pad, y + pad, *luma.get_pixel(x, y));
                    }
                }
                let mut prep = rqrr::PreparedImage::prepare(padded);
                for grid in prep.detect_grids() {
                    if let Ok((_meta, content)) = grid.decode() {
                        if !content.trim().is_empty() {
                            qr_token = Some(content.trim().to_string());
                            break;
                        }
                    }
                }
                if qr_token.is_some() {
                    break;
                }
            }
            if qr_token.is_some() {
                break;
            }
        }

        let token = qr_token
            .ok_or_else(|| "QR code não encontrado na carteirinha estudantil.".to_string())?;

        // 2. Strip Image `Do` ops before running `pdf_extract::output_doc` to extract validity text
        let page_ids: Vec<_> = doc.get_pages().into_values().collect();
        for page_id in page_ids {
            if let Ok(cb) = doc.get_page_content(page_id) {
                if let Ok(mut content) = pdf_extract::content::Content::decode(&cb) {
                    content.operations.retain(|op| op.operator != "Do");
                    if let Ok(enc) = content.encode() {
                        let _ = doc.change_page_content(page_id, enc);
                    }
                }
            }
        }

        let mut text = String::new();
        {
            let mut out = pdf_extract::PlainTextOutput::new(&mut text);
            pdf_extract::output_doc(&doc, &mut out)
                .map_err(|e| format!("Falha ao ler texto da carteirinha: {}", e))?;
        }

        let val_re = Regex::new(r"(?i)VALIDADE\s+([^\s\d]+)\s+(\d{4})").unwrap();
        let cap = val_re
            .captures(&text)
            .ok_or_else(|| "Validade não encontrada na carteirinha estudantil.".to_string())?;

        let raw_month = cap[1]
            .to_lowercase()
            .replace('ç', "c")
            .replace(['á', 'â', 'ã'], "a")
            .replace(['é', 'ê'], "e")
            .replace('í', "i")
            .replace(['ó', 'ô', 'õ'], "o")
            .replace('ú', "u");
        let month_num = match raw_month.as_str() {
            "janeiro" => 1,
            "fevereiro" => 2,
            "marco" => 3,
            "abril" => 4,
            "maio" => 5,
            "junho" => 6,
            "julho" => 7,
            "agosto" => 8,
            "setembro" => 9,
            "outubro" => 10,
            "novembro" => 11,
            "dezembro" => 12,
            other => {
                return Err(format!(
                    "Mês `{}` desconhecido na carteirinha estudantil.",
                    other
                ))
            }
        };
        let year_num: i32 = cap[2].parse().unwrap_or(2026);
        let valid_until = format!("{:04}-{:02}-01", year_num, month_num);

        Ok((token, valid_until))
    }

    /// Extrai os parâmetros de submissão do formulário `formExibirExtrato` do Portal Discente,
    /// suportando o ID dinâmico JSF (`formExibirExtrato:j_id_jsp_*`) presente no `onclick="...jsfcljs(...)"`.
    pub fn extract_ru_statement_form_params(portal_html: &str) -> HashMap<String, String> {
        let (vs, _) = Self::extract_portal_viewstate_and_id(portal_html);
        let mut form_data = HashMap::new();
        form_data.insert(
            "formExibirExtrato".to_string(),
            "formExibirExtrato".to_string(),
        );
        form_data.insert("javax.faces.ViewState".to_string(), vs);

        let form_re = Regex::new(r#"(?is)<form\b[^>]*id="formExibirExtrato"[^>]*>(.*?)</form>"#);
        let form_slice = form_re
            .ok()
            .and_then(|re| re.captures(portal_html))
            .and_then(|c| c.get(1))
            .map(|m| m.as_str())
            .unwrap_or(portal_html);

        let jsf_params = Self::extract_jsf_params_from_onclick(form_slice);
        if !jsf_params.is_empty() {
            for (k, v) in jsf_params {
                form_data.insert(k, v);
            }
        } else {
            form_data.insert(
                "formExibirExtrato:botao".to_string(),
                "formExibirExtrato:botao".to_string(),
            );
        }

        form_data
    }

    pub async fn fetch_student_wallet(
        &self,
        matricula: &str,
        senha: &str,
    ) -> Result<StudentWalletSyncPayload, String> {
        let (active_client, mut page_html, _) =
            self.get_authenticated_portal(matricula, senha).await?;

        let mut statement = Self::parse_ru_statement_html(&page_html);
        let mut ru_statement_status = if statement.is_some() {
            Some(RuStatementStatus::Ok)
        } else {
            Self::detect_ru_statement_block(&page_html)
        };

        if statement.is_none()
            && ru_statement_status.is_none()
            && page_html.contains("formExibirExtrato")
        {
            let form_data = Self::extract_ru_statement_form_params(&page_html);

            if let Ok(res_ext) = active_client
                .post(DISCENTE_URL)
                .header(REFERER, DISCENTE_URL)
                .form(&form_data)
                .send()
                .await
            {
                if let Ok(ext_bytes) = res_ext.bytes().await {
                    let ext_html = crate::sigaa_documents::decode_sigaa_html_bytes(&ext_bytes);
                    statement = Self::parse_ru_statement_html(&ext_html);
                    ru_statement_status = if statement.is_some() {
                        Some(RuStatementStatus::Ok)
                    } else {
                        Self::detect_ru_statement_block(&ext_html)
                    };
                    if ext_html.contains("menu:form_menu_discente")
                        && ext_html.contains("javax.faces.ViewState")
                    {
                        page_html = ext_html;
                    } else if let Ok(reloaded) = Self::reload_portal_discente(&active_client).await
                    {
                        page_html = reloaded;
                    }
                }
            }
        }

        // 2. Carteirinha estudantil (PDF + QR Code)
        let jscook_card_re = Regex::new(
            r#"(menu_form_menu_discente_discente_menu:A\]#\{[^}]*emiti[r]?CarteiraEstudantil[^}]*\})"#,
        );
        let card_action = jscook_card_re
            .ok()
            .and_then(|re| re.captures(&page_html))
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string())
            .unwrap_or_else(|| {
                "menu_form_menu_discente_discente_menu:A]#{ portalDiscente.emitiCarteiraEstudantilUnb }"
                    .to_string()
            });

        let mut ru_token = None;
        let mut ru_valid_until = None;
        let mut ru_card_pdf_base64 = None;

        for attempt in 0..2 {
            if attempt == 1 {
                if let Ok(reloaded) = Self::reload_portal_discente(&active_client).await {
                    page_html = reloaded;
                }
            }

            let (vs, id_val) = Self::extract_portal_viewstate_and_id(&page_html);
            let mut card_form = HashMap::new();
            card_form.insert("menu:form_menu_discente", "menu:form_menu_discente");
            card_form.insert("id", &id_val);
            card_form.insert("jscook_action", &card_action);
            card_form.insert("javax.faces.ViewState", &vs);

            if let Ok(res_card) = active_client
                .post(DISCENTE_URL)
                .header(REFERER, DISCENTE_URL)
                .form(&card_form)
                .send()
                .await
            {
                if let Ok(bytes) = res_card.bytes().await {
                    if let Some(pdf_start) = bytes.windows(5).take(256).position(|w| w == b"%PDF-")
                    {
                        let clean_slice = &bytes[pdf_start..];
                        ru_card_pdf_base64 = Some(base64_encode(clean_slice));
                        let bytes_vec = clean_slice.to_vec();
                        if let Ok(Ok((tok, val))) = tokio::task::spawn_blocking(move || {
                            Self::parse_student_card_pdf(&bytes_vec)
                        })
                        .await
                        {
                            ru_token = Some(tok);
                            ru_valid_until = Some(val);
                        }
                        break;
                    } else {
                        let body_str = crate::sigaa_documents::decode_sigaa_html_bytes(&bytes);
                        if body_str.to_lowercase().contains("possui foto") {
                            Self::update_or_clear_session_cache(&active_client, Some(body_str))
                                .await;
                            return Err(
                                "Você ainda não possui foto cadastrada no perfil do SIGAA. Atualize sua foto no portal discente para emitir a carteirinha do RU."
                                    .into(),
                            );
                        }
                    }
                }
            }
        }

        Self::update_or_clear_session_cache(&active_client, Some(page_html)).await;

        let (ru_balance, ru_group, ru_entries) = match statement {
            Some((b, g, e)) => (Some(b), g, e),
            None => (None, None, Vec::new()),
        };

        Ok(StudentWalletSyncPayload {
            ru_token,
            ru_valid_until,
            ru_card_pdf_base64,
            ru_balance,
            ru_group,
            ru_entries,
            cpf: None,
            ru_statement_status,
        })
    }

    fn normalize_ascii_lower(text: &str) -> String {
        decode_html_entities(text)
            .to_lowercase()
            .chars()
            .map(|c| match c {
                'á' | 'à' | 'â' | 'ã' | 'ä' => 'a',
                'é' | 'è' | 'ê' | 'ë' => 'e',
                'í' | 'ì' | 'î' | 'ï' => 'i',
                'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
                'ú' | 'ù' | 'û' | 'ü' => 'u',
                'ç' => 'c',
                other => other,
            })
            .collect()
    }

    pub(crate) fn is_enrollment_processing_message(msg: &str) -> bool {
        let norm = Self::normalize_ascii_lower(msg);
        norm.contains("processamento das matriculas") || norm.contains("processamento de matricula")
    }

    fn detect_ru_statement_block(html: &str) -> Option<RuStatementStatus> {
        if let Some(err_msg) = Self::extract_sigaa_portal_errors(html) {
            let norm = Self::normalize_ascii_lower(&err_msg);
            if norm.contains("extrato indisponivel")
                && (Self::is_enrollment_processing_message(&err_msg)
                    || norm.contains("processamento"))
            {
                return Some(RuStatementStatus::Processing);
            }
            if norm.contains("extrato do restaurante indisponivel")
                || norm.contains("extrato indisponivel")
            {
                return Some(RuStatementStatus::Unavailable);
            }
        }
        let norm_html = Self::normalize_ascii_lower(html);
        if norm_html.contains("extrato do restaurante indisponivel") {
            return Some(RuStatementStatus::Unavailable);
        }
        None
    }

    /// Extrai mensagens de erro exibidas pelo SIGAA em `ul.erros li`.
    fn extract_sigaa_portal_errors(html: &str) -> Option<String> {
        let doc = scraper::Html::parse_document(html);
        let sel = scraper::Selector::parse("ul.erros li").ok()?;
        let messages: Vec<String> = doc
            .select(&sel)
            .map(|el| el.text().collect::<Vec<_>>().join(" ").trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        if messages.is_empty() {
            None
        } else {
            Some(messages.join(" "))
        }
    }

    /// Emite sob demanda um documento PDF oficial do portal discente do SIGAA
    /// (`"student-card"` ou `"transcript"`) e retorna o PDF em base64.
    pub async fn fetch_document_pdf(
        &self,
        matricula: &str,
        senha: &str,
        document_kind: &str,
    ) -> Result<String, String> {
        let (active_client, mut page_html, _) =
            self.get_authenticated_portal(matricula, senha).await?;

        let (action, document_label) = match document_kind {
            "student-card" => {
                let jscook_card_re = Regex::new(
                    r#"(menu_form_menu_discente_discente_menu:A\]#\{[^}]*emiti[r]?CarteiraEstudantil[^}]*\})"#,
                );
                let resolved = jscook_card_re
                    .ok()
                    .and_then(|re| re.captures(&page_html))
                    .and_then(|c| c.get(1))
                    .map(|m| m.as_str().to_string())
                    .unwrap_or_else(|| {
                        "menu_form_menu_discente_discente_menu:A]#{ portalDiscente.emitiCarteiraEstudantilUnb }"
                            .to_string()
                    });
                (resolved, "da carteirinha estudantil")
            }
            "transcript" => (
                "menu_form_menu_discente_discente_menu:A]#{ portalDiscente.historico }".to_string(),
                "do histórico escolar",
            ),
            _ => return Err("Tipo de documento não suportado.".to_string()),
        };

        let mut last_error: Option<String> = None;

        for attempt in 0..2 {
            if attempt == 1 {
                if let Ok(reloaded) = Self::reload_portal_discente(&active_client).await {
                    page_html = reloaded;
                }
            }

            let (vs, id_val) = Self::extract_portal_viewstate_and_id(&page_html);
            let mut form_data = HashMap::new();
            form_data.insert("menu:form_menu_discente", "menu:form_menu_discente");
            form_data.insert("id", &id_val);
            form_data.insert("jscook_action", &action);
            form_data.insert("javax.faces.ViewState", &vs);

            let res = active_client
                .post(DISCENTE_URL)
                .header(REFERER, DISCENTE_URL)
                .form(&form_data)
                .send()
                .await
                .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;

            crate::http_error::check_http_status("SIGAA", res.status())?;

            let bytes = res
                .bytes()
                .await
                .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;

            if let Some(pdf_start) = bytes.windows(5).take(1024).position(|w| w == b"%PDF-") {
                Self::update_or_clear_session_cache(&active_client, None).await;
                return Ok(base64_encode(&bytes[pdf_start..]));
            }

            let body_str = crate::sigaa_documents::decode_sigaa_html_bytes(&bytes);
            if let Some(portal_msg) = Self::extract_sigaa_portal_errors(&body_str) {
                Self::update_or_clear_session_cache(&active_client, Some(body_str)).await;
                if portal_msg.to_lowercase().contains("possui foto") {
                    return Err(
                        "Você ainda não possui foto cadastrada no perfil do SIGAA. Atualize sua foto no portal discente para emitir a carteirinha."
                            .to_string(),
                    );
                }
                return Err(portal_msg);
            }

            last_error = Some(format!("PDF {document_label} não recebido do SIGAA."));
        }

        Self::update_or_clear_session_cache(&active_client, None).await;
        Err(last_error
            .unwrap_or_else(|| format!("Não foi possível emitir o PDF {document_label}.")))
    }

    fn resolve_enrollment_certificate_actions(portal: &str) -> (String, String) {
        let regular =
            Regex::new(r#"(?i)(menu_form_menu_discente_discente_menu:A\]#\{[^}]*atestado[^}]*\})"#)
                .ok()
                .and_then(|re| {
                    re.captures_iter(portal)
                        .filter_map(|c| c.get(1).map(|m| m.as_str()))
                        .find(|act| !act.to_ascii_lowercase().contains("ferias"))
                        .map(|s| s.to_string())
                })
                .unwrap_or_else(|| {
                    "menu_form_menu_discente_discente_menu:A]#{ portalDiscente.atestadoMatricula }"
                        .to_string()
                });

        let summer = Regex::new(
            r#"(?i)(menu_form_menu_discente_discente_menu:A\]#\{[^}]*atestado[^}]*ferias[^}]*\})"#,
        )
        .ok()
        .and_then(|re| re.captures(portal))
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().to_string())
        .unwrap_or_else(|| {
            "menu_form_menu_discente_discente_menu:A]#{ portalDiscente.atestadoMatriculaUnbFerias }"
                .to_string()
        });

        (regular, summer)
    }

    fn is_no_current_enrollment_error(msg: &str) -> bool {
        let norm = Self::normalize_ascii_lower(msg);
        norm.contains("nao possui matriculas") || norm.contains("sem matricula")
    }

    pub async fn fetch_document_html(
        &self,
        matricula: &str,
        senha: &str,
        kind: crate::sigaa_documents::HtmlDocumentKind,
    ) -> Result<String, String> {
        let (active_client, mut page_html, _) =
            self.get_authenticated_portal(matricula, senha).await?;

        let resolve_action = |portal: &str, use_summer_fallback: bool| -> String {
            match kind {
                crate::sigaa_documents::HtmlDocumentKind::EnrollmentCertificate => {
                    let (regular, summer) = Self::resolve_enrollment_certificate_actions(portal);
                    if use_summer_fallback {
                        summer
                    } else {
                        regular
                    }
                }
                crate::sigaa_documents::HtmlDocumentKind::GradesReport => {
                    let re = Regex::new(
                        r#"(?i)(menu_form_menu_discente_discente_menu:A\]#\{[^}]*(?:consultarNotas|relatorioNotasAluno[^}]*gerarRelatorio|gerarRelatorio)[^}]*\})"#,
                    );
                    re.ok()
                        .and_then(|r| r.captures(portal))
                        .and_then(|c| c.get(1))
                        .map(|m| m.as_str().to_string())
                        .unwrap_or_else(|| {
                            "menu_form_menu_discente_discente_menu:A]#{ relatorioNotasAluno.gerarRelatorio }"
                                .to_string()
                        })
                }
            }
        };

        let mut last_error: Option<String> = None;
        let mut try_summer_fallback = false;

        for attempt in 0..3 {
            if attempt > 0 && !try_summer_fallback {
                if let Ok(reloaded) = Self::reload_portal_discente(&active_client).await {
                    page_html = reloaded;
                }
            }

            let mut action = resolve_action(&page_html, try_summer_fallback);
            if attempt == 1 && !try_summer_fallback && action.contains(' ') {
                action = action.replace(' ', "");
            }

            let (vs, id_val) = Self::extract_portal_viewstate_and_id(&page_html);
            let mut form_data = HashMap::new();
            form_data.insert("menu:form_menu_discente", "menu:form_menu_discente");
            if !id_val.is_empty() {
                form_data.insert("id", &id_val);
            }
            form_data.insert("jscook_action", &action);
            form_data.insert("javax.faces.ViewState", &vs);

            let res = active_client
                .post(DISCENTE_URL)
                .header(REFERER, DISCENTE_URL)
                .form(&form_data)
                .send()
                .await
                .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;

            crate::http_error::check_http_status("SIGAA", res.status())?;
            let final_url = res.url().to_string();
            let raw_bytes = res
                .bytes()
                .await
                .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;
            let raw_html = crate::sigaa_documents::decode_sigaa_html_bytes(&raw_bytes);

            if let Some(portal_msg) = Self::extract_sigaa_portal_errors(&raw_html) {
                if kind == crate::sigaa_documents::HtmlDocumentKind::EnrollmentCertificate
                    && !try_summer_fallback
                    && Self::is_no_current_enrollment_error(&portal_msg)
                {
                    log::info!(
                        "[SigaaClient] Sem matrícula no período regular; tentando atestado de turma de férias."
                    );
                    last_error = Some(portal_msg);
                    try_summer_fallback = true;
                    if raw_html.contains("menu:form_menu_discente")
                        && raw_html.contains("javax.faces.ViewState")
                    {
                        page_html = raw_html;
                    } else if let Ok(reloaded) = Self::reload_portal_discente(&active_client).await
                    {
                        page_html = reloaded;
                    }
                    continue;
                }
                Self::update_or_clear_session_cache(&active_client, Some(raw_html)).await;
                return Err(if try_summer_fallback {
                    last_error.unwrap_or(portal_msg)
                } else {
                    portal_msg
                });
            }

            match crate::sigaa_documents::validate_report_html(&raw_html, kind) {
                Ok(()) => {
                    let prepared = match kind {
                        crate::sigaa_documents::HtmlDocumentKind::EnrollmentCertificate => {
                            crate::sigaa_documents::prefill_schedule_grid_from_scripts(&raw_html)
                        }
                        crate::sigaa_documents::HtmlDocumentKind::GradesReport => raw_html,
                    };
                    let inlined = crate::sigaa_documents::inline_sigaa_resources(
                        &active_client,
                        &prepared,
                        &final_url,
                    )
                    .await;
                    let sanitized =
                        crate::sigaa_documents::sanitize_and_prepare_print_html(&inlined);

                    Self::update_or_clear_session_cache(&active_client, None).await;
                    return Ok(sanitized);
                }
                Err(err) => {
                    log::warn!(
                        "[SigaaClient] Validação HTML falhou (tentativa {}, action='{}', bytes={}, url={})",
                        attempt + 1,
                        action,
                        raw_bytes.len(),
                        final_url
                    );
                    if try_summer_fallback {
                        break;
                    }
                    last_error = Some(err);
                    if attempt >= 1 {
                        break;
                    }
                }
            }
        }

        Self::update_or_clear_session_cache(&active_client, None).await;
        Err(last_error
            .unwrap_or_else(|| format!("Não foi possível emitir o relatório {}.", kind.label())))
    }

    /// Extrai parâmetros do formulário de autenticação CAS SSO
    pub fn extract_cas_form_params(html: &str) -> Result<(String, String, String, String), String> {
        let lt_re = Regex::new(r#"name="lt"\s+value="([^"]+)""#).map_err(|e| e.to_string())?;
        let exec_re =
            Regex::new(r#"name="execution"\s+value="([^"]+)""#).map_err(|e| e.to_string())?;
        let event_re =
            Regex::new(r#"name="_eventId"\s+value="([^"]+)""#).map_err(|e| e.to_string())?;
        let action_re = Regex::new(r#"<form[^>]*action="([^"]+)""#).map_err(|e| e.to_string())?;

        let lt = lt_re
            .captures(html)
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string())
            .ok_or_else(|| {
                log::warn!("[SigaaClient] Token 'lt' não encontrado no formulário CAS.");
                "O portal de login da UnB está instável ou em manutenção. Tente novamente em alguns instantes.".to_string()
            })?;

        let execution = exec_re
            .captures(html)
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string())
            .ok_or_else(|| {
                log::warn!("[SigaaClient] Campo 'execution' não encontrado no formulário CAS.");
                "O portal de login da UnB está instável ou em manutenção. Tente novamente em alguns instantes.".to_string()
            })?;

        let event_id = event_re
            .captures(html)
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string())
            .unwrap_or_else(|| "submit".to_string());

        let raw_action = action_re
            .captures(html)
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string())
            .unwrap_or_else(|| "/sso-server/login".to_string());

        let action_url = if raw_action.starts_with("https://autenticacao.unb.br/") {
            raw_action
        } else if raw_action.starts_with('/') {
            format!("https://autenticacao.unb.br{}", raw_action)
        } else {
            return Err("Ação do formulário CAS com host inválido ou não seguro.".to_string());
        };

        Ok((action_url, lt, execution, event_id))
    }

    /// Extrai o aviso institucional de `telaAvisoLogon.jsf` como um item para o feed
    pub fn extract_aviso_logon(html: &str) -> Option<FeedItem> {
        let title_re = Regex::new(r"<h2>(.*?)</h2>").ok()?;
        let body_re = Regex::new(r"<p><span[^>]*>(.*?)</span></p>").ok()?;

        let title_match = title_re.captures(html).and_then(|c| c.get(1))?;
        let raw_title = decode_html_entities(title_match.as_str().trim());

        let raw_body = if let Some(cap) = body_re.captures(html).and_then(|c| c.get(1)) {
            let stripped = Regex::new(r"<[^>]+>")
                .unwrap()
                .replace_all(cap.as_str(), " ");
            let clean = Regex::new(r"\s+").unwrap().replace_all(&stripped, " ");
            decode_html_entities(clean.trim())
        } else {
            "Comunicado institucional exibido no acesso ao SIGAA.".to_string()
        };

        let now_iso = chrono::Utc::now().to_rfc3339();

        Some(FeedItem {
            id: format!("sigaa-aviso-{}", fnv1a_hash(&raw_title)),
            platform: PlatformType::Sigaa,
            title: raw_title,
            content: raw_body,
            course_name: "Aviso Geral UnB".into(),
            course_code: Some("SIGAA".into()),
            author: Some("STI / Reitoria UnB".into()),
            item_type: FeedItemType::Post,
            created_at: now_iso,
            due_date: None,
            is_completed: Some(false),
            external_url: Some(DISCENTE_URL.into()),
            attachments: None,
        })
    }

    /// Extrai dados do formulário de confirmação de `telaAvisoLogon.jsf` para avançar
    pub fn extract_aviso_form_submit(
        html: &str,
        base_url: &str,
    ) -> Result<(String, HashMap<String, String>), String> {
        let form_re = Regex::new(r#"<form[^>]*id="([^"]+)"[^>]*action="([^"]+)""#)
            .map_err(|e| e.to_string())?;
        let viewstate_re = Regex::new(r#"id="javax\.faces\.ViewState"[^>]*value="([^"]+)""#)
            .map_err(|e| e.to_string())?;
        let btn_re = Regex::new(r#"type="submit"[^>]*name="([^"]+)"[^>]*value="([^"]+)""#)
            .map_err(|e| e.to_string())?;

        let form_cap = form_re
            .captures(html)
            .ok_or_else(|| "Formulário não encontrado em telaAvisoLogon.jsf".to_string())?;

        let form_id = form_cap
            .get(1)
            .map(|m| m.as_str())
            .unwrap_or("")
            .to_string();
        let raw_action = form_cap
            .get(2)
            .map(|m| m.as_str())
            .unwrap_or("")
            .to_string();

        let viewstate = viewstate_re
            .captures(html)
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string())
            .unwrap_or_else(|| "j_id1".to_string());

        let (btn_name, btn_val) = if let Some(btn_cap) = btn_re.captures(html) {
            (
                btn_cap
                    .get(1)
                    .map(|m| m.as_str().to_string())
                    .unwrap_or_default(),
                btn_cap
                    .get(2)
                    .map(|m| m.as_str().to_string())
                    .unwrap_or_else(|| "Continuar >>".to_string()),
            )
        } else {
            (
                format!("{}:j_id_jsp_continuar", form_id),
                "Continuar >>".to_string(),
            )
        };

        let action_url = if raw_action.starts_with("http") {
            raw_action
        } else if raw_action.starts_with('/') {
            format!("https://sigaa.unb.br{}", raw_action)
        } else {
            base_url.to_string()
        };

        let mut params = HashMap::new();
        params.insert(form_id.clone(), form_id);
        params.insert(btn_name, btn_val);
        params.insert("javax.faces.ViewState".into(), viewstate);

        Ok((action_url, params))
    }

    /// Realiza o parse das turmas do semestre atual, atividades e atualizações do portal discente
    pub fn parse_discente_html(html: &str) -> Result<(Vec<FeedItem>, Vec<Course>), String> {
        let mut courses = Vec::new();
        let mut items = Vec::new();

        let semester_td_re = Regex::new(
            r#"(?is)<td\b[^>]*colspan=["']?5["']?[^>]*style=["'][^"']*background:[^"']*["'][^>]*>([^<]*(?:<(?:b|strong|span|font)[^>]*>[^<]*</(?:b|strong|span|font)>[^<]*)*)</td>"#,
        )
        .unwrap();
        let semester_token_re = Regex::new(r"\b(20\d{2}\.[1-4])\b").unwrap();
        let semester_headers: Vec<(usize, String)> = semester_td_re
            .captures_iter(html)
            .filter_map(|c| {
                let m = c.get(0)?;
                let inner = c.get(1)?.as_str();
                let sem = semester_token_re
                    .captures(inner)?
                    .get(1)?
                    .as_str()
                    .to_string();
                Some((m.start(), sem))
            })
            .collect();
        let fallback_semester = semester_headers
            .first()
            .map(|(_, sem)| sem.clone())
            .unwrap_or_else(fallback_current_semester);

        // 2. Extração das turmas matriculadas
        // A célula de horário do SIGAA contém markup extra (img "ajuda.gif" com popup
        // dos dias/horários) e fecha </center> e </td> em linhas separadas — por isso
        // o grupo 3 captura até </center> de forma permissiva e é limpo logo abaixo.
        let course_row_re = Regex::new(
            r#"(?s)<form id="form_acessarTurmaVirtual[^"]*"[^>]*>.*?<a [^>]*onclick=(?:"[^"]*frontEndIdTurma[^"]*"|'[^']*frontEndIdTurma[^']*')>(.*?)</a>.*?<td class="info"[^>]*style="text-align:left">([^<]+)</td>\s*<td class="info"><center>(.*?)</center>\s*</td>(.*?)(?:<td colspan="5" id="linha_(\d+)")"#,
        )
        .unwrap();
        let schedule_prefix_re = Regex::new(
            r"([2-7]{1,6}[MTN][1-6]{1,6})(?:\s*(\(\d{2}/\d{2}/\d{4}\s*-\s*\d{2}/\d{2}/\d{4}\)))?",
        )
        .unwrap();
        let tag_strip_re = Regex::new(r#"<[^>]+>"#).unwrap();
        let turma_explicit_re = Regex::new(r"(?i)TURMA\s*[-–]?\s*([0-9]{1,3})").unwrap();
        let turma_short_re = Regex::new(r"(?i)\bT[-\s]?([0-9]{1,2})\s*$").unwrap();

        for cap in course_row_re.captures_iter(html) {
            let row_start = cap.get(0).map(|m| m.start()).unwrap_or(0);
            let course_semester = semester_headers
                .iter()
                .rev()
                .find(|(pos, _)| *pos < row_start)
                .map(|(_, sem)| sem.clone())
                .unwrap_or_else(|| fallback_semester.clone());
            let matched_name = cap.get(1).map(|m| m.as_str()).unwrap_or("");
            let clean_name = tag_strip_re
                .replace_all(matched_name, "")
                .trim()
                .to_string();
            let raw_name = clean_name.as_str();
            let raw_local = cap.get(2).map(|m| m.as_str()).unwrap_or("").trim();
            let raw_horario = cap.get(3).map(|m| m.as_str()).unwrap_or("").trim();
            let _row_tail = cap.get(4).map(|m| m.as_str()).unwrap_or("");
            let turma_id = cap.get(5).map(|m| m.as_str()).unwrap_or("").trim();

            let course_name = decode_html_entities(raw_name);
            let classroom = decode_html_entities(raw_local);

            // Limpa o HTML do horário (tag_strip + decode) e mantém todos os blocos
            // "TOKEN (dd/mm/aaaa - dd/mm/aaaa)", descartando o texto do popup de ajuda
            let horario_clean = decode_html_entities(
                &tag_strip_re
                    .replace_all(raw_horario, "")
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" "),
            );
            let schedule_blocks: Vec<String> = schedule_prefix_re
                .captures_iter(&horario_clean)
                .map(|c| match c.get(2) {
                    Some(dates) => format!("{} {}", c.get(1).unwrap().as_str(), dates.as_str()),
                    None => c.get(1).unwrap().as_str().to_string(),
                })
                .collect();
            let schedule = if schedule_blocks.is_empty() {
                horario_clean.trim().to_string()
            } else {
                schedule_blocks.join(" ")
            };

            // As faltas devem ser obtidas estritamente do Mapa de Frequências (AVA) ou do Boletim (Minhas Notas)
            let absences: Option<u32> = None;

            // Número da turma SIGAA (ex.: "CÁLCULO 2 - TURMA 3" ou sufixo "T3")
            let turma_label = if let Some(c) = turma_explicit_re.captures(raw_name) {
                Some(format!("Turma {}", c.get(1).unwrap().as_str()))
            } else {
                turma_short_re
                    .captures(raw_name)
                    .map(|c| format!("Turma {}", c.get(1).unwrap().as_str()))
            };

            let course_code = course_name.clone();

            let credits = Self::estimate_credits_from_schedule(&schedule, &course_semester);
            let hours_per_class = Self::estimate_hours_per_class_from_schedule(&schedule);
            let max_absences = Some(Self::calculate_max_absences_for_course(
                credits,
                hours_per_class,
            ));

            courses.push(Course {
                id: format!("sigaa-{}", turma_id),
                code: course_code,
                name: course_name,
                semester: course_semester,
                platform: PlatformType::Sigaa,
                professor: None,
                classroom: Some(classroom),
                schedule: Some(schedule),
                class_group: turma_label,
                unread_count: Some(0),
                pending_assignments_count: Some(0),
                url: Some(DISCENTE_URL.into()),
                absences,
                max_absences,
                teaching_plan: None,
                documents: Vec::new(),
            });
        }

        // 3. Extração das atividades do semestre ("Minhas atividades")
        let ativ_re = Regex::new(
            r#"(?s)(\d{2}/\d{2}/\d{4})\s*</font>\s*</td>\s*<td>\s*<small>\s*<font[^>]*>\s*([^<]+)<br>\s*<strong>([^<]+)</strong>\s*([^<]+)"#,
        )
        .unwrap();

        for cap in ativ_re.captures_iter(html) {
            let raw_date = cap.get(1).map(|m| m.as_str()).unwrap_or("").trim();
            let raw_course = cap.get(2).map(|m| m.as_str()).unwrap_or("").trim();
            let raw_type = cap.get(3).map(|m| m.as_str()).unwrap_or("").trim();
            let raw_name = cap.get(4).map(|m| m.as_str()).unwrap_or("").trim();

            let course_name = decode_html_entities(raw_course);
            let ativ_type = decode_html_entities(raw_type);
            let ativ_name = decode_html_entities(raw_name);

            let title = format!("{} {}", ativ_type, ativ_name).trim().to_string();
            let content = format!("{} - {}: {}", course_name, ativ_type, ativ_name);

            let due_date_iso = parse_br_date_to_iso(raw_date, true);
            let created_at_iso = parse_br_date_to_iso(raw_date, false);

            items.push(FeedItem {
                id: format!(
                    "sigaa-ativ-{}",
                    fnv1a_hash(&format!("{}-{}-{}", course_name, title, raw_date))
                ),
                platform: PlatformType::Sigaa,
                title,
                content,
                course_name: course_name.clone(),
                course_code: Some(course_name),
                author: None,
                item_type: FeedItemType::Assignment,
                created_at: created_at_iso,
                due_date: Some(due_date_iso),
                is_completed: Some(false),
                external_url: Some(DISCENTE_URL.into()),
                attachments: None,
            });
        }

        // 4. Extração das atualizações de turmas ("atualizacoes-turma" rotator)
        let rotator_re = Regex::new(
            r#"(?s)(\d{2}/\d{2}/\d{4})\s*-\s*<a [^>]*onclick="[^"]*idTurma[^"]*">([^<]+)</a>\s*</td>\s*</tr>\s*<tr>\s*<td>([^<]+)</td>"#,
        )
        .unwrap();

        for cap in rotator_re.captures_iter(html) {
            let raw_date = cap.get(1).map(|m| m.as_str()).unwrap_or("").trim();
            let raw_course = cap.get(2).map(|m| m.as_str()).unwrap_or("").trim();
            let raw_content = cap.get(3).map(|m| m.as_str()).unwrap_or("").trim();

            let course_full = decode_html_entities(raw_course);
            let content = decode_html_entities(raw_content);

            // Extrai o nome da disciplina removendo o sufixo "(2026.2)"
            let course_name = if let Some(idx) = course_full.find('(') {
                course_full[..idx].trim().to_string()
            } else {
                course_full.clone()
            };

            // Título completo — a UI trunca visualmente quando falta espaço
            let title = content.clone();

            let created_at_iso = parse_br_date_to_iso(raw_date, false);

            let is_assignment = content.to_lowercase().contains("prova")
                || content.to_lowercase().contains("trabalho")
                || content.to_lowercase().contains("tarefa");

            items.push(FeedItem {
                id: format!(
                    "sigaa-update-{}",
                    fnv1a_hash(&format!("{}-{}-{}", course_name, content, raw_date))
                ),
                platform: PlatformType::Sigaa,
                title,
                content,
                course_name: course_name.clone(),
                course_code: Some(course_name),
                author: None,
                item_type: if is_assignment {
                    FeedItemType::Assignment
                } else {
                    FeedItemType::Post
                },
                created_at: created_at_iso,
                due_date: None,
                is_completed: Some(false),
                external_url: Some(DISCENTE_URL.into()),
                attachments: None,
            });
        }

        // 5. Notícias gerais da instituição ("Mural SIGAA") foram desativadas
        // para manter o feed focado exclusivamente nas turmas e atividades do discente.

        // Ordena itens do feed por data decrescente
        items.sort_by(|a, b| b.created_at.cmp(&a.created_at));

        Ok((items, courses))
    }
}

/// Converte data brasileira "dd/mm/aaaa" para string ISO 8601 (RFC 3339) com validação de calendário
fn parse_br_date_to_iso(date_str: &str, end_of_day: bool) -> String {
    if let Ok(date) = chrono::NaiveDate::parse_from_str(date_str.trim(), "%d/%m/%Y") {
        if end_of_day {
            format!("{}T23:59:59Z", date)
        } else {
            format!("{}T12:00:00Z", date)
        }
    } else {
        chrono::Utc::now().to_rfc3339()
    }
}

/// Função de hash FNV-1a simples e rápida para identificadores estáveis
fn fnv1a_hash(s: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

/// Decodifica entidades HTML comuns em páginas legadas do SIGAA
fn decode_html_entities(input: &str) -> String {
    input
        .replace("&ccedil;", "ç")
        .replace("&Ccedil;", "Ç")
        .replace("&atilde;", "ã")
        .replace("&Atilde;", "Ã")
        .replace("&otilde;", "õ")
        .replace("&Otilde;", "Õ")
        .replace("&aacute;", "á")
        .replace("&Aacute;", "Á")
        .replace("&eacute;", "é")
        .replace("&Eacute;", "É")
        .replace("&iacute;", "í")
        .replace("&Iacute;", "Í")
        .replace("&oacute;", "ó")
        .replace("&Oacute;", "Ó")
        .replace("&uacute;", "ú")
        .replace("&Uacute;", "Ú")
        .replace("&acirc;", "â")
        .replace("&Acirc;", "Â")
        .replace("&ecirc;", "ê")
        .replace("&Ecirc;", "Ê")
        .replace("&icirc;", "î")
        .replace("&Icirc;", "Î")
        .replace("&ocirc;", "ô")
        .replace("&Ocirc;", "Ô")
        .replace("&ucirc;", "û")
        .replace("&Ucirc;", "Û")
        .replace("&#231;", "ç")
        .replace("&#199;", "Ç")
        .replace("&#227;", "ã")
        .replace("&#195;", "Ã")
        .replace("&#245;", "õ")
        .replace("&#213;", "Õ")
        .replace("&#225;", "á")
        .replace("&#193;", "Á")
        .replace("&#233;", "é")
        .replace("&#201;", "É")
        .replace("&#237;", "í")
        .replace("&#205;", "Í")
        .replace("&#243;", "ó")
        .replace("&#211;", "Ó")
        .replace("&#250;", "ú")
        .replace("&#218;", "Ú")
        .replace("&#226;", "â")
        .replace("&#194;", "Â")
        .replace("&#234;", "ê")
        .replace("&#202;", "Ê")
        .replace("&#244;", "ô")
        .replace("&#212;", "Ô")
        .replace("&#170;", "ª")
        .replace("&#186;", "º")
        .replace("&ordm;", "º")
        .replace("&ordf;", "ª")
        .replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#150;", "–")
        .replace("&amp;", "&")
}

/// Codifica bytes em base64 padrão (RFC 4648) usando a crate `base64`
pub fn base64_encode(data: &[u8]) -> String {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD.encode(data)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_extract_cas_form_params() {
        let html = r##"
            <form id="login-form" action="/sso-server/login;jsessionid=123?service=sigaa" method="post">
                <input type="hidden" name="lt" value="LT-999-abc"/>
                <input type="hidden" name="execution" value="e1s1"/>
                <input type="hidden" name="_eventId" value="submit"/>
            </form>
        "##;

        let (action, lt, execution, event_id) = SigaaClient::extract_cas_form_params(html).unwrap();
        assert_eq!(
            action,
            "https://autenticacao.unb.br/sso-server/login;jsessionid=123?service=sigaa"
        );
        assert_eq!(lt, "LT-999-abc");
        assert_eq!(execution, "e1s1");
        assert_eq!(event_id, "submit");
    }

    #[test]
    fn test_extract_aviso_form_submit() {
        let html = r##"
            <form id="j_id_aviso" name="j_id_aviso" action="/sigaa/telaAvisoLogon.jsf" method="post">
                <input type="hidden" name="j_id_aviso" value="j_id_aviso"/>
                <input type="hidden" name="javax.faces.ViewState" id="javax.faces.ViewState" value="j_id1"/>
                <input type="submit" name="j_id_aviso:btn" value="Continuar &gt;&gt;"/>
            </form>
        "##;

        let (action, params) = SigaaClient::extract_aviso_form_submit(
            html,
            "https://sigaa.unb.br/sigaa/telaAvisoLogon.jsf",
        )
        .unwrap();
        assert_eq!(action, "https://sigaa.unb.br/sigaa/telaAvisoLogon.jsf");
        assert_eq!(params.get("j_id_aviso").unwrap(), "j_id_aviso");
        assert_eq!(params.get("javax.faces.ViewState").unwrap(), "j_id1");
        assert_eq!(params.get("j_id_aviso:btn").unwrap(), "Continuar &gt;&gt;");
    }

    #[test]
    fn test_parse_discente_html() {
        let html = r##"
            <table>
                <tr>
                    <td colspan="5" style="background: #C8D5EC; font-weight: bold; padding: 2px 0 2px 5px;">
                        2026.2
                    </td>
                </tr>
                <tr class="odd">
                    <td class="descricao">
                        <form id="form_acessarTurmaVirtual" name="form_acessarTurmaVirtual" method="post" action="/sigaa/portais/discente/discente.jsf">
                            <a href="#" onclick="if(typeof jsfcljs == 'function'){jsfcljs(document.getElementById('form_acessarTurmaVirtual'),{'frontEndIdTurma':'ABC'},'');}return false">FISICA 2</a>
                        </form>
                    </td>
                    <td class="info" style="text-align:left">BSA S B1 34/10</td>
                    <td class="info"><center>35T45 (10/08/2026 - 14/12/2026)



                                                <img src="/shared/img/geral/ajuda.gif" onMouseOver="document.getElementById('ajuda297063').style.visibility = 'visible';" onMouseOut="document.getElementById('ajuda297063').style.visibility = 'hidden';" border="0" >
<span style="position: absolute;">
	<div class="popUp"style="width: 190px; " onMouseOut="document.getElementById('ajuda297063').style.visibility = 'hidden';"id="ajuda297063">


                                                Ter&#231;a-feira 10:00 &#224;s 11:50<br />Quinta-feira 10:00 &#224;s 11:50  <br />
                                                </div>
</span>


                                        </center>
                                    </td>
                </tr>
                <tr>
                    <td colspan="5" id="linha_1614531" style="display: none;"></td>
                </tr>
            </table>

            <table>
                <tr class="odd">
                    <td class="descricao">
                        <form id="form_acessarTurmaVirtualj_id_1" name="form_acessarTurmaVirtualj_id_1" method="post" action="/sigaa/portais/discente/discente.jsf">
                            <a href="#" onclick="if(typeof jsfcljs == 'function'){jsfcljs(document.getElementById('form_acessarTurmaVirtualj_id_1'),{'frontEndIdTurma':'DEF'},'');}return false">CALCULO 3</a>
                        </form>
                    </td>
                    <td class="info" style="text-align:left">ICC BT 027</td>
                    <td class="info"><center>235M34



                                                <img src="/shared/img/geral/ajuda.gif" border="0" >
<span style="position: absolute;">
	<div class="popUp"style="width: 190px; ">


                                                Segunda-feira 10:00 &#224;s 11:50<br />
                                                </div>
</span>

                                        </center>
                                    </td>
                </tr>
                <tr>
                    <td colspan="5" id="linha_1614132" style="display: none;"></td>
                </tr>
            </table>

            <div id="atualizacoes-turma">
                <table>
                    <tr>
                        <td>
                            10/09/2026 - 
                            <a href="#" onclick="jsfcljs(..., {'idTurma':'1614531'})">FISICA 2 (2026.2)</a>
                        </td>
                    </tr>
                    <tr>
                        <td>Novo Vídeo: Linhas de fluxo</td>
                    </tr>
                </table>
            </div>

            <table>
                <tbody>
                    <tr>
                        <td>22/09/2026</font></td>
                        <td><small><font color="gray">FISICA 2<br><strong>Avaliação:</strong> 1ª Avaliação</small></td>
                    </tr>
                </tbody>
            </table>
        "##;

        let (items, courses) = SigaaClient::parse_discente_html(html).unwrap();

        assert_eq!(courses.len(), 2);
        assert_eq!(courses[0].id, "sigaa-1614531");
        assert_eq!(courses[0].name, "FISICA 2");
        assert_eq!(courses[0].semester, "2026.2");
        assert_eq!(courses[0].classroom.as_deref(), Some("BSA S B1 34/10"));
        assert_eq!(
            courses[0].schedule.as_deref(),
            Some("35T45 (10/08/2026 - 14/12/2026)")
        );
        assert_eq!(courses[0].max_absences, Some(7));

        // Segunda turma com célula de horário sem intervalo de datas
        assert_eq!(courses[1].id, "sigaa-1614132");
        assert_eq!(courses[1].name, "CALCULO 3");
        assert_eq!(courses[1].schedule.as_deref(), Some("235M34"));
        assert_eq!(courses[1].max_absences, Some(11));

        assert_eq!(items.len(), 2);
        let ativ = items
            .iter()
            .find(|i| matches!(i.item_type, FeedItemType::Assignment))
            .unwrap();
        assert_eq!(ativ.course_name, "FISICA 2");
        assert_eq!(ativ.title, "Avaliação: 1ª Avaliação");
        assert_eq!(ativ.due_date.as_deref(), Some("2026-09-22T23:59:59Z"));
        // Garante que nenhum item de Mural SIGAA foi extraído
        assert!(!items.iter().any(|i| i.course_name == "Mural SIGAA"));
    }

    #[test]
    fn test_parse_discente_html_ignores_mural_sigaa() {
        let html_with_mural = r##"
            <script type="text/javascript">
                var fcontent = new Array();
                fcontent[0] = "<span class=\"noticia-destaque\"><a id=\"noticia_1\" href=\"#\">Comunicado Importante</a></span><br><span class=\"descricao\"><a id=\"noticia_desc_1\" href=\"#\">Texto da noticia geral da UnB</a></span>";
            </script>
        "##;
        let (items, courses) = SigaaClient::parse_discente_html(html_with_mural).unwrap();
        assert_eq!(courses.len(), 0);
        assert_eq!(items.len(), 0);
        assert!(!items.iter().any(|i| i.course_name == "Mural SIGAA"));
    }

    #[test]
    fn test_apply_offer_link_preenche_codigo_turma_docente() {
        use crate::grade_scraper::{ScrapedClass, ScrapedDiscipline};

        let offer = vec![ScrapedDiscipline {
            code: "IFD0175".into(),
            name: "FÍSICA 2".into(),
            department_id: "123".into(),
            acronym: None,
            acronyms: vec![],
            classes: vec![
                ScrapedClass {
                    id: "IFD0175-01".into(),
                    discipline_code: "IFD0175".into(),
                    discipline_name: "FÍSICA 2".into(),
                    class_code: "01".into(),
                    teachers: vec!["Prof. Maria Ida".into()],
                    classroom: "BSA S B1 34/09".into(),
                    schedule_code: "24T34".into(),
                    schedule_description: None,
                    date_range: None,
                    schedule_slots: vec![],
                    vacancies: None,
                    occupied: None,
                },
                ScrapedClass {
                    id: "IFD0175-02".into(),
                    discipline_code: "IFD0175".into(),
                    discipline_name: "FÍSICA 2".into(),
                    class_code: "02".into(),
                    teachers: vec!["Prof. Ricardo Jacobi".into()],
                    classroom: "BSA S B1 34/10".into(),
                    schedule_code: "35T45".into(),
                    schedule_description: None,
                    date_range: None,
                    schedule_slots: vec![],
                    vacancies: None,
                    occupied: None,
                },
            ],
        }];

        let mut courses = vec![Course {
            id: "sigaa-1614531".into(),
            code: "FISICA 2".into(),
            name: "FISICA 2".into(),
            semester: "2026.2".into(),
            platform: crate::models::PlatformType::Sigaa,
            professor: None,
            classroom: Some("BSA S B1 34/10".into()),
            schedule: Some("35T45 (10/08/2026 - 14/12/2026)".into()),
            class_group: None,
            unread_count: Some(0),
            pending_assignments_count: Some(0),
            url: None,
            absences: Some(0),
            max_absences: None,
            teaching_plan: None,
            documents: Vec::new(),
        }];

        SigaaClient::apply_offer_link(&mut courses, &offer);

        // Nome sem acento casa com "FÍSICA 2"; mesma sala desambigua a turma
        assert_eq!(courses[0].code, "IFD0175");
        assert_eq!(courses[0].class_group.as_deref(), Some("Turma 2"));
        assert_eq!(courses[0].professor.as_deref(), Some("Ricardo Jacobi"));
        // 35T45 -> 4 créditos -> regra UnB: créditos * 2 - 1 = 7 faltas
        assert_eq!(courses[0].max_absences, Some(7));

        // Sem candidato na oferta: nada muda
        let mut other = vec![Course {
            id: "sigaa-9".into(),
            code: "X".into(),
            name: "DISCIPLINA INEXISTENTE".into(),
            semester: "2026.2".into(),
            platform: crate::models::PlatformType::Sigaa,
            professor: None,
            classroom: None,
            schedule: Some("35T45".into()),
            class_group: None,
            unread_count: Some(0),
            pending_assignments_count: Some(0),
            url: None,
            absences: Some(0),
            max_absences: None,
            teaching_plan: None,
            documents: Vec::new(),
        }];
        SigaaClient::apply_offer_link(&mut other, &offer);
        assert!(other[0].professor.is_none());
        assert!(other[0].class_group.is_none());
        assert_eq!(other[0].code, "X");
    }

    #[test]
    fn test_decode_html_entities_order() {
        assert_eq!(decode_html_entities("&amp;lt;"), "&lt;");
        assert_eq!(decode_html_entities("&lt;b&gt;UnB&lt;/b&gt;"), "<b>UnB</b>");
        assert_eq!(decode_html_entities("Aten&ccedil;&atilde;o"), "Atenção");
    }

    #[test]
    fn test_parse_br_date_to_iso() {
        assert_eq!(
            parse_br_date_to_iso("22/09/2026", true),
            "2026-09-22T23:59:59Z"
        );
        assert_eq!(
            parse_br_date_to_iso("22/09/2026", false),
            "2026-09-22T12:00:00Z"
        );
        // Data inválida cai no fallback sem pânico
        let invalid = parse_br_date_to_iso("32/13/2026", true);
        assert!(!invalid.is_empty());
    }

    #[tokio::test]
    #[ignore]
    async fn test_live_sync_sigaa() {
        if let (Ok(mat), Ok(pwd)) = (
            std::env::var("SIGAA_MATRICULA"),
            std::env::var("SIGAA_SENHA"),
        ) {
            let client = SigaaClient::new();
            let (page_html, _) = client.login_to_portal(&mat, &pwd).await.unwrap();
            std::fs::write("/tmp/discente_portal.html", &page_html).ok();

            let payload = client
                .fetch_discente_profile_and_historico(&mat, &pwd)
                .await
                .unwrap();
            println!("Profile: {:?}", payload.profile);
            println!("Has PDF: {}", payload.pdf_base64.is_some());
        }
    }

    #[test]
    fn test_parse_discente_profile() {
        let html = r##"
            <div id="agenda-docente">
                <h4> Dados Institucionais </h4>
                <table>
                    <tr>
                        <td> Matrícula: </td>
                        <td> 202000000 </td>
                    </tr>
                    <tr>
                        <td valign="top"> Curso: </td>
                        <td> ENGENHARIA DE COMPUTAÇÃO/CIC - Bacharelado - MT </td>
                    </tr>
                    <tr>
                        <td> Nível: </td>
                        <td> GRADUAÇÃO </td>
                    </tr>
                    <tr>
                        <td> Status: </td>
                        <td> ATIVO </td>
                    </tr>
                    <tr>
                        <td> Entrada: </td>
                        <td> 2022.1</td>
                    </tr>
                </table>
                <table>
                    <tr>
                        <td><acronym title="IRA">IRA:</acronym></td>
                        <td><div>3.6238</div></td>
                        <td><acronym title="MP">MP:</acronym></td>
                        <td><div>3.5493</div></td>
                    </tr>
                    <tr>
                        <td> CH. Obrigatória Pendente </td>
                        <td align="right"> 990 </td>
                    </tr>
                    <tr>
                        <td> CH. Optativa Pendente </td>
                        <td align="right"> 240 </td>
                    </tr>
                    <tr>
                        <td> CH. Total Currículo </td>
                        <td align="right"> 3480 </td>
                    </tr>
                    <tr>
                        <td> CH. Complementar Pendente </td>
                        <td align="right"> 0 </td>
                    </tr>
                    <tr>
                        <td colspan="2"> 65% Integralizado </td>
                    </tr>
                </table>
            </div>
        "##;

        let profile = SigaaClient::parse_discente_profile(html, "202000000");
        assert_eq!(profile.matricula, "202000000");
        assert_eq!(profile.course, "ENGENHARIA DE COMPUTAÇÃO");
        // Turno anexado pelo SIGAA ao campo Curso (último segmento após " - ")
        assert_eq!(profile.shift.as_deref(), Some("MT"));
        assert_eq!(profile.level, "GRADUAÇÃO");
        assert_eq!(profile.status, "ATIVO");
        assert_eq!(profile.admission_semester, "2022.1");
        assert_eq!(profile.ira, Some(3.6238));
        assert_eq!(profile.mp, Some(3.5493));
        assert_eq!(profile.pending_mandatory_hours, Some(990));
        assert_eq!(profile.pending_elective_hours, Some(240));

        // Suporta vírgula decimal pt-BR (ex: "3,6238")
        let html_comma = html.replace("3.6238", "3,6238").replace("3.5493", "3,5493");
        let profile_comma = SigaaClient::parse_discente_profile(&html_comma, "202000000");
        assert_eq!(profile_comma.ira, Some(3.6238));
        assert_eq!(profile_comma.mp, Some(3.5493));
        assert_eq!(profile_comma.total_curriculum_hours, Some(3480));
        assert_eq!(profile_comma.pending_complementary_hours, Some(0));
        assert_eq!(profile_comma.completed_percentage, Some(65.0));
    }

    #[test]
    fn test_parse_discente_profile_shift() {
        // Turno explícito de curso ofertado em diurno e noturno: é o que
        // impede o casamento com o curso homônimo de outro turno no catálogo.
        let html_noturno = r##"
            <div id="agenda-docente">
                <table>
                    <tr>
                        <td valign="top"> Curso: </td>
                        <td> FARMÁCIA/CBC - Bacharelado - N </td>
                    </tr>
                </table>
            </div>
        "##;
        let profile = SigaaClient::parse_discente_profile(html_noturno, "202000000");
        assert_eq!(profile.course, "FARMÁCIA");
        assert_eq!(profile.shift.as_deref(), Some("N"));

        // Turno entre parênteses e curso sem turno nenhum
        let html_parenteses = r##"
            <div id="agenda-docente">
                <table>
                    <tr>
                        <td valign="top"> Curso: </td>
                        <td> ENFERMAGEM (DIURNO)/CBS - Bacharelado </td>
                    </tr>
                </table>
            </div>
        "##;
        let profile = SigaaClient::parse_discente_profile(html_parenteses, "202000000");
        assert_eq!(profile.course, "ENFERMAGEM");
        assert_eq!(profile.shift.as_deref(), Some("DIURNO"));

        let html_sem_turno = r##"
            <div id="agenda-docente">
                <table>
                    <tr>
                        <td valign="top"> Curso: </td>
                        <td> ADMINISTRAÇÃO/RAV </td>
                    </tr>
                </table>
            </div>
        "##;
        let profile = SigaaClient::parse_discente_profile(html_sem_turno, "202000000");
        assert_eq!(profile.course, "ADMINISTRAÇÃO");
        assert_eq!(profile.shift, None);
    }

    #[test]
    fn test_extract_absences_from_ava_html() {
        let html_label = r#"
            <div id="dados-turma">
                <table>
                    <tr><td>Docente:</td><td>Prof. Fulano</td></tr>
                    <tr><td>Total de Faltas (h):</td><td>4</td></tr>
                </table>
            </div>
        "#;
        assert_eq!(
            SigaaClient::extract_absences_from_ava_html(html_label),
            Some(4)
        );

        let html_span = r#"
            <div class="info-frequencia">
                <span>Faltas:</span> <span>2</span>
            </div>
        "#;
        assert_eq!(
            SigaaClient::extract_absences_from_ava_html(html_span),
            Some(2)
        );

        let html_numero = r#"
            <div>Número de Faltas: <strong>6</strong></div>
        "#;
        assert_eq!(
            SigaaClient::extract_absences_from_ava_html(html_numero),
            Some(6)
        );

        let html_zero = r#"
            <tr><td>Total de Faltas:</td><td>0</td></tr>
        "#;
        assert_eq!(
            SigaaClient::extract_absences_from_ava_html(html_zero),
            Some(0)
        );

        let html_vazio = r#"<div>Nenhum dado encontrado</div>"#;
        assert_eq!(
            SigaaClient::extract_absences_from_ava_html(html_vazio),
            None
        );

        // Teste com a tabela real do extrato de frequência do SIGAA (conforme screenshot do usuário: 3 registros de 2 Falta(s) = 6 faltas)
        let html_tabela_usuario = r#"
            <table class="listagem">
                <thead>
                    <tr><th>Data</th><th>Situação</th></tr>
                </thead>
                <tbody>
                    <tr><td>10/08/2026</td><td>Presente</td></tr>
                    <tr><td>11/08/2026</td><td>Presente</td></tr>
                    <tr><td>13/08/2026</td><td>2 Falta(s)</td></tr>
                    <tr><td>17/08/2026</td><td>Presente</td></tr>
                    <tr><td>18/08/2026</td><td>Presente</td></tr>
                    <tr><td>20/08/2026</td><td>Presente</td></tr>
                    <tr><td>24/08/2026</td><td>Presente</td></tr>
                    <tr><td>25/08/2026</td><td>Presente</td></tr>
                    <tr><td>27/08/2026</td><td>Presente</td></tr>
                    <tr><td>31/08/2026</td><td>Presente</td></tr>
                    <tr><td>01/09/2026</td><td>Presente</td></tr>
                    <tr><td>03/09/2026</td><td>Presente</td></tr>
                    <tr><td>08/09/2026</td><td>Presente</td></tr>
                    <tr><td>10/09/2026</td><td>Presente</td></tr>
                    <tr><td>14/09/2026</td><td>Presente</td></tr>
                    <tr><td>15/09/2026</td><td>Presente</td></tr>
                    <tr><td>17/09/2026</td><td>Presente</td></tr>
                    <tr><td>28/09/2026</td><td>Presente</td></tr>
                    <tr><td>29/09/2026</td><td>Presente</td></tr>
                    <tr><td>01/10/2026</td><td>2 Falta(s)</td></tr>
                    <tr><td>05/10/2026</td><td>Presente</td></tr>
                    <tr><td>06/10/2026</td><td>Presente</td></tr>
                    <tr><td>08/10/2026</td><td>Presente</td></tr>
                    <tr><td>13/10/2026</td><td>Presente</td></tr>
                    <tr><td>15/10/2026</td><td>2 Falta(s)</td></tr>
                    <tr><td>19/10/2026</td><td>Presente</td></tr>
                    <tr><td>20/10/2026</td><td>Presente</td></tr>
                    <tr><td>22/10/2026</td><td>Presente</td></tr>
                    <tr><td>26/10/2026</td><td>Presente</td></tr>
                    <tr><td>27/10/2026</td><td>Presente</td></tr>
                    <tr><td>29/10/2026</td><td>Presente</td></tr>
                    <tr><td>03/11/2026</td><td>Presente</td></tr>
                    <tr><td>05/11/2026</td><td>Presente</td></tr>
                </tbody>
            </table>
        "#;
        assert_eq!(
            SigaaClient::extract_absences_from_ava_html(html_tabela_usuario),
            Some(6)
        );

        // Teste de tabela de frequência onde todas as aulas constam como Presente (0 faltas)
        let html_tabela_presente = r#"
            <table>
                <tr><th>Data</th><th>Situação</th></tr>
                <tr><td>10/08/2026</td><td>Presente</td></tr>
                <tr><td>13/08/2026</td><td>Presente</td></tr>
            </table>
        "#;
        assert_eq!(
            SigaaClient::extract_absences_from_ava_html(html_tabela_presente),
            Some(0)
        );

        // Teste com faltas não-numeradas contendo tags internas (ex: <font> ou <span>)
        let html_tabela_tags = r#"
            <table>
                <tr><th>Data</th><th>Situação</th></tr>
                <tr><td>10/08/2026</td><td><span class="destaque">Falta</span></td></tr>
                <tr><td>13/08/2026</td><td><font color="red">Falta(s)</font></td></tr>
            </table>
        "#;
        assert_eq!(
            SigaaClient::extract_absences_from_ava_html(html_tabela_tags),
            Some(2)
        );

        // Teste com padrão "Falta: 2" ou "Falta (2)"
        let html_parenteses = r#"
            <table>
                <tr><td>01/10/2026</td><td>Falta (2)</td></tr>
                <tr><td>15/10/2026</td><td>Falta: 2</td></tr>
            </table>
        "#;
        assert_eq!(
            SigaaClient::extract_absences_from_ava_html(html_parenteses),
            Some(4)
        );

        // Teste com a tela real do Mapa de Frequências (screenshot do usuário: EPR0068 - ORGANIZAÇÃO INDUSTRIAL)
        // Linha com "4 Falta(s)" e resumo com 28 presenças / 32 aulas
        let html_epr0068 = r#"
            <div id="conteudo">
                <h2>MAPA DE FREQUÊNCIAS</h2>
                <table class="listagem">
                    <thead>
                        <tr><th>Data</th><th>Situação</th></tr>
                    </thead>
                    <tbody>
                        <tr><td>12/08/2026</td><td>Presente</td></tr>
                        <tr><td>19/08/2026</td><td>Presente</td></tr>
                        <tr><td>26/08/2026</td><td>Presente</td></tr>
                        <tr><td>02/09/2026</td><td>Presente</td></tr>
                        <tr><td>09/09/2026</td><td>Presente</td></tr>
                        <tr><td>16/09/2026</td><td>Presente</td></tr>
                        <tr><td>23/09/2026</td><td>Presente</td></tr>
                        <tr><td>30/09/2026</td><td>Presente</td></tr>
                        <tr><td>07/10/2026</td><td>Presente</td></tr>
                        <tr><td>14/10/2026</td><td>Presente</td></tr>
                        <tr><td>21/10/2026</td><td>4 Falta(s)</td></tr>
                        <tr><td>28/10/2026</td><td><span style="color:red">Não Registrada</span></td></tr>
                        <tr><td>04/11/2026</td><td><span style="color:red">Não Registrada</span></td></tr>
                    </tbody>
                </table>
                <p>Presenças Registradas: 28</p>
                <p>Número de Aulas com Registro de Frequência: 32</p>
                <p>Porcentagem de Frequência em relação as Aulas com Registro de Frequência: 87%</p>
            </div>
        "#;
        assert_eq!(
            SigaaClient::extract_absences_from_ava_html(html_epr0068),
            Some(4)
        );

        // Teste apenas com o resumo de frequência (sem a tabela diária)
        let html_resumo_puro = r#"
            <div>
                <h3>MAPA DE FREQUÊNCIAS</h3>
                <p>Presenças Registradas: 28</p>
                <p>Número de Aulas com Registro de Frequência: 32</p>
            </div>
        "#;
        assert_eq!(
            SigaaClient::extract_absences_from_ava_html(html_resumo_puro),
            Some(4)
        );

        // Teste com a tela real do Mapa de Frequências de MAT0027 - CÁLCULO 3 (screenshot do usuário)
        // 3 datas com "2 Falta(s)" (13/08, 01/10, 15/10) e "Presenças Registradas: 92" -> total 6 faltas
        let html_calculo_3 = r#"
            <div id="conteudo">
                <h2>MAPA DE FREQUÊNCIAS</h2>
                <table class="listagem">
                    <thead><tr><th>Data</th><th>Situação</th></tr></thead>
                    <tbody>
                        <tr><td>10/08/2026</td><td>Presente</td></tr>
                        <tr><td>11/08/2026</td><td>Presente</td></tr>
                        <tr><td>13/08/2026</td><td>2 Falta(s)</td></tr>
                        <tr><td>17/08/2026</td><td>Presente</td></tr>
                        <tr><td>18/08/2026</td><td>Presente</td></tr>
                        <tr><td>28/09/2026</td><td>Presente</td></tr>
                        <tr><td>29/09/2026</td><td>Presente</td></tr>
                        <tr><td>01/10/2026</td><td>2 Falta(s)</td></tr>
                        <tr><td>05/10/2026</td><td>Presente</td></tr>
                        <tr><td>13/10/2026</td><td>Presente</td></tr>
                        <tr><td>15/10/2026</td><td>2 Falta(s)</td></tr>
                        <tr><td>19/10/2026</td><td>Presente</td></tr>
                        <tr><td>05/11/2026</td><td>Presente</td></tr>
                    </tbody>
                </table>
                <p>Presenças Registradas: 92</p>
            </div>
        "#;
        assert_eq!(
            SigaaClient::extract_absences_from_ava_html(html_calculo_3),
            Some(6)
        );
    }

    #[test]
    fn test_extract_jsf_params_from_onclick_whitespace() {
        // Testa jsfcljs com espaços após a vírgula (padrão de JSF em navegadores)
        let onclick_com_espacos = "if(typeof jsfcljs == 'function'){jsfcljs(document.getElementById('form_acessarTurmaVirtual'), {'form_acessarTurmaVirtual:j_id1': 'form_acessarTurmaVirtual:j_id1', 'frontEndIdTurma': 'ABC123'}, '');}return false";
        let params = SigaaClient::extract_jsf_params_from_onclick(onclick_com_espacos);
        assert_eq!(
            params.get("frontEndIdTurma").map(|s| s.as_str()),
            Some("ABC123")
        );
        assert_eq!(
            params
                .get("form_acessarTurmaVirtual:j_id1")
                .map(|s| s.as_str()),
            Some("form_acessarTurmaVirtual:j_id1")
        );
    }

    #[test]
    fn test_extract_course_access_form_params_proximity() {
        let portal_html = r##"
            <form id="form_acessarTurmaVirtual" name="form_acessarTurmaVirtual" method="post" action="/sigaa/portais/discente/discente.jsf">
                <input type="hidden" name="javax.faces.ViewState" id="javax.faces.ViewState" value="vs_test_123"/>
                <table>
                    <tr class="odd">
                        <td>
                            <a href="#" onclick="jsfcljs(document.getElementById('form_acessarTurmaVirtual'), {'form_link_0': 'form_link_0', 'frontEndIdTurma': 'PARAM_TURMA_A'}, '');">CALCULO 1</a>
                        </td>
                    </tr>
                    <tr><td colspan="5" id="linha_999888" style="display: none;"></td></tr>
                    <tr class="even">
                        <td>
                            <a href="#" onclick="jsfcljs(document.getElementById('form_acessarTurmaVirtual'), {'form_link_1': 'form_link_1', 'frontEndIdTurma': 'PARAM_TURMA_B'}, '');">FISICA 1</a>
                        </td>
                    </tr>
                    <tr><td colspan="5" id="linha_111222" style="display: none;"></td></tr>
                </table>
            </form>
        "##;

        // Deve extrair PARAM_TURMA_A para linha 999888 mesmo que o onclick não contenha 999888
        let params_a =
            SigaaClient::extract_course_access_form_params(portal_html, "999888", "CALCULO 1");
        assert_eq!(
            params_a.get("frontEndIdTurma").map(|s| s.as_str()),
            Some("PARAM_TURMA_A")
        );
        assert_eq!(
            params_a.get("form_link_0").map(|s| s.as_str()),
            Some("form_link_0")
        );
        assert_eq!(
            params_a.get("javax.faces.ViewState").map(|s| s.as_str()),
            Some("vs_test_123")
        );

        // Deve extrair PARAM_TURMA_B para linha 111222
        let params_b =
            SigaaClient::extract_course_access_form_params(portal_html, "111222", "FISICA 1");
        assert_eq!(
            params_b.get("frontEndIdTurma").map(|s| s.as_str()),
            Some("PARAM_TURMA_B")
        );
        assert_eq!(
            params_b.get("form_link_1").map(|s| s.as_str()),
            Some("form_link_1")
        );
    }

    #[test]
    fn test_parse_minhas_notas_html_standard() {
        let html_boletim = r##"
            <table class="listagem">
                <thead>
                    <tr>
                        <th>Código</th>
                        <th>Componente Curricular</th>
                        <th>Turma</th>
                        <th>CH</th>
                        <th>Faltas</th>
                        <th>Situação</th>
                    </tr>
                </thead>
                <tbody>
                    <tr class="linhaPar">
                        <td>MAT0027</td>
                        <td>CÁLCULO 3</td>
                        <td>01</td>
                        <td>60h</td>
                        <td>6</td>
                        <td>MATRICULADO</td>
                    </tr>
                    <tr class="linhaImpar">
                        <td>ENE0066</td>
                        <td>INTRODUÇÃO AOS CIRCUITOS ELÉTRICOS</td>
                        <td>01</td>
                        <td>60h</td>
                        <td>0</td>
                        <td>MATRICULADO</td>
                    </tr>
                    <tr class="linhaPar">
                        <td>EPR0068</td>
                        <td>ORGANIZAÇÃO INDUSTRIAL</td>
                        <td>01</td>
                        <td>60h</td>
                        <td>2</td>
                        <td>MATRICULADO</td>
                    </tr>
                </tbody>
            </table>
        "##;

        let map = SigaaClient::parse_minhas_notas_html(html_boletim);
        assert_eq!(map.get("CALCULO 3"), Some(&6));
        assert_eq!(map.get("MAT0027"), Some(&6));
        assert_eq!(map.get("INTRODUCAO AOS CIRCUITOS ELETRICOS"), Some(&0));
        assert_eq!(map.get("ENE0066"), Some(&0));
        assert_eq!(map.get("ORGANIZACAO INDUSTRIAL"), Some(&2));
        assert_eq!(map.get("EPR0068"), Some(&2));
    }

    #[test]
    fn test_parse_minhas_notas_html_nested_and_combined_code() {
        let html_boletim_nested = r##"
            <table class="tabelaRelatorio">
                <thead>
                    <tr class="header">
                        <th><b>Componente Curricular</b></th>
                        <th><b>Turma</b></th>
                        <th><b>Total de Faltas</b></th>
                        <th><b>Situação</b></th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        <td><a href="#">MAT0027 - CÁLCULO 3</a></td>
                        <td><center>01</center></td>
                        <td><center><font color="red">6</font></center></td>
                        <td>MATRICULADO</td>
                    </tr>
                    <tr>
                        <td><a href="#">ENE0066 – INTRODUÇÃO AOS CIRCUITOS ELÉTRICOS</a></td>
                        <td><center>01</center></td>
                        <td><center>0</center></td>
                        <td>MATRICULADO</td>
                    </tr>
                </tbody>
            </table>
        "##;

        let map = SigaaClient::parse_minhas_notas_html(html_boletim_nested);
        assert_eq!(map.get("CALCULO 3"), Some(&6));
        assert_eq!(map.get("MAT0027"), Some(&6));
        assert_eq!(map.get("INTRODUCAO AOS CIRCUITOS ELETRICOS"), Some(&0));
        assert_eq!(map.get("ENE0066"), Some(&0));
    }

    #[test]
    fn test_extract_courses_access_map_multi() {
        let portal_html = r##"
            <form id="form_acessarTurmaVirtual" name="form_acessarTurmaVirtual" method="post" action="/sigaa/portais/discente/discente.jsf">
                <input type="hidden" name="javax.faces.ViewState" id="javax.faces.ViewState" value="vs_global_456"/>
                <table>
                    <tr>
                        <td>
                            <a href="#" onclick="jsfcljs(document.getElementById('form_acessarTurmaVirtual'), {'link_calc': 'link_calc', 'frontEndIdTurma': 'ID_CALC_3'}, '');">CÁLCULO 3</a>
                        </td>
                    </tr>
                    <tr><td colspan="5" id="linha_1001" style="display: none;"></td></tr>
                    <tr>
                        <td>
                            <a href="#" onclick="jsfcljs(document.getElementById('form_acessarTurmaVirtual'), {'link_circ': 'link_circ', 'frontEndIdTurma': 'ID_CIRC'}, '');">ENE0066 - INTRODUÇÃO AOS CIRCUITOS ELÉTRICOS</a>
                        </td>
                    </tr>
                    <tr><td colspan="5" id="linha_1002" style="display: none;"></td></tr>
                    <tr>
                        <td>
                            <a href="#" onclick="jsfcljs(document.getElementById('form_acessarTurmaVirtual'), {'link_org': 'link_org', 'frontEndIdTurma': 'ID_ORG'}, '');">EPR0068 - ORGANIZAÇÃO INDUSTRIAL</a>
                        </td>
                    </tr>
                    <tr><td colspan="5" id="linha_1003" style="display: none;"></td></tr>
                </table>
            </form>
        "##;

        let map = SigaaClient::extract_courses_access_map(portal_html);

        // Deve indexar por turma_id
        let params_1001 = map.get("1001").unwrap();
        assert_eq!(
            params_1001.1.get("frontEndIdTurma").map(|s| s.as_str()),
            Some("ID_CALC_3")
        );
        assert_eq!(
            params_1001.1.get("link_calc").map(|s| s.as_str()),
            Some("link_calc")
        );
        assert_eq!(
            params_1001
                .1
                .get("javax.faces.ViewState")
                .map(|s| s.as_str()),
            Some("vs_global_456")
        );

        let params_1002 = map.get("1002").unwrap();
        assert_eq!(
            params_1002.1.get("frontEndIdTurma").map(|s| s.as_str()),
            Some("ID_CIRC")
        );

        let params_1003 = map.get("1003").unwrap();
        assert_eq!(
            params_1003.1.get("frontEndIdTurma").map(|s| s.as_str()),
            Some("ID_ORG")
        );

        // Deve indexar também por nome normalizado da disciplina
        assert!(map.contains_key("CALCULO 3"));
        assert!(map.contains_key("ID_ORG"));
        assert!(map.contains_key("EPR0068"));
        assert!(map.contains_key("ORGANIZACAO INDUSTRIAL"));
    }

    #[test]
    fn test_extract_attribute_value() {
        let attrs = r##"href="#" onclick="jsfcljs(document.getElementById('formMenu'),{'formMenu:j_id123':'formMenu:j_id123'},'');" title="Frequência""##;
        assert_eq!(
            SigaaClient::extract_attribute_value(attrs, "title").as_deref(),
            Some("Frequência")
        );
        assert!(SigaaClient::extract_attribute_value(attrs, "onclick")
            .unwrap()
            .contains("jsfcljs"));
        assert_eq!(
            SigaaClient::extract_attribute_value(attrs, "href").as_deref(),
            Some("#")
        );
    }

    #[test]
    fn test_extract_absences_from_ava_html_zero_faltas() {
        let html_zero = r#"
            <div id="mapa-frequencia">
                <h2>Mapa de Frequências</h2>
                <table class="listagem">
                    <tr><td>12/08/2026</td><td>Presente</td></tr>
                    <tr><td>19/08/2026</td><td>Presente</td></tr>
                </table>
                <p>Presenças Registradas: 30</p>
                <p>Número de Aulas com Registro de Frequência: 30</p>
            </div>
        "#;
        assert_eq!(
            SigaaClient::extract_absences_from_ava_html(html_zero),
            Some(0)
        );

        let html_empty = r#"
            <h2>Mapa de Frequências</h2>
            <p>Nenhum registro de frequência lançado até o momento.</p>
        "#;
        assert_eq!(
            SigaaClient::extract_absences_from_ava_html(html_empty),
            Some(0)
        );

        let html_uppercase = r#"
            <div id="conteudo">
                <h2>MAPA DE FREQUÊNCIAS</h2>
                <p>Nenhum registro de frequência cadastrado para este discente.</p>
            </div>
        "#;
        assert_eq!(
            SigaaClient::extract_absences_from_ava_html(html_uppercase),
            Some(0)
        );
    }

    #[test]
    fn test_extract_course_access_form_params_full() {
        let portal_html = r##"
            <form id="form_acessarTurmaVirtual" name="form_acessarTurmaVirtual" method="post" action="/sigaa/portais/discente/discente.jsf">
                <input type="hidden" name="javax.faces.ViewState" value="vs_calc3_test"/>
                <table>
                    <tr>
                        <td>
                            <a href="#" onclick="jsfcljs(document.getElementById('form_acessarTurmaVirtual'), {'form_acessarTurmaVirtual:j_id_1': 'form_acessarTurmaVirtual:j_id_1', 'frontEndIdTurma': '1614132'}, '');">CÁLCULO 3</a>
                        </td>
                    </tr>
                    <tr><td colspan="5" id="linha_1614132" style="display: none;"></td></tr>
                </table>
            </form>
        "##;

        let (form_id, target_url, params) = SigaaClient::extract_course_access_form_params_full(
            portal_html,
            "1614132",
            "CÁLCULO 3",
        );
        assert_eq!(form_id, "form_acessarTurmaVirtual");
        assert_eq!(
            target_url,
            "https://sigaa.unb.br/sigaa/portais/discente/discente.jsf"
        );
        assert_eq!(
            params
                .get("form_acessarTurmaVirtual:j_id_1")
                .map(|s| s.as_str()),
            Some("form_acessarTurmaVirtual:j_id_1")
        );
        assert_eq!(
            params.get("frontEndIdTurma").map(|s| s.as_str()),
            Some("1614132")
        );
        assert_eq!(
            params.get("javax.faces.ViewState").map(|s| s.as_str()),
            Some("vs_calc3_test")
        );
    }

    #[test]
    fn test_extract_frequencia_menu_item() {
        let ava_html = r##"
            <form id="formMenu" name="formMenu" method="post" action="/sigaa/ava/index.jsf">
                <input type="hidden" name="javax.faces.ViewState" value="vs_menu_test_789"/>
                <ul>
                    <li>
                        <a href="#" onclick="jsfcljs(document.getElementById('formMenu'),{'formMenu:j_id_principal':'formMenu:j_id_principal'},'');">Principal</a>
                    </li>
                    <li>
                        <a href="#" onclick="jsfcljs(document.getElementById('formMenu'),{'formMenu:j_id_avisos':'formMenu:j_id_avisos'},'');">Avisos</a>
                    </li>
                    <li>
                        <a href="#" onclick="jsfcljs(document.getElementById('formMenu'),{'formMenu:j_id_freq':'formMenu:j_id_freq'},'');"><span>Frequência</span></a>
                    </li>
                </ul>
            </form>
        "##;

        let (form_id, action_url, params) =
            SigaaClient::extract_frequencia_menu_item(ava_html).unwrap();
        assert_eq!(form_id, "formMenu");
        assert_eq!(action_url, "https://sigaa.unb.br/sigaa/ava/index.jsf");
        assert_eq!(
            params.get("formMenu:j_id_freq").map(|s| s.as_str()),
            Some("formMenu:j_id_freq")
        );
        // Não deve pegar o onclick do Principal ou Avisos
        assert!(!params.contains_key("formMenu:j_id_principal"));
        assert!(!params.contains_key("formMenu:j_id_avisos"));
        assert_eq!(
            params.get("javax.faces.ViewState").map(|s| s.as_str()),
            Some("vs_menu_test_789")
        );
    }

    #[test]
    fn test_extract_absences_from_ava_dashboard_returns_none() {
        // O dashboard do AVA contém avisos, menu com "Frequência" e textos como "o presente semestre", "Data de postagem", etc.
        // NUNCA deve retornar Some(0) para o dashboard do AVA!
        let ava_dashboard_html = r##"
            <html>
                <head><title>Turma Virtual - CÁLCULO 3</title></head>
                <body>
                    <div id="menu">
                        <a href="#">Frequência</a>
                    </div>
                    <div id="conteudo">
                        <h2>Avisos do Docente</h2>
                        <p>No presente semestre as aulas serão presenciais. Data de início: 10/08/2026.</p>
                        <p>A situação dos matriculados foi atualizada.</p>
                    </div>
                </body>
            </html>
        "##;
        assert_eq!(
            SigaaClient::extract_absences_from_ava_html(ava_dashboard_html),
            None
        );
    }

    #[test]
    fn test_apply_offer_link_calculo_3_with_3_days_schedule() {
        use crate::grade_scraper::{ScrapedClass, ScrapedDiscipline};

        let offer = vec![ScrapedDiscipline {
            code: "MAT0027".into(),
            name: "CÁLCULO 3".into(),
            department_id: "MAT".into(),
            acronym: None,
            acronyms: vec![],
            classes: vec![
                ScrapedClass {
                    id: "MAT0027-01".into(),
                    discipline_code: "MAT0027".into(),
                    discipline_name: "CÁLCULO 3".into(),
                    class_code: "01".into(),
                    teachers: vec!["LUIZ CLAUDIO PEREIRA".into()],
                    classroom: "FUP UEP AT-79/11".into(),
                    schedule_code: "2M1234 4M12".into(),
                    schedule_description: None,
                    date_range: None,
                    schedule_slots: vec![],
                    vacancies: None,
                    occupied: None,
                },
                ScrapedClass {
                    id: "MAT0027-02".into(),
                    discipline_code: "MAT0027".into(),
                    discipline_name: "CÁLCULO 3".into(),
                    class_code: "02".into(),
                    teachers: vec!["LINEU DA COSTA ARAUJO NETO".into()],
                    classroom: "ICC BT 027".into(),
                    schedule_code: "235M34".into(),
                    schedule_description: None,
                    date_range: None,
                    schedule_slots: vec![],
                    vacancies: None,
                    occupied: None,
                },
            ],
        }];

        let mut courses = vec![Course {
            id: "sigaa-1614132".into(),
            code: "CÁLCULO 3".into(),
            name: "CÁLCULO 3".into(),
            semester: "2026.2".into(),
            platform: crate::models::PlatformType::Sigaa,
            professor: None,
            classroom: Some("ICC BT 027".into()),
            schedule: Some("235M34 (10/08/2026 - 14/12/2026)".into()),
            class_group: None,
            unread_count: Some(0),
            pending_assignments_count: Some(0),
            url: None,
            absences: None,
            max_absences: None,
            teaching_plan: None,
            documents: Vec::new(),
        }];

        SigaaClient::apply_offer_link(&mut courses, &offer);

        assert_eq!(courses[0].code, "MAT0027");
        assert_eq!(courses[0].class_group.as_deref(), Some("Turma 2"));
        assert_eq!(
            courses[0].professor.as_deref(),
            Some("LINEU DA COSTA ARAUJO NETO")
        );
        // 235M34 -> 3 dias * 2 horários = 6 créditos -> regra UnB: 6 * 2 - 1 = 11 faltas
        assert_eq!(courses[0].max_absences, Some(11));
    }

    #[test]
    fn test_parse_ru_statement_html_and_form_params_real_sigaa() {
        let portal_form_html = r##"
            <form id="formExibirExtrato" name="formExibirExtrato" method="post" action="/sigaa/portais/discente/discente.jsf" enctype="application/x-www-form-urlencoded">
                <input type="hidden" name="formExibirExtrato" value="formExibirExtrato" />
                <p style="text-align: center; font-size: x-small">
                    <a href="#" onclick="var a=function(){return prevenirDuploClique();};var b=function(){if(typeof jsfcljs == 'function'){jsfcljs(document.getElementById('formExibirExtrato'),{'formExibirExtrato:j_id_jsp_340461267_282':'formExibirExtrato:j_id_jsp_340461267_282'},'');}return false};return (a()==false) ? false : b();">Mostrar Extrato do Restaurante</a>
                </p>
                <input type="hidden" name="javax.faces.ViewState" id="javax.faces.ViewState" value="j_id3" />
            </form>
        "##;

        let form_params = SigaaClient::extract_ru_statement_form_params(portal_form_html);
        assert_eq!(
            form_params
                .get("formExibirExtrato:j_id_jsp_340461267_282")
                .map(|s| s.as_str()),
            Some("formExibirExtrato:j_id_jsp_340461267_282")
        );
        assert_eq!(
            form_params.get("javax.faces.ViewState").map(|s| s.as_str()),
            Some("j_id3")
        );

        let ext_html = r##"
            <div style="background: #EFF3FA; margin: 5px">
                <h4 style="text-align: center; color: #555; padding-top: 5px">
                    Extrato no Restaurante Universit&#225;rio
                </h4>
                <p style="text-align: center; font-size: x-small">
                    (&#218;ltimos 7 dias)
                </p>
                <table width="100%" style="color: #444">
                    <tr>
                        <td align="right"><div style="font-size: x-small">24/11/2026 20:23</div></td>
                        <td align="right"><div style="margin-right:15px; font-size: x-small">Saldo</div></td>
                        <td align="right"><div style="margin-right:15px; font-size: x-small">R$ 0,00</div></td>
                    </tr>
                    <tr>
                        <td align="right"><div style="font-size: x-small">24/11/2026 11:49</div></td>
                        <td align="right"><div style="margin-right:15px; font-size: x-small">Grupo 1 Almo&#231;o</div></td>
                        <td align="right"><div style="margin-right:15px; font-size: x-small">R$ 0,00</div></td>
                    </tr>
                    <tr>
                        <td align="right"><div style="font-size: x-small">19/11/2026 17:34</div></td>
                        <td align="right"><div style="margin-right:15px; font-size: x-small">Grupo 1 Jantar</div></td>
                        <td align="right"><div style="margin-right:15px; font-size: x-small">R$ 0,00</div></td>
                    </tr>
                    <tr>
                        <td align="right"><div style="font-size: x-small">17/11/2026 20:23</div></td>
                        <td align="right"><div style="margin-right:15px; font-size: x-small">Saldo Anterior</div></td>
                        <td align="right"><div style="margin-right:15px; font-size: x-small">R$ 12,20</div></td>
                    </tr>
                </table>
            </div>
        "##;

        let (balance, group, entries) = SigaaClient::parse_ru_statement_html(ext_html).unwrap();
        assert_eq!(balance, 0.0);
        assert_eq!(group, Some(1));
        assert_eq!(entries.len(), 4);
        assert_eq!(entries[1].description, "Grupo 1 Almoço");
    }

    #[test]
    fn test_parse_ru_statement_html_caps_entries_at_ten_most_recent() {
        // 12 movimentações em datas distintas: o parse deve manter só as 10
        // mais recentes, na ordem original da tabela.
        let mut rows = String::new();
        for day in 1..=12 {
            rows.push_str(&format!(
                r#"<tr>
                    <td align="right"><div style="font-size: x-small">{day:02}/11/2026 12:00</div></td>
                    <td align="right"><div style="margin-right:15px; font-size: x-small">Grupo 2 Almo&#231;o</div></td>
                    <td align="right"><div style="margin-right:15px; font-size: x-small">R$ 4,50</div></td>
                </tr>"#
            ));
        }
        let html = format!(
            r#"
            <h4>Extrato no Restaurante Universit&#225;rio</h4>
            <table width="100%">
                <tr>
                    <td align="right"><div style="font-size: x-small">30/11/2026 09:00</div></td>
                    <td align="right"><div style="margin-right:15px; font-size: x-small">Saldo</div></td>
                    <td align="right"><div style="margin-right:15px; font-size: x-small">R$ 6,50</div></td>
                </tr>
                {rows}
            </table>
        "#
        );

        let (balance, group, entries) = SigaaClient::parse_ru_statement_html(&html).unwrap();
        assert_eq!(balance, 6.5);
        assert_eq!(group, Some(2));
        assert_eq!(entries.len(), 10);
        // As 2 movimentações mais antigas (dias 1 e 2) ficam de fora; a mais
        // antiga mantida é a do dia 3, e a ordem original da tabela persiste.
        assert_eq!(entries[0].occurred_at, "03/11/2026 12:00");
        assert_eq!(entries[9].occurred_at, "12/11/2026 12:00");
    }

    #[test]
    fn test_estimate_slots_and_max_absences_for_60h_multi_block_3m12_56m12() {
        assert_eq!(SigaaClient::estimate_slots_from_schedule("3M12 56M12"), 4);
        assert_eq!(
            SigaaClient::calculate_max_absences_for_course(
                SigaaClient::estimate_slots_from_schedule("3M12 56M12"),
                SigaaClient::estimate_hours_per_class_from_schedule("3M12 56M12")
            ),
            7
        );
        // Blocos genuínos de 90h com sufixos distintos continuam somando 6 créditos (11 faltas)
        assert_eq!(SigaaClient::estimate_slots_from_schedule("24M34 6M12"), 6);
        assert_eq!(SigaaClient::estimate_slots_from_schedule("235M34"), 6);
    }

    #[test]
    fn test_extract_and_enrich_ava_news_body() {
        let listar_html = r##"
        <form id="formNoticia" method="post" action="/sigaa/ava/NoticiaTurma/listar.jsf">
            <input type="hidden" name="javax.faces.ViewState" value="j_id42" />
            <fieldset>
                <legend>Notícias</legend>
                <table class="listing">
                    <tbody>
                        <tr>
                            <td>Física 2 - atividade estudantil</td>
                            <td>04/12/2026</td>
                            <td>
                                <a href="#" onclick="if(typeof jsfcljs == 'function'){jsfcljs(document.getElementById('formNoticia'),{'formNoticia:j_id_1':'formNoticia:j_id_1','id':'98765'},'');}return false">Visualizar</a>
                            </td>
                        </tr>
                    </tbody>
                </table>
            </fieldset>
        </form>
        "##;

        let listed = SigaaClient::extract_news_list_from_listar_html(listar_html);
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].news_id, "98765");
        assert_eq!(listed[0].title, "Física 2 - atividade estudantil");
        assert_eq!(
            listed[0]
                .form_data
                .get("javax.faces.ViewState")
                .map(|s| s.as_str()),
            Some("j_id42")
        );

        let detail_html = r##"
        <fieldset>
            <legend>Visualização de Notícia</legend>
            <ul class="form">
                <li><label>Título:</label><span>Física 2 - atividade estudantil</span></li>
                <li><label>Data:</label><span>04/12/2026 09:15</span></li>
                <li><label>Anexo:</label><span><a href="/sigaa/verArquivo?id=1">roteiro.pdf</a></span></li>
            </ul>
            <table>
                <tr>
                    <td class="conteudoNoticia">
                        <div>Caros alunos,<br/>A entrega da lista foi adiada para sexta-feira.<script>SimpleTogglePanelManager.add();</script></div>
                    </td>
                </tr>
            </table>
        </fieldset>
        "##;

        let detail = SigaaClient::extract_news_detail_from_html(detail_html).unwrap();
        assert_eq!(detail.title, "Física 2 - atividade estudantil");
        assert_eq!(
            detail.date_iso.as_deref(),
            Some("2026-12-04T09:15:00-03:00")
        );
        assert!(!detail.body.contains("SimpleTogglePanelManager"));
        assert!(detail.body.contains("Caros alunos,"));
        assert!(detail.body.contains("Anexos: roteiro.pdf"));

        let mut feed_items = vec![FeedItem {
            id: "sigaa-update-123".into(),
            platform: PlatformType::Sigaa,
            title: "Nova Notícia: Física 2 – atividade estudantil".into(),
            content: "Nova Notícia: Física 2 – atividade estudantil".into(),
            course_name: "FISICA 2".into(),
            course_code: Some("FISICA 2".into()),
            author: None,
            item_type: FeedItemType::Post,
            created_at: "2026-12-04T09:00:00Z".into(),
            due_date: None,
            is_completed: Some(false),
            external_url: Some(DISCENTE_URL.into()),
            attachments: None,
        }];

        SigaaClient::enrich_sigaa_feed_with_ava_news(
            &mut feed_items,
            "FÍSICA 2",
            "IFD0175",
            vec![detail],
        );
        assert_eq!(feed_items.len(), 1);
        assert!(feed_items[0]
            .content
            .contains("Caros alunos,\nA entrega da lista foi adiada para sexta-feira."));
        assert!(feed_items[0].content.contains("Anexos: roteiro.pdf"));
        assert_eq!(feed_items[0].attachments.as_ref().map(|v| v.len()), Some(1));
        assert_eq!(
            feed_items[0].attachments.as_ref().unwrap()[0]
                .url
                .as_deref(),
            Some("https://sigaa.unb.br/sigaa/verArquivo?id=1")
        );
    }

    #[test]
    fn test_parse_teaching_plan_html_extracts_sections_and_handles_missing() {
        let missing_html = r#"
            <div id="painel-erros"><ul><li>Esta turma ainda n&atilde;o possui um plano cadastrado.</li></ul></div>
        "#;
        assert!(SigaaClient::parse_teaching_plan_html(missing_html).is_none());

        let valid_html = r#"
            <html><body>
                <table>
                    <caption>Metodologia de Ensino e Avalia&ccedil;&atilde;o</caption>
                    <tr>
                        <th>Metodologia:</th>
                        <td>Aulas expositivas<br/>Listas semanais</td>
                    </tr>
                    <tr>
                        <th>Procedimentos de Avalia&ccedil;&atilde;o da Aprendizagem:</th>
                        <td>Provas P1 e P2 (70%) + Trabalho (30%)</td>
                    </tr>
                    <tr>
                        <th>Hor&aacute;rio de atendimento:</th>
                        <td>Quartas 14h-16h</td>
                    </tr>
                </table>
                <table>
                    <caption>Cronograma de Aulas</caption>
                    <tbody>
                        <tr><td>10/08/2026</td><td>14/08/2026</td><td>Apresenta&ccedil;&atilde;o e revis&atilde;o</td></tr>
                    </tbody>
                </table>
                <table>
                    <caption>Avalia&ccedil;&otilde;es</caption>
                    <tbody>
                        <tr><td>25/09/2026</td><td>Prova 1</td></tr>
                    </tbody>
                </table>
                <table>
                    <caption>Refer&ecirc;ncias B&aacute;sicas</caption>
                    <tbody>
                        <tr><td>Livro</td><td>CORMEN, T. H. Algoritmos.</td></tr>
                    </tbody>
                </table>
                <table>
                    <caption>Refer&ecirc;ncias Complementares</caption>
                    <tbody>
                        <tr><td>Artigo</td><td>Sedgewick &amp; Wayne</td></tr>
                    </tbody>
                </table>
            </body></html>
        "#;

        let plan = SigaaClient::parse_teaching_plan_html(valid_html)
            .expect("Plano válido deveria ser extraído");
        assert_eq!(
            plan.methodology.as_deref(),
            Some("Aulas expositivas\nListas semanais")
        );
        assert_eq!(
            plan.assessment_procedures.as_deref(),
            Some("Provas P1 e P2 (70%) + Trabalho (30%)")
        );
        assert_eq!(plan.office_hours.as_deref(), Some("Quartas 14h-16h"));
        assert_eq!(plan.schedule.len(), 1);
        assert_eq!(plan.schedule[0].start_date, "10/08/2026");
        assert_eq!(plan.schedule[0].end_date, "14/08/2026");
        assert_eq!(
            plan.schedule[0].description.as_deref(),
            Some("Apresentação e revisão")
        );
        assert_eq!(plan.assessments.len(), 1);
        assert_eq!(plan.assessments[0].date, "25/09/2026");
        assert_eq!(plan.assessments[0].description.as_deref(), Some("Prova 1"));
        assert_eq!(plan.basic_references.len(), 1);
        assert_eq!(
            plan.basic_references[0].material_type.as_deref(),
            Some("Livro")
        );
        assert_eq!(plan.complementary_references.len(), 1);
        assert_eq!(
            plan.complementary_references[0].description.as_deref(),
            Some("Sedgewick & Wayne")
        );
    }

    #[test]
    fn test_parse_course_documents_html_extracts_files_and_ignores_links_and_actions() {
        let html = r##"
        <form id="formAva" action="/sigaa/ava/index.jsf">
          <div class="topico-aula">
            <h3 class="titulo">Gravita&ccedil;&atilde;o e Fluidos (11/08/2026 - 15/08/2026)</h3>
            <div class="item">
              <a href="#" onclick="jsfcljs(document.getElementById('formAva'),{'formAva:j_id1':'formAva:j_id1','id':'99881'},'');">
                Fisica 2 2026.2 - resultados preliminares turma 02.pdf
              </a>
              <div class="descricao-item">Resultados preliminares da turma 02</div>
            </div>
            <div class="item">
              <a href="https://phet.colorado.edu/sim" target="_blank">Simulador PhET</a>
            </div>
            <div class="item">
              <a id="formAva:tarefa1" href="#" onclick="jsfcljs(document.getElementById('formAva'),{'id':'555'},'');">
                Enviar Lista 1
              </a>
            </div>
          </div>
        </form>
        "##;

        let docs = SigaaClient::parse_course_documents_html(html, "1614531");
        assert_eq!(docs.len(), 1);
        assert_eq!(
            docs[0].title,
            "Fisica 2 2026.2 - resultados preliminares turma 02.pdf"
        );
        assert_eq!(docs[0].sigaa_id.as_deref(), Some("99881"));
        assert_eq!(
            docs[0].description.as_deref(),
            Some("Resultados preliminares da turma 02")
        );
        assert_eq!(docs[0].topic_title.as_deref(), Some("Gravitação e Fluidos"));
        assert_eq!(
            docs[0].topic_period.as_deref(),
            Some("11/08/2026 - 15/08/2026")
        );
        assert_eq!(docs[0].turma_id, "1614531");
    }

    #[test]
    fn parses_academic_links_with_registration_and_inactive_status() {
        let html = r#"
            <table class="tabela-selecao-vinculo">
              <tr>
                <td><a href="/sigaa/escolhaVinculo.do?dispatch=escolher&amp;vinculo=1">Discente</a></td>
                <td><a href="/sigaa/escolhaVinculo.do?dispatch=escolher&amp;vinculo=1">241000001</a></td>
                <td><a href="/sigaa/escolhaVinculo.do?dispatch=escolher&amp;vinculo=1">Curso: ENGENHARIA DE SOFTWARE</a></td>
              </tr>
              <tr class="inativo">
                <td><a href="/sigaa/escolhaVinculo.do?dispatch=escolher&amp;vinculo=2">Discente</a></td>
                <td><a href="/sigaa/escolhaVinculo.do?dispatch=escolher&amp;vinculo=2">251000002</a></td>
                <td><a href="/sigaa/escolhaVinculo.do?dispatch=escolher&amp;vinculo=2">Curso: DIREITO</a></td>
              </tr>
              <tr>
                <td><a href="/sigaa/escolhaVinculo.do?dispatch=escolher&amp;vinculo=3">Docente</a></td>
                <td><a href="/sigaa/escolhaVinculo.do?dispatch=escolher&amp;vinculo=3">Departamento de Matemática</a></td>
              </tr>
            </table>
        "#;

        let links = parse_vinculos_html(html).unwrap();
        assert_eq!(links.len(), 3);
        assert_eq!(links[0].public.id, "241000001");
        assert!(links[0].public.active);
        assert!(links[0].public.supported);
        assert_eq!(links[0].public.description, "ENGENHARIA DE SOFTWARE");

        assert_eq!(links[1].public.id, "251000002");
        assert!(!links[1].public.active);
        assert!(links[1].public.supported);

        assert_eq!(links[2].public.id, "3");
        assert!(links[2].public.registration.is_none());
        assert!(!links[2].public.supported);

        let chosen = choose_sigaa_link(&links, None).unwrap();
        assert_eq!(chosen.public.id, "241000001");

        let missing = SelectedSigaaLink {
            link_id: "999999999".to_string(),
            expected_registration: None,
        };
        let err = choose_sigaa_link(&links, Some(&missing)).unwrap_err();
        assert!(err.starts_with(LINK_CHOICE_REQUIRED_PREFIX));
    }

    #[test]
    fn rejects_empty_links_table_and_disallowed_link_url() {
        assert!(parse_vinculos_html(r#"<table class="tabela-selecao-vinculo"></table>"#).is_err());
        assert!(is_allowed_link_choice_url(
            "https://sigaa.unb.br/sigaa/vinculos.jsf",
            "/sigaa/escolhaVinculo.do?dispatch=escolher&vinculo=1"
        )
        .is_ok());
        assert!(is_allowed_link_choice_url(
            "https://sigaa.unb.br/sigaa/vinculos.jsf",
            "https://evil.example/sigaa/escolhaVinculo.do?vinculo=1"
        )
        .is_err());
    }

    #[test]
    fn choose_sigaa_link_enforces_unique_supported_and_expected_registration() {
        let make_link =
            |id: &str, kind: &str, reg: &str, active: bool, supported: bool| ParsedSigaaLink {
                public: SigaaAcademicLink {
                    id: id.to_string(),
                    kind: kind.to_string(),
                    registration: Some(reg.to_string()),
                    description: format!("{kind} {reg}"),
                    active,
                    supported,
                },
                path: format!("/sigaa/escolhaVinculo.do?dispatch=escolher&vinculo={id}"),
            };

        let mixed = vec![
            make_link("251000001", "Docente", "251000001", true, false),
            make_link("251000001", "Discente", "251000001", true, true),
        ];
        let picked = choose_sigaa_link(
            &mixed,
            Some(&SelectedSigaaLink {
                link_id: "251000001".to_string(),
                expected_registration: Some("251000001".to_string()),
            }),
        )
        .unwrap();
        assert_eq!(picked.public.kind, "Discente");

        let duplicated = vec![
            make_link("251000001", "Discente", "251000001", true, true),
            make_link("251000001", "Discente", "251000001", true, true),
        ];
        let err = choose_sigaa_link(
            &duplicated,
            Some(&SelectedSigaaLink {
                link_id: "251000001".to_string(),
                expected_registration: None,
            }),
        )
        .unwrap_err();
        assert!(err.starts_with(LINK_CHOICE_REQUIRED_PREFIX));

        let mismatched = choose_sigaa_link(
            &mixed[1..],
            Some(&SelectedSigaaLink {
                link_id: "251000001".to_string(),
                expected_registration: Some("221000000".to_string()),
            }),
        )
        .unwrap_err();
        assert!(mismatched.contains("mudou no SIGAA"));
    }

    #[test]
    fn detects_enrollment_processing_messages_and_ru_blocks() {
        assert!(SigaaClient::is_enrollment_processing_message(
            "Não é possível consultar suas notas no momento. Por favor aguarde até o fim do processamento das matrículas."
        ));
        assert!(SigaaClient::is_enrollment_processing_message(
            "Extrato indisponivel durante processamento de matricula"
        ));
        assert!(!SigaaClient::is_enrollment_processing_message(
            "O discente selecionado não possui solicitações de matrícula."
        ));

        let ru_processing = r#"<html><body><div id="painel-erros"><ul class="erros"><li>Extrato indispon&#237;vel durante processamento de matr&#237;cula</li></ul></div></body></html>"#;
        assert_eq!(
            SigaaClient::detect_ru_statement_block(ru_processing),
            Some(RuStatementStatus::Processing)
        );

        let ru_unavailable =
            "<html><body><p>Extrato do restaurante indispon&#237;vel</p></body></html>";
        assert_eq!(
            SigaaClient::detect_ru_statement_block(ru_unavailable),
            Some(RuStatementStatus::Unavailable)
        );

        let ru_ok = "<html><body><h3>Extrato no Restaurante Universitário</h3><table></table></body></html>";
        assert_eq!(SigaaClient::detect_ru_statement_block(ru_ok), None);

        let grades_blocked = r#"<div id="painel-erros"><ul class="erros"><li>N&#227;o &#233; poss&#237;vel consultar suas notas no momento. Por favor aguarde at&#233; o fim do processamento das matr&#237;culas.</li></ul></div>"#;
        let err = SigaaClient::extract_sigaa_portal_errors(grades_blocked).unwrap();
        assert!(SigaaClient::is_enrollment_processing_message(&err));
    }

    #[test]
    fn extracts_absences_even_when_progress_panel_is_unavailable() {
        let html = r#"
            <html><body>
              <div class="rich-stglpanel">
                <div class="rich-stglpanel-header">Andamento das Aulas</div>
                <div class="rich-stglpanel-body">Recurso não disponível.</div>
              </div>
              <div id="mapa-frequencia">
                <h3>Mapa de Frequências</h3>
                <table>
                  <tr><td>10/08/2026</td><td>Presente</td></tr>
                  <tr><td>12/08/2026</td><td>2 Falta(s)</td></tr>
                  <tr><td>14/08/2026</td><td>2 Falta(s)</td></tr>
                </table>
              </div>
            </body></html>
        "#;
        assert_eq!(SigaaClient::extract_absences_from_ava_html(html), Some(4));
    }

    #[test]
    fn parses_summer_semester_and_multi_semester_discente_portal() {
        let html = r#"
            <table>
              <tr>
                <td colspan="5" style="background: #C8D5EC; font-weight: bold;">2026.2</td>
              </tr>
              <tr>
                <td>
                  <form id="form_acessarTurmaVirtual" action="/sigaa/ava/index.jsf">
                    <a onclick="jsfcljs(document.getElementById('form_acessarTurmaVirtual'),{'frontEndIdTurma':'old'},'')">ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES</a>
                  </form>
                </td>
                <td class="info" style="text-align:left">PJC BT 092</td>
                <td class="info"><center>35T23 (10/08/2026 - 14/12/2026)</center></td>
              </tr>
              <tr><td colspan="5" id="linha_1001" style="display: none;"></td></tr>
              <tr>
                <td colspan="5" style="background: #C8D5EC; font-weight: bold;">2026.4</td>
              </tr>
              <tr>
                <td>
                  <form id="form_acessarTurmaVirtual" action="/sigaa/ava/index.jsf">
                    <a onclick="jsfcljs(document.getElementById('form_acessarTurmaVirtual'),{'frontEndIdTurma':'summer'},'')">ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES</a>
                  </form>
                </td>
                <td class="info" style="text-align:left">A definir</td>
                <td class="info"><center>23456M1234</center></td>
              </tr>
              <tr><td colspan="5" id="linha_2002" style="display: none;"></td></tr>
            </table>
        "#;

        let (_, courses) = SigaaClient::parse_discente_html(html).unwrap();
        assert_eq!(courses.len(), 2);

        let old_oac = courses.iter().find(|c| c.id == "sigaa-1001").unwrap();
        assert_eq!(old_oac.semester, "2026.2");
        assert_eq!(old_oac.max_absences, Some(7));

        let summer_oac = courses.iter().find(|c| c.id == "sigaa-2002").unwrap();
        assert_eq!(summer_oac.semester, "2026.4");
        assert_eq!(summer_oac.schedule.as_deref(), Some("23456M1234"));
        assert_eq!(summer_oac.max_absences, Some(3));
    }

    #[test]
    fn does_not_leak_minhas_notas_absences_across_semesters() {
        let html = r#"
            <html><body>
              <table class="tabelaRelatorio">
                <caption>2026.2</caption>
                <tr><th>Código</th><th>Disciplina</th><th>CH</th><th>Faltas</th></tr>
                <tr><td>CIC0099</td><td>ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES</td><td>60</td><td>10</td></tr>
              </table>
              <table class="tabelaRelatorio">
                <caption>2026.4</caption>
                <tr><th>Código</th><th>Disciplina</th><th>CH</th><th>Faltas</th></tr>
                <tr><td>CIC0099</td><td>ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES</td><td>60</td><td>0</td></tr>
              </table>
            </body></html>
        "#;

        let (absences_by_sem, workloads) = SigaaClient::parse_minhas_notas_by_semester_html(html);
        let code = SigaaClient::normalize_discipline_name("CIC0099");
        assert_eq!(
            absences_by_sem.get(&(Some("2026.2".to_string()), code.clone())),
            Some(&10)
        );
        assert_eq!(
            absences_by_sem.get(&(Some("2026.4".to_string()), code.clone())),
            Some(&0)
        );
        assert_eq!(workloads.get(&code), Some(&60));

        let html_without_summer = r#"
            <html><body>
              <table class="tabelaRelatorio">
                <caption>2026.2</caption>
                <tr><th>Código</th><th>Disciplina</th><th>CH</th><th>Faltas</th></tr>
                <tr><td>CIC0099</td><td>ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES</td><td>60</td><td>10</td></tr>
              </table>
            </body></html>
        "#;
        let (absences_only_2026_2, workloads2) =
            SigaaClient::parse_minhas_notas_by_semester_html(html_without_summer);
        assert_eq!(
            absences_only_2026_2.get(&(Some("2026.4".to_string()), code.clone())),
            None
        );
        assert_eq!(absences_only_2026_2.get(&(None, code.clone())), None);
        assert_eq!(workloads2.get(&code), Some(&60));
    }

    #[test]
    fn resolves_regular_and_summer_enrollment_certificate_actions() {
        let portal = r#"
            ['menu_form_menu_discente_discente_menu:A]#{ portalDiscente.atestadoMatricula }'],
            ['menu_form_menu_discente_discente_menu:A]#{ portalDiscente.atestadoMatriculaUnbFerias }']
        "#;
        let (regular, summer) = SigaaClient::resolve_enrollment_certificate_actions(portal);
        assert!(regular.contains("atestadoMatricula"));
        assert!(!regular.contains("Ferias"));
        assert!(summer.contains("atestadoMatriculaUnbFerias"));

        assert!(SigaaClient::is_no_current_enrollment_error(
            "O discente selecionado não possui matrículas em componentes do período atual."
        ));
        assert!(!SigaaClient::is_no_current_enrollment_error(
            "Não é possível emitir durante o processamento das matrículas."
        ));
    }
}
