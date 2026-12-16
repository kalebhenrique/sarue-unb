use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::OnceLock;
use tokio::sync::RwLock;

const CDN_BASE_URL: &str =
    "https://raw.githubusercontent.com/kalebhenrique/sarue-unb/gh-pages/data";
const GITHUB_PAGES_BASE_URL: &str = "https://kalebhenrique.github.io/sarue-unb/data";
const USER_AGENT: &str = "Sarue-UnB/0.1.0 (Desktop App; Tauri)";

// Cache em memória indexado por semestre ("{year}-{period}") para evitar múltiplos downloads
static CLASSES_CACHE: OnceLock<RwLock<HashMap<String, Vec<ScrapedDiscipline>>>> = OnceLock::new();
static SEMESTERS_CACHE: OnceLock<RwLock<Option<Vec<SemesterOption>>>> = OnceLock::new();
static DEPARTMENTS_CACHE: OnceLock<RwLock<Option<Vec<Department>>>> = OnceLock::new();
static COURSES_CACHE: OnceLock<RwLock<Option<Vec<CourseCatalogItem>>>> = OnceLock::new();
static CURRICULA_CACHE: OnceLock<RwLock<Option<Vec<CurriculumStructure>>>> = OnceLock::new();
static PROFESSORS_CACHE: OnceLock<RwLock<Option<Vec<ScrapedProfessor>>>> = OnceLock::new();

fn get_classes_lock() -> &'static RwLock<HashMap<String, Vec<ScrapedDiscipline>>> {
    CLASSES_CACHE.get_or_init(|| RwLock::new(HashMap::new()))
}

fn get_semesters_lock() -> &'static RwLock<Option<Vec<SemesterOption>>> {
    SEMESTERS_CACHE.get_or_init(|| RwLock::new(None))
}

fn get_depts_lock() -> &'static RwLock<Option<Vec<Department>>> {
    DEPARTMENTS_CACHE.get_or_init(|| RwLock::new(None))
}

fn get_courses_lock() -> &'static RwLock<Option<Vec<CourseCatalogItem>>> {
    COURSES_CACHE.get_or_init(|| RwLock::new(None))
}

fn get_curricula_lock() -> &'static RwLock<Option<Vec<CurriculumStructure>>> {
    CURRICULA_CACHE.get_or_init(|| RwLock::new(None))
}

fn get_professors_lock() -> &'static RwLock<Option<Vec<ScrapedProfessor>>> {
    PROFESSORS_CACHE.get_or_init(|| RwLock::new(None))
}

static PROFESSORS_FETCH_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();

fn get_professors_fetch_lock() -> &'static tokio::sync::Mutex<()> {
    PROFESSORS_FETCH_LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

type CourseCurriculaEntry = Option<(String, Vec<CurriculumStructure>)>;
static COURSE_CURRICULA_CACHE: OnceLock<RwLock<CourseCurriculaEntry>> = OnceLock::new();

fn get_course_curricula_lock() -> &'static RwLock<CourseCurriculaEntry> {
    COURSE_CURRICULA_CACHE.get_or_init(|| RwLock::new(None))
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct Department {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct SemesterOption {
    pub value: String,
    pub year: String,
    pub period: String,
    pub label: String,
    #[serde(default)]
    pub is_current: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
pub struct ScheduleSlot {
    pub day: u8,
    pub day_name: String,
    pub shift: char,
    pub period: u8,
    pub time_range: String,
    pub global_slot_index: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct ScrapedClass {
    pub id: String,
    pub discipline_code: String,
    pub discipline_name: String,
    pub class_code: String,
    #[serde(default)]
    pub teachers: Vec<String>,
    #[serde(default)]
    pub classroom: String,
    pub schedule_code: String,
    #[serde(default)]
    pub schedule_description: Option<String>,
    #[serde(default)]
    pub date_range: Option<String>,
    #[serde(default)]
    pub schedule_slots: Vec<ScheduleSlot>,
    #[serde(default)]
    pub vacancies: Option<u32>,
    #[serde(default)]
    pub occupied: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct ScrapedDiscipline {
    pub code: String,
    pub name: String,
    pub department_id: String,
    pub classes: Vec<ScrapedClass>,
    #[serde(default)]
    pub acronym: Option<String>,
    #[serde(default)]
    pub acronyms: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct ProfessorDegree {
    pub level: String,
    #[serde(default)]
    pub start_year: Option<String>,
    #[serde(default)]
    pub end_year: Option<String>,
    #[serde(default)]
    pub course: Option<String>,
    #[serde(default)]
    pub institution: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct ProfessorTaughtDiscipline {
    pub semester: String,
    pub code: String,
    #[serde(default)]
    pub name: Option<String>,
    pub occurrences: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct ScrapedProfessor {
    pub id: String,
    #[serde(default)]
    pub siape: Option<String>,
    pub name: String,
    pub department_id: String,
    pub department_name: String,
    #[serde(default)]
    pub department_ids: Vec<String>,
    #[serde(default)]
    pub discipline_codes: Vec<String>,
    #[serde(default)]
    pub photo_url: Option<String>,
    #[serde(default)]
    pub sigaa_url: Option<String>,
    #[serde(default)]
    pub lattes_url: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub interests: Option<String>,
    #[serde(default)]
    pub education: Vec<ProfessorDegree>,
    #[serde(default)]
    pub taught_disciplines: Vec<ProfessorTaughtDiscipline>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct CourseCatalogItem {
    pub id: String,
    pub name: String,
    pub degree: String,
    pub shift: String,
    pub campus: String,
    pub modality: String,
    #[serde(default)]
    pub coordinator: Option<String>,
    #[serde(default)]
    pub curricula_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct CurriculumDiscipline {
    pub code: String,
    pub name: String,
    pub workload_hours: u32,
    #[serde(default)]
    pub level: Option<u32>,
    pub nature: String,
    #[serde(default)]
    pub prerequisites_raw: Option<String>,
    #[serde(default)]
    pub prerequisites: Vec<String>,
    #[serde(default)]
    pub corequisites_raw: Option<String>,
    #[serde(default)]
    pub corequisites: Vec<String>,
    #[serde(default)]
    pub equivalences_raw: Option<String>,
    #[serde(default)]
    pub equivalences: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct CurriculumStructure {
    pub id: String,
    pub course_id: String,
    pub course_name: String,
    pub code: String,
    #[serde(default)]
    pub created_year: Option<String>,
    pub status: String,
    #[serde(default)]
    pub shift: Option<String>,
    #[serde(default)]
    pub total_hours: Option<u32>,
    #[serde(default)]
    pub mandatory_disciplines: Vec<CurriculumDiscipline>,
    #[serde(default)]
    pub elective_disciplines: Vec<CurriculumDiscipline>,
    #[serde(default)]
    pub complementary_disciplines: Vec<CurriculumDiscipline>,
}

pub struct SigaaGradeScraper;

impl SigaaGradeScraper {
    /// Libera todos os caches estáticos em memória RAM (chamado em eventos de pressão de memória / onTrimMemory no Android).
    pub fn clear_memory_caches() {
        if let Ok(mut lock) = get_classes_lock().try_write() {
            lock.clear();
        }
        if let Ok(mut lock) = get_semesters_lock().try_write() {
            *lock = None;
        }
        if let Ok(mut lock) = get_curricula_lock().try_write() {
            *lock = None;
        }
        if let Ok(mut lock) = get_course_curricula_lock().try_write() {
            *lock = None;
        }
        if let Ok(mut lock) = get_professors_lock().try_write() {
            *lock = None;
        }
        if let Ok(mut lock) = get_courses_lock().try_write() {
            *lock = None;
        }
        if let Ok(mut lock) = get_depts_lock().try_write() {
            *lock = None;
        }
    }

    /// Cliente HTTP para requests com timeout adequado
    fn http_client() -> reqwest::Client {
        reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(30))
            .user_agent(USER_AGENT)
            .build()
            .unwrap_or_else(|_| reqwest::Client::new())
    }

    /// Busca um arquivo JSON diretamente das origens remotas (GitHub Pages / CDN),
    /// útil para catálogos que podem receber novos semestres sem rebuild do app.
    async fn fetch_remote_json<T: for<'de> Deserialize<'de>>(file_name: &str) -> Result<T, String> {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(8))
            .user_agent(USER_AGENT)
            .build()
            .unwrap_or_else(|_| Self::http_client());

        let url_pages = format!("{}/{}", GITHUB_PAGES_BASE_URL, file_name);
        if let Ok(res) = client.get(&url_pages).send().await {
            if res.status().is_success() {
                if let Ok(data) = res.json::<T>().await {
                    return Ok(data);
                }
            }
        }

        let url_raw = format!("{}/{}", CDN_BASE_URL, file_name);
        match client.get(&url_raw).send().await {
            Ok(res) if res.status().is_success() => res.json::<T>().await.map_err(|e| {
                log::warn!(
                    "[SigaaData] Falha ao deserializar JSON remoto de {}: {}",
                    url_raw,
                    e
                );
                "Não foi possível interpretar os dados do catálogo da UnB.".to_string()
            }),
            Ok(res) => Err(crate::http_error::describe_http_status(
                "Catálogo UnB",
                res.status(),
            )),
            Err(e) => Err(crate::http_error::describe_reqwest_error(
                "Catálogo UnB",
                &e,
            )),
        }
    }

    /// Busca um arquivo JSON a partir do disco local (Desktop) ou CDN
    async fn fetch_static_json<T: for<'de> Deserialize<'de>>(file_name: &str) -> Result<T, String> {
        #[cfg(not(target_os = "android"))]
        {
            let mut candidates = vec![
                std::path::PathBuf::from(format!("public/data/{}", file_name)),
                std::path::PathBuf::from(format!("../public/data/{}", file_name)),
                std::path::PathBuf::from(format!("data/{}", file_name)),
                std::path::PathBuf::from(format!("../data/{}", file_name)),
            ];

            if let Ok(cwd) = std::env::current_dir() {
                candidates.push(cwd.join("public").join("data").join(file_name));
                candidates.push(cwd.join("data").join(file_name));
                if let Some(parent) = cwd.parent() {
                    candidates.push(parent.join("public").join("data").join(file_name));
                    candidates.push(parent.join("data").join(file_name));
                }
            }

            if let Ok(exe_path) = std::env::current_exe() {
                if let Some(exe_dir) = exe_path.parent() {
                    candidates.push(exe_dir.join("public").join("data").join(file_name));
                    candidates.push(exe_dir.join("data").join(file_name));
                    candidates.push(
                        exe_dir
                            .join("resources")
                            .join("public")
                            .join("data")
                            .join(file_name),
                    );
                    candidates.push(exe_dir.join("resources").join("data").join(file_name));
                    if let Some(contents_dir) = exe_dir.parent() {
                        candidates.push(
                            contents_dir
                                .join("Resources")
                                .join("public")
                                .join("data")
                                .join(file_name),
                        );
                        candidates
                            .push(contents_dir.join("Resources").join("data").join(file_name));
                    }
                }
            }

            for path in &candidates {
                if path.exists() {
                    if let Ok(content) = std::fs::read_to_string(path) {
                        if let Ok(data) = serde_json::from_str::<T>(&content) {
                            return Ok(data);
                        }
                    }
                }
            }
        }

        let client = Self::http_client();
        let url_pages = format!("{}/{}", GITHUB_PAGES_BASE_URL, file_name);
        if let Ok(res) = client.get(&url_pages).send().await {
            if res.status().is_success() {
                if let Ok(data) = res.json::<T>().await {
                    return Ok(data);
                }
            }
        }

        let url_raw = format!("{}/{}", CDN_BASE_URL, file_name);
        match client.get(&url_raw).send().await {
            Ok(res) if res.status().is_success() => res.json::<T>().await.map_err(|e| {
                log::warn!(
                    "[SigaaData] Falha ao deserializar JSON de {}: {}",
                    url_raw,
                    e
                );
                "Não foi possível interpretar os dados do catálogo da UnB.".to_string()
            }),
            Ok(res) => Err(crate::http_error::describe_http_status(
                "Catálogo UnB",
                res.status(),
            )),
            Err(e) => Err(crate::http_error::describe_reqwest_error(
                "Catálogo UnB",
                &e,
            )),
        }
    }

    /// Obtém a lista de departamentos da UnB consumindo o JSON estático com fallback
    pub async fn fetch_departments() -> Result<Vec<Department>, String> {
        // Verifica cache de memória
        {
            let lock = get_depts_lock().read().await;
            if let Some(cached) = &*lock {
                return Ok(cached.clone());
            }
        }

        match Self::fetch_static_json::<Vec<Department>>("departments.json").await {
            Ok(departments) if !departments.is_empty() => {
                let mut lock = get_depts_lock().write().await;
                *lock = Some(departments.clone());
                Ok(departments)
            }
            Ok(_) | Err(_) => {
                // Fallback offline resiliente
                log::warn!("[SigaaData] Usando departamentos de fallback offline");
                Ok(Self::fallback_departments())
            }
        }
    }

    /// Obtém a lista de semestres ofertados priorizando o semesters.json remoto
    /// (GitHub Pages / CDN) com fallback para o snapshot embutido em disco.
    pub async fn fetch_semesters() -> Result<Vec<SemesterOption>, String> {
        {
            let lock = get_semesters_lock().read().await;
            if let Some(cached) = &*lock {
                return Ok(cached.clone());
            }
        }

        let (fetched, from_remote) =
            match Self::fetch_remote_json::<Vec<SemesterOption>>("semesters.json").await {
                Ok(semesters) if !semesters.is_empty() => (Ok(semesters), true),
                _ => (
                    Self::fetch_static_json::<Vec<SemesterOption>>("semesters.json").await,
                    false,
                ),
            };

        match fetched {
            Ok(semesters) if !semesters.is_empty() => {
                let clean: Vec<SemesterOption> =
                    semesters.into_iter().filter(|s| s.period != "3").collect();
                if !clean.is_empty() {
                    if from_remote {
                        let mut lock = get_semesters_lock().write().await;
                        *lock = Some(clean.clone());
                    }
                    return Ok(clean);
                }
            }
            Ok(_) | Err(_) => {}
        }

        Ok(Vec::new())
    }

    /// Obtém as turmas ofertadas para o semestre `(year, period)` filtrando pelo ID do departamento
    /// (ou todas se `department_id` for "ALL" ou vazio).
    pub async fn scrape_department_classes(
        department_id: &str,
        year: &str,
        period: &str,
    ) -> Result<Vec<ScrapedDiscipline>, String> {
        let is_all = department_id.is_empty()
            || department_id.eq_ignore_ascii_case("all")
            || department_id == "*";
        let sem_key = format!("{year}-{period}");

        // 1. Tenta cache em memória para este semestre
        {
            let lock = get_classes_lock().read().await;
            if let Some(cached) = lock.get(&sem_key) {
                if is_all {
                    return Ok(cached.clone());
                }
                let filtered: Vec<ScrapedDiscipline> = cached
                    .iter()
                    .filter(|d| d.department_id == department_id)
                    .cloned()
                    .collect();
                if !filtered.is_empty() {
                    return Ok(filtered);
                } else {
                    return Ok(Self::fallback_disciplines_for_dept(department_id));
                }
            }
        }

        // 2. Busca o arquivo específico do semestre (`classes-{year}-{period}.json`)
        let semester_filename = format!("classes-{year}-{period}.json");
        let mut fetch_result =
            Self::fetch_static_json::<Vec<ScrapedDiscipline>>(&semester_filename).await;

        // Fallback para `classes.json` apenas quando o semestre solicitado é o semestre atual
        // (evita retornar turmas do semestre atual ao selecionar um semestre futuro ainda sem oferta)
        if fetch_result.is_err() {
            let semesters = Self::fetch_semesters().await.unwrap_or_default();
            let is_current_semester = if semesters.is_empty() {
                use chrono::Datelike;
                let now = chrono::Local::now();
                let current_year = now.year().to_string();
                let current_period = if now.month() <= 6 { "1" } else { "2" };
                year == current_year && period == current_period
            } else {
                semesters
                    .iter()
                    .any(|s| s.year == year && s.period == period && s.is_current)
            };
            if is_current_semester {
                fetch_result =
                    Self::fetch_static_json::<Vec<ScrapedDiscipline>>("classes.json").await;
            } else {
                log::info!(
                    "[SigaaData] Sem arquivo {} disponível para semestre não-corrente no momento.",
                    semester_filename
                );
                return Ok(Vec::new());
            }
        }

        match fetch_result {
            Ok(all_disciplines) => {
                let filtered: Vec<ScrapedDiscipline> = if is_all {
                    all_disciplines.clone()
                } else {
                    all_disciplines
                        .iter()
                        .filter(|d| d.department_id == department_id)
                        .cloned()
                        .collect()
                };

                // Armazena no cache indexado pelo semestre
                let mut lock = get_classes_lock().write().await;
                lock.insert(sem_key, all_disciplines);

                if filtered.is_empty() && !is_all {
                    Ok(Self::fallback_disciplines_for_dept(department_id))
                } else {
                    Ok(filtered)
                }
            }
            Err(e) => {
                log::warn!(
                    "[SigaaData] Erro ao buscar turmas estáticas ({}), usando fallback local para depto {}",
                    e,
                    department_id
                );
                Ok(Self::fallback_disciplines_for_dept(department_id))
            }
        }
    }

    /// Obtém o catálogo de cursos de graduação da UnB
    pub async fn fetch_courses_catalog() -> Result<Vec<CourseCatalogItem>, String> {
        {
            let lock = get_courses_lock().read().await;
            if let Some(cached) = &*lock {
                return Ok(cached.clone());
            }
        }

        match Self::fetch_static_json::<Vec<CourseCatalogItem>>("courses.json").await {
            Ok(courses) if !courses.is_empty() => {
                let mut lock = get_courses_lock().write().await;
                *lock = Some(courses.clone());
                Ok(courses)
            }
            Ok(_) | Err(_) => {
                log::warn!("[SigaaData] Usando catálogo de cursos de fallback offline");
                Ok(Self::fallback_courses())
            }
        }
    }

    /// Obtém as estruturas curriculares de um curso
    pub async fn fetch_course_curriculum(
        course_id: &str,
    ) -> Result<Vec<CurriculumStructure>, String> {
        // course_id do catálogo é numérico; a checagem barra path traversal no nome de arquivo
        let safe_id = !course_id.is_empty() && course_id.chars().all(|c| c.is_ascii_alphanumeric());

        // 1. Arquivo por curso no CDN (~centenas de KB) — evita baixar curricula.json
        //    inteiro (~40 MB) quando só as matrizes de um curso importam.
        if safe_id {
            {
                let lock = get_course_curricula_lock().read().await;
                if let Some((cached_id, cached)) = &*lock {
                    if cached_id == course_id {
                        return Ok(cached.clone());
                    }
                }
            }

            let file_name = format!("curricula/{}.json", course_id);
            if let Ok(per_course) =
                Self::fetch_static_json::<Vec<CurriculumStructure>>(&file_name).await
            {
                if !per_course.is_empty() {
                    let mut lock = get_course_curricula_lock().write().await;
                    *lock = Some((course_id.to_string(), per_course.clone()));
                    return Ok(per_course);
                }
            }
        }

        {
            let lock = get_curricula_lock().read().await;
            if let Some(cached) = &*lock {
                let filtered: Vec<CurriculumStructure> = cached
                    .iter()
                    .filter(|c| c.course_id == course_id)
                    .cloned()
                    .collect();
                if !filtered.is_empty() {
                    return Ok(filtered);
                }
            }
        }

        match Self::fetch_static_json::<Vec<CurriculumStructure>>("curricula.json").await {
            Ok(all_curricula) => {
                let filtered: Vec<CurriculumStructure> = all_curricula
                    .iter()
                    .filter(|c| c.course_id == course_id)
                    .cloned()
                    .collect();

                let mut lock = get_curricula_lock().write().await;
                *lock = Some(all_curricula);

                Ok(filtered)
            }
            Err(e) => {
                log::warn!(
                    "[SigaaData] Erro ao buscar currículos estáticos ({}) para o curso {}",
                    e,
                    course_id
                );
                Err(e)
            }
        }
    }

    /// Obtém todas as estruturas curriculares catalogadas da UnB
    pub async fn fetch_all_curricula() -> Result<Vec<CurriculumStructure>, String> {
        {
            let lock = get_curricula_lock().read().await;
            if let Some(cached) = &*lock {
                return Ok(cached.clone());
            }
        }

        match Self::fetch_static_json::<Vec<CurriculumStructure>>("curricula.json").await {
            Ok(all_curricula) => {
                let mut lock = get_curricula_lock().write().await;
                *lock = Some(all_curricula.clone());
                Ok(all_curricula)
            }
            Err(e) => {
                log::warn!("[SigaaData] Erro ao carregar todos os currículos: {}", e);
                Ok(vec![])
            }
        }
    }

    /// Filtra estruturas curriculares por prefixo de código diretamente em Rust,
    /// evitando trafegar ~26 MB de `curricula.json` pela ponte IPC.
    pub async fn find_curricula_by_prefix(
        prefix: &str,
    ) -> Result<Vec<CurriculumStructure>, String> {
        let trimmed = prefix.trim();
        if trimmed.is_empty() {
            return Ok(vec![]);
        }

        let ensure_cached = || async {
            {
                let lock = get_curricula_lock().read().await;
                if let Some(cached) = &*lock {
                    return Ok(cached
                        .iter()
                        .filter(|c| c.code.starts_with(trimmed))
                        .cloned()
                        .collect::<Vec<_>>());
                }
            }

            let all_curricula =
                Self::fetch_static_json::<Vec<CurriculumStructure>>("curricula.json").await?;
            let matched: Vec<CurriculumStructure> = all_curricula
                .iter()
                .filter(|c| c.code.starts_with(trimmed))
                .cloned()
                .collect();

            let mut lock = get_curricula_lock().write().await;
            *lock = Some(all_curricula);
            Ok::<Vec<CurriculumStructure>, String>(matched)
        };

        match ensure_cached().await {
            Ok(list) => Ok(list),
            Err(e) => {
                log::warn!(
                    "[SigaaData] Erro ao buscar currículos por prefixo '{}': {}",
                    trimmed,
                    e
                );
                Ok(vec![])
            }
        }
    }

    /// Busca uma única matriz curricular por `id` ou `code` exato/prefixo em Rust,
    /// sem serializar os ~26 MB do catálogo inteiro para a WebView.
    pub async fn find_curriculum_by_id_or_code(
        curriculum_id: Option<&str>,
        curriculum_code: Option<&str>,
    ) -> Result<Option<CurriculumStructure>, String> {
        let target_id = curriculum_id.map(str::trim).filter(|s| !s.is_empty());
        let target_code = curriculum_code.map(str::trim).filter(|s| !s.is_empty());
        if target_id.is_none() && target_code.is_none() {
            return Ok(None);
        }

        let pick = |list: &[CurriculumStructure]| -> Option<CurriculumStructure> {
            if let Some(id) = target_id {
                if let Some(found) = list.iter().find(|c| c.id == id) {
                    return Some(found.clone());
                }
            }
            if let Some(code) = target_code {
                if let Some(found) = list.iter().find(|c| c.code == code) {
                    return Some(found.clone());
                }
                if let Some(prefix) = code.split('/').next().filter(|p| !p.is_empty()) {
                    if let Some(found) = list.iter().find(|c| c.code.starts_with(prefix)) {
                        return Some(found.clone());
                    }
                }
            }
            None
        };

        {
            let lock = get_curricula_lock().read().await;
            if let Some(cached) = &*lock {
                return Ok(pick(cached));
            }
        }

        match Self::fetch_static_json::<Vec<CurriculumStructure>>("curricula.json").await {
            Ok(all_curricula) => {
                let found = pick(&all_curricula);
                let mut lock = get_curricula_lock().write().await;
                *lock = Some(all_curricula);
                Ok(found)
            }
            Err(e) => {
                log::warn!(
                    "[SigaaData] Erro ao localizar currículo (id={:?}, code={:?}): {}",
                    target_id,
                    target_code,
                    e
                );
                Ok(None)
            }
        }
    }

    /// Filtra disciplinas/turmas por consulta textual (código, nome ou sigla, sem acentos)
    /// diretamente em Rust, evitando varredura e normalização NFD na main thread JS.
    pub async fn search_department_classes(
        department_id: &str,
        year: &str,
        period: &str,
        query: &str,
    ) -> Result<Vec<ScrapedDiscipline>, String> {
        let all = Self::scrape_department_classes(department_id, year, period).await?;
        let normalized_q = normalize_pt_search_text(query);
        if normalized_q.is_empty() {
            return Ok(all);
        }

        let filtered = all
            .into_iter()
            .filter(|d| {
                if normalize_pt_search_text(&d.code).contains(&normalized_q) {
                    return true;
                }
                if normalize_pt_search_text(&d.name).contains(&normalized_q) {
                    return true;
                }
                if let Some(acr) = &d.acronym {
                    if normalize_pt_search_text(acr) == normalized_q {
                        return true;
                    }
                }
                d.acronyms
                    .iter()
                    .any(|a| normalize_pt_search_text(a) == normalized_q)
            })
            .collect();

        Ok(filtered)
    }

    /// Obtém o catálogo de docentes publicado em professors.json.
    /// Não raspa o SIGAA como fallback: se o catálogo estiver indisponível,
    /// degrada para uma lista vazia (avaliações sem docentes verificados).
    /// O catálogo é gerado pelo scraper próprio (professors-scraper.ts) e
    /// publicado pelo workflow trimestral scrape-professors.yml.
    pub async fn fetch_professors() -> Result<Vec<ScrapedProfessor>, String> {
        {
            let lock = get_professors_lock().read().await;
            if let Some(cached) = &*lock {
                return Ok(cached.clone());
            }
        }

        let _guard = get_professors_fetch_lock().lock().await;
        {
            let lock = get_professors_lock().read().await;
            if let Some(cached) = &*lock {
                return Ok(cached.clone());
            }
        }

        if let Ok(professors) =
            Self::fetch_static_json::<Vec<ScrapedProfessor>>("professors.json").await
        {
            if !professors.is_empty() {
                let mut lock = get_professors_lock().write().await;
                *lock = Some(professors.clone());
                return Ok(professors);
            }
        }

        // Degrada sem docentes verificados em vez de raspar o SIGAA inteiro
        // dentro do app; a síntese "catálogo a partir das turmas" vive apenas
        // no scraper (GradeScraper.buildProfessorsCatalog).
        Ok(Vec::new())
    }

    pub fn warm_professors_cache(professors: Vec<ScrapedProfessor>) {
        if professors.is_empty() {
            return;
        }
        if let Ok(mut lock) = get_professors_lock().try_write() {
            if lock.is_none() {
                *lock = Some(professors);
            }
        }
    }

    /// Lista padrão de departamentos UnB para contingência offline
    pub fn fallback_departments() -> Vec<Department> {
        vec![
            Department {
                id: "508".into(),
                name: "DEPTO CIÊNCIAS DA COMPUTAÇÃO - CIC".into(),
            },
            Department {
                id: "518".into(),
                name: "DEPARTAMENTO DE MATEMÁTICA - MAT".into(),
            },
            Department {
                id: "514".into(),
                name: "DEPTO ESTATÍSTICA - EST".into(),
            },
            Department {
                id: "443".into(),
                name: "DEPTO ENGENHARIA ELÉTRICA - ENE".into(),
            },
            Department {
                id: "449".into(),
                name: "DEPARTAMENTO DE ENGENHARIA MECÂNICA - ENM".into(),
            },
            Department {
                id: "440".into(),
                name: "DEPARTAMENTO DE ENGENHARIA CIVIL E AMBIENTAL - ENC".into(),
            },
            Department {
                id: "524".into(),
                name: "INSTITUTO DE FÍSICA - IF".into(),
            },
            Department {
                id: "610".into(),
                name: "INSTITUTO DE QUÍMICA - IQ".into(),
            },
            Department {
                id: "327".into(),
                name: "DEPTO ADMINISTRAÇÃO - ADM".into(),
            },
            Department {
                id: "333".into(),
                name: "DEPTO CIÊNCIAS CONTÁBEIS ATUARIAIS - CCA".into(),
            },
            Department {
                id: "335".into(),
                name: "DEPTO ECONOMIA - ECO".into(),
            },
            Department {
                id: "673".into(),
                name: "CAMPUS UNB GAMA - FGA".into(),
            },
            Department {
                id: "672".into(),
                name: "CAMPUS UNB CEILÂNDIA - FCE".into(),
            },
            Department {
                id: "675".into(),
                name: "CAMPUS UNB PLANALTINA - FUP".into(),
            },
            Department {
                id: "401".into(),
                name: "FACULDADE DE DIREITO - FD".into(),
            },
            Department {
                id: "379".into(),
                name: "FACULDADE DE MEDICINA - FM".into(),
            },
        ]
    }

    /// Catálogo semente de disciplinas para contingência offline
    pub fn fallback_disciplines_for_dept(dept_id: &str) -> Vec<ScrapedDiscipline> {
        match dept_id {
            "508" => vec![
                ScrapedDiscipline {
                    code: "CIC0004".into(),
                    name: "ALGORITMOS E PROGRAMAÇÃO DE COMPUTADORES".into(),
                    department_id: "508".into(),
                    acronym: Some("APC".into()),
                    acronyms: vec!["APC".into()],
                    classes: vec![ScrapedClass {
                        id: "CIC0004-01".into(),
                        discipline_code: "CIC0004".into(),
                        discipline_name: "ALGORITMOS E PROGRAMAÇÃO DE COMPUTADORES".into(),
                        class_code: "01".into(),
                        teachers: vec!["Prof. Carla Rocha".into()],
                        classroom: "PJC BT 110".into(),
                        schedule_code: "24M34".into(),
                        schedule_description: Some("Segunda e Quarta 10:00 às 11:50".into()),
                        date_range: None,
                        schedule_slots: vec![
                            ScheduleSlot {
                                day: 2,
                                day_name: "Seg".into(),
                                shift: 'M',
                                period: 3,
                                time_range: "10:00 - 10:55".into(),
                                global_slot_index: 2,
                            },
                            ScheduleSlot {
                                day: 2,
                                day_name: "Seg".into(),
                                shift: 'M',
                                period: 4,
                                time_range: "10:55 - 11:50".into(),
                                global_slot_index: 3,
                            },
                            ScheduleSlot {
                                day: 4,
                                day_name: "Qua".into(),
                                shift: 'M',
                                period: 3,
                                time_range: "10:00 - 10:55".into(),
                                global_slot_index: 2,
                            },
                            ScheduleSlot {
                                day: 4,
                                day_name: "Qua".into(),
                                shift: 'M',
                                period: 4,
                                time_range: "10:55 - 11:50".into(),
                                global_slot_index: 3,
                            },
                        ],
                        vacancies: Some(40),
                        occupied: Some(38),
                    }],
                },
                ScrapedDiscipline {
                    code: "CIC0090".into(),
                    name: "ESTRUTURAS DE DADOS".into(),
                    department_id: "508".into(),
                    acronym: Some("ED".into()),
                    acronyms: vec!["ED".into()],
                    classes: vec![ScrapedClass {
                        id: "CIC0090-01".into(),
                        discipline_code: "CIC0090".into(),
                        discipline_name: "ESTRUTURAS DE DADOS".into(),
                        class_code: "01".into(),
                        teachers: vec!["Prof. Carlos Eduardo".into()],
                        classroom: "PJC BT 112".into(),
                        schedule_code: "24T23".into(),
                        schedule_description: Some("Segunda e Quarta 14:00 às 15:50".into()),
                        date_range: None,
                        schedule_slots: vec![
                            ScheduleSlot {
                                day: 2,
                                day_name: "Seg".into(),
                                shift: 'T',
                                period: 2,
                                time_range: "14:00 - 14:55".into(),
                                global_slot_index: 6,
                            },
                            ScheduleSlot {
                                day: 2,
                                day_name: "Seg".into(),
                                shift: 'T',
                                period: 3,
                                time_range: "14:55 - 15:50".into(),
                                global_slot_index: 7,
                            },
                            ScheduleSlot {
                                day: 4,
                                day_name: "Qua".into(),
                                shift: 'T',
                                period: 2,
                                time_range: "14:00 - 14:55".into(),
                                global_slot_index: 6,
                            },
                            ScheduleSlot {
                                day: 4,
                                day_name: "Qua".into(),
                                shift: 'T',
                                period: 3,
                                time_range: "14:55 - 15:50".into(),
                                global_slot_index: 7,
                            },
                        ],
                        vacancies: Some(40),
                        occupied: Some(39),
                    }],
                },
            ],
            "518" => vec![ScrapedDiscipline {
                code: "MAT0025".into(),
                name: "CÁLCULO 1".into(),
                department_id: "518".into(),
                acronym: Some("C1".into()),
                acronyms: vec!["C1".into(), "CI".into()],
                classes: vec![ScrapedClass {
                    id: "MAT0025-01".into(),
                    discipline_code: "MAT0025".into(),
                    discipline_name: "CÁLCULO 1".into(),
                    class_code: "01".into(),
                    teachers: vec!["Prof. Luciana Maria".into()],
                    classroom: "ICC CENTRO AT 10".into(),
                    schedule_code: "246M12".into(),
                    schedule_description: Some("Segunda, Quarta e Sexta 08:00 às 09:50".into()),
                    date_range: None,
                    schedule_slots: vec![
                        ScheduleSlot {
                            day: 2,
                            day_name: "Seg".into(),
                            shift: 'M',
                            period: 1,
                            time_range: "08:00 - 08:55".into(),
                            global_slot_index: 0,
                        },
                        ScheduleSlot {
                            day: 2,
                            day_name: "Seg".into(),
                            shift: 'M',
                            period: 2,
                            time_range: "08:55 - 09:50".into(),
                            global_slot_index: 1,
                        },
                        ScheduleSlot {
                            day: 4,
                            day_name: "Qua".into(),
                            shift: 'M',
                            period: 1,
                            time_range: "08:00 - 08:55".into(),
                            global_slot_index: 0,
                        },
                        ScheduleSlot {
                            day: 4,
                            day_name: "Qua".into(),
                            shift: 'M',
                            period: 2,
                            time_range: "08:55 - 09:50".into(),
                            global_slot_index: 1,
                        },
                        ScheduleSlot {
                            day: 6,
                            day_name: "Sex".into(),
                            shift: 'M',
                            period: 1,
                            time_range: "08:00 - 08:55".into(),
                            global_slot_index: 0,
                        },
                        ScheduleSlot {
                            day: 6,
                            day_name: "Sex".into(),
                            shift: 'M',
                            period: 2,
                            time_range: "08:55 - 09:50".into(),
                            global_slot_index: 1,
                        },
                    ],
                    vacancies: Some(60),
                    occupied: Some(58),
                }],
            }],
            _ => vec![ScrapedDiscipline {
                code: "EST0023".into(),
                name: "PROBABILIDADE E ESTATÍSTICA".into(),
                department_id: dept_id.to_string(),
                acronym: Some("PE".into()),
                acronyms: vec!["PE".into()],
                classes: vec![ScrapedClass {
                    id: "EST0023-01".into(),
                    discipline_code: "EST0023".into(),
                    discipline_name: "PROBABILIDADE E ESTATÍSTICA".into(),
                    class_code: "01".into(),
                    teachers: vec!["Prof. Maria Antonia".into()],
                    classroom: "ICC ALA SUL AT 30".into(),
                    schedule_code: "24T45".into(),
                    schedule_description: Some("Segunda e Quarta 16:00 às 17:50".into()),
                    date_range: None,
                    schedule_slots: vec![
                        ScheduleSlot {
                            day: 2,
                            day_name: "Seg".into(),
                            shift: 'T',
                            period: 4,
                            time_range: "16:00 - 16:55".into(),
                            global_slot_index: 8,
                        },
                        ScheduleSlot {
                            day: 2,
                            day_name: "Seg".into(),
                            shift: 'T',
                            period: 5,
                            time_range: "16:55 - 17:50".into(),
                            global_slot_index: 9,
                        },
                        ScheduleSlot {
                            day: 4,
                            day_name: "Qua".into(),
                            shift: 'T',
                            period: 4,
                            time_range: "16:00 - 16:55".into(),
                            global_slot_index: 8,
                        },
                        ScheduleSlot {
                            day: 4,
                            day_name: "Qua".into(),
                            shift: 'T',
                            period: 5,
                            time_range: "16:55 - 17:50".into(),
                            global_slot_index: 9,
                        },
                    ],
                    vacancies: Some(45),
                    occupied: Some(40),
                }],
            }],
        }
    }

    /// Catálogo de cursos para contingência offline
    pub fn fallback_courses() -> Vec<CourseCatalogItem> {
        vec![
            CourseCatalogItem {
                id: "414112".into(),
                name: "ADMINISTRAÇÃO".into(),
                degree: "Bacharelado".into(),
                shift: "DIURNO".into(),
                campus: "BRASÍLIA".into(),
                modality: "Presencial".into(),
                coordinator: Some("CARLA PEIXOTO BORGES".into()),
                curricula_ids: vec!["456".into()],
            },
            CourseCatalogItem {
                id: "414002".into(),
                name: "CIÊNCIA DA COMPUTAÇÃO".into(),
                degree: "Bacharelado".into(),
                shift: "DIURNO".into(),
                campus: "BRASÍLIA".into(),
                modality: "Presencial".into(),
                coordinator: Some("Prof. Coordenador CIC".into()),
                curricula_ids: vec!["508".into()],
            },
            CourseCatalogItem {
                id: "414003".into(),
                name: "ENGENHARIA DE SOFTWARE".into(),
                degree: "Bacharelado".into(),
                shift: "DIURNO".into(),
                campus: "GAMA".into(),
                modality: "Presencial".into(),
                coordinator: Some("Prof. Coordenador FGA".into()),
                curricula_ids: vec!["673".into()],
            },
        ]
    }

    /// Estruturas curriculares de fallback
    pub fn fallback_curricula_for_course(course_id: &str) -> Vec<CurriculumStructure> {
        vec![CurriculumStructure {
            id: format!("{}-default", course_id),
            course_id: course_id.to_string(),
            course_name: "Curso UnB".to_string(),
            code: "1/2026".to_string(),
            created_year: Some("2026".to_string()),
            status: "Ativa".to_string(),
            shift: Some("Diurno".to_string()),
            total_hours: Some(3000),
            mandatory_disciplines: vec![
                CurriculumDiscipline {
                    code: "CIC0004".to_string(),
                    name: "ALGORITMOS E PROGRAMAÇÃO DE COMPUTADORES".to_string(),
                    workload_hours: 60,
                    level: Some(1),
                    nature: "Obrigatória".to_string(),
                    prerequisites_raw: None,
                    prerequisites: vec![],
                    corequisites_raw: None,
                    corequisites: vec![],
                    equivalences_raw: None,
                    equivalences: vec![],
                },
                CurriculumDiscipline {
                    code: "MAT0025".to_string(),
                    name: "CÁLCULO 1".to_string(),
                    workload_hours: 90,
                    level: Some(1),
                    nature: "Obrigatória".to_string(),
                    prerequisites_raw: None,
                    prerequisites: vec![],
                    corequisites_raw: None,
                    corequisites: vec![],
                    equivalences_raw: None,
                    equivalences: vec![],
                },
            ],
            elective_disciplines: vec![],
            complementary_disciplines: vec![],
        }]
    }
}

fn normalize_pt_search_text(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.trim().chars() {
        let mapped = match ch {
            'á' | 'à' | 'â' | 'ã' | 'ä' | 'Á' | 'À' | 'Â' | 'Ã' | 'Ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' | 'É' | 'È' | 'Ê' | 'Ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' | 'Í' | 'Ì' | 'Î' | 'Ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' | 'Ó' | 'Ò' | 'Ô' | 'Õ' | 'Ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' | 'Ú' | 'Ù' | 'Û' | 'Ü' => 'u',
            'ç' | 'Ç' => 'c',
            'ñ' | 'Ñ' => 'n',
            other => other.to_ascii_lowercase(),
        };
        out.push(mapped);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_fallback_departments() {
        let depts = SigaaGradeScraper::fallback_departments();
        assert!(!depts.is_empty());
        assert!(depts.iter().any(|d| d.id == "508"));
    }

    #[test]
    fn test_fallback_disciplines_cic() {
        let disc = SigaaGradeScraper::fallback_disciplines_for_dept("508");
        assert!(!disc.is_empty());
        assert_eq!(disc[0].code, "CIC0004");
    }

    #[tokio::test]
    async fn test_fetch_departments_fallback() {
        let depts = SigaaGradeScraper::fetch_departments().await.unwrap();
        assert!(!depts.is_empty());
        println!("Loaded departments count: {}", depts.len());
        // Verifica se carregou os departamentos (fallback tem ~14, dados completos têm 200+)
        assert!(depts.len() >= 10);
        assert!(depts.iter().any(|d| d.id == "508"));
    }

    #[tokio::test]
    async fn test_scrape_department_classes_fallback() {
        let disc = SigaaGradeScraper::scrape_department_classes("508", "2026", "2")
            .await
            .unwrap();
        assert!(!disc.is_empty());
        println!("Loaded CIC disciplines count: {}", disc.len());
        // Garante que todas pertencem ao departamento CIC (508) e contém disciplinas conhecidas
        assert!(disc.iter().all(|d| d.department_id == "508"));
        assert!(disc.iter().any(|d| d.code == "CIC0004"));
    }

    #[tokio::test]
    async fn test_scrape_department_classes_all() {
        let disc = SigaaGradeScraper::scrape_department_classes("ALL", "2026", "2")
            .await
            .unwrap();
        assert!(!disc.is_empty());
        println!("Loaded ALL disciplines count: {}", disc.len());
        // A grade completa da UnB varia dinamicamente por semestre (~4000+ turmas)
        assert!(disc.len() >= 1000);
    }

    /// Guardrail de compatibilidade retroativa do CDN (gh-pages):
    #[tokio::test]
    async fn test_cdn_backward_and_forward_compatibility_contract() {
        // 1. Contrato real dos arquivos de dados atuais
        let courses = SigaaGradeScraper::fetch_courses_catalog().await.unwrap();
        assert!(
            courses.len() >= 50,
            "courses.json deve deserializar o catálogo completo"
        );

        let all_curricula = SigaaGradeScraper::fetch_all_curricula().await.unwrap();
        assert!(
            !all_curricula.is_empty(),
            "curricula.json deve deserializar sem erro de contrato"
        );

        // 2. Simulação de evolução do CDN (novos campos desconhecidos adicionados pelo scraper no futuro)
        // Clientes antigos instalados via Microsoft Store / Android NÃO devem falhar ao encontrar campos novos.
        let future_course_json = r#"[{
            "id": "414002",
            "name": "CIÊNCIA DA COMPUTAÇÃO",
            "degree": "Bacharelado",
            "shift": "DIURNO",
            "campus": "BRASÍLIA",
            "modality": "Presencial",
            "future_schema_v2_field": "ignorado_com_seguranca",
            "nested_new_feature": { "enabled": true }
        }]"#;
        let parsed_courses: Vec<CourseCatalogItem> =
            serde_json::from_str(future_course_json).expect("Deve ignorar campos futuros no JSON");
        assert_eq!(parsed_courses.len(), 1);
        assert_eq!(parsed_courses[0].id, "414002");

        // 3. Simulação de payload minimalista (campos #[serde(default)] omitidos)
        let minimal_discipline_json = r#"[{
            "code": "CIC0004",
            "name": "APC",
            "department_id": "508",
            "classes": [{
                "id": "CIC0004-01",
                "discipline_code": "CIC0004",
                "discipline_name": "APC",
                "class_code": "01",
                "schedule_code": "24M34"
            }]
        }]"#;
        let parsed_disc: Vec<ScrapedDiscipline> = serde_json::from_str(minimal_discipline_json)
            .expect("Deve aplicar defaults para campos opcionais ausentes");
        assert_eq!(parsed_disc[0].classes[0].teachers.len(), 0);
        assert_eq!(parsed_disc[0].classes[0].schedule_slots.len(), 0);
    }

    #[test]
    fn test_normalize_pt_search_text() {
        assert_eq!(normalize_pt_search_text("  Cálculo 1  "), "calculo 1");
        assert_eq!(
            normalize_pt_search_text("Organização e Arquitetura"),
            "organizacao e arquitetura"
        );
        assert_eq!(normalize_pt_search_text("CIC0004"), "cic0004");
    }
}
