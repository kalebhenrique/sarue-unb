use crate::grade_scraper::ProfessorTaughtDiscipline;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Arc, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tokio::sync::{Mutex, RwLock};

const CDN_URLS: [&str; 2] = [
    "https://kalebhenrique.github.io/sarue-unb/data/professor-evaluations.json",
    "https://raw.githubusercontent.com/kalebhenrique/sarue-unb/gh-pages/data/professor-evaluations.json",
];

const DISK_CACHE_FILENAME: &str = "professor-evaluations-cache.json";
const DISK_CACHE_TTL: Duration = Duration::from_secs(24 * 60 * 60);
const CONSENSUS_MIN_EVALUATIONS: usize = 3;
const CONSENSUS_MAJORITY_RATIO: f64 = 0.6;

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ProfessorEvaluationDto {
    pub id: String,
    #[serde(default)]
    pub timestamp: String,
    #[serde(default)]
    pub created_at_iso: String,
    pub campus: String,
    #[serde(default)]
    pub campus_raw: String,
    pub discipline: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub discipline_raw: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub discipline_code: Option<String>,
    #[serde(default)]
    pub modality: String,
    #[serde(default)]
    pub semester: String,
    #[serde(default)]
    pub department: String,
    pub professor: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub professor_raw: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub siape: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub photo_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_sigaa_verified: Option<bool>,
    #[serde(default)]
    pub didatica_score: Option<f64>,
    #[serde(default)]
    pub didatica_raw: String,
    #[serde(default)]
    pub difficulty: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub difficulty_level: Option<String>,
    #[serde(default)]
    pub workload: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workload_level: Option<String>,
    #[serde(default)]
    pub material: String,
    pub recommendation: String,
    #[serde(default)]
    pub recommendation_raw: String,
    #[serde(default)]
    pub feedback: String,
    #[serde(default)]
    pub evaluation_methods: String,
    #[serde(default)]
    pub has_monitor: String,
    #[serde(default)]
    pub attendance: String,
    #[serde(default)]
    pub attendance_strictness: String,
    #[serde(default)]
    pub outcome: String,
    #[serde(default)]
    pub cares_about_students: String,
    #[serde(default)]
    pub learned_content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ProfessorDegreeEvalDto {
    pub level: String,
    #[serde(default, alias = "start_year", skip_serializing_if = "Option::is_none")]
    pub start_year: Option<String>,
    #[serde(default, alias = "end_year", skip_serializing_if = "Option::is_none")]
    pub end_year: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub course: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub institution: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ProfessorSigaaProfileDto {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sigaa_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lattes_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub interests: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub education: Option<Vec<ProfessorDegreeEvalDto>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub taught_disciplines: Option<Vec<ProfessorTaughtDiscipline>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ProfessorSummaryDto {
    pub professor_key: String,
    pub professor_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub siape: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub photo_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_sigaa_verified: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sigaa_profile: Option<ProfessorSigaaProfileDto>,
    pub evaluations_count: u32,
    pub average_didatica: Option<f64>,
    pub recommend_yes_count: u32,
    pub recommend_depende_count: u32,
    pub recommend_no_count: u32,
    pub recommendation_rate: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub has_consistent_levels: Option<bool>,
    pub campuses: Vec<String>,
    pub departments: Vec<String>,
    pub disciplines: Vec<String>,
    pub evaluations: Vec<ProfessorEvaluationDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct DisciplineSummaryDto {
    pub discipline_key: String,
    pub discipline_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub discipline_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_sigaa_verified: Option<bool>,
    pub evaluations_count: u32,
    pub professors_count: u32,
    pub average_didatica: Option<f64>,
    pub recommend_yes_count: u32,
    pub recommend_depende_count: u32,
    pub recommend_no_count: u32,
    pub recommendation_rate: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub has_consistent_levels: Option<bool>,
    pub campuses: Vec<String>,
    pub departments: Vec<String>,
    pub professors: Vec<String>,
    pub evaluations: Vec<ProfessorEvaluationDto>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ProfessorEvaluationFiltersDto {
    #[serde(default)]
    pub query: Option<String>,
    #[serde(default)]
    pub campus: Option<String>,
    #[serde(default)]
    pub recommendation: Option<String>,
    #[serde(default)]
    pub difficulty: Option<String>,
    #[serde(default)]
    pub attendance: Option<String>,
    #[serde(default)]
    pub sort_by: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ProfessorEvaluationsQueryResultDto {
    pub summaries: Vec<ProfessorSummaryDto>,
    pub discipline_summaries: Vec<DisciplineSummaryDto>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unfiltered_summaries: Option<Vec<ProfessorSummaryDto>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unfiltered_discipline_summaries: Option<Vec<DisciplineSummaryDto>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PreEnrichedBundleJson {
    #[serde(default)]
    evaluations: Vec<ProfessorEvaluationDto>,
    #[serde(default)]
    profiles_by_siape: HashMap<String, ProfessorSigaaProfileDto>,
}

struct EvalSearchEntry {
    campus: String,
    recommendation: String,
    difficulty_level: Option<String>,
    attendance_strictness: String,
    prof_norm: String,
    prof_raw_norm: String,
    disc_norm: String,
    disc_raw_norm: String,
    dept_norm: String,
    feedback_norm: String,
    prof_summary_idx: Option<usize>,
    disc_summary_idx: Option<usize>,
}

struct IndexedEvaluationsBundle {
    entries: Vec<EvalSearchEntry>,
    professor_summaries: Vec<ProfessorSummaryDto>,
    discipline_summaries: Vec<DisciplineSummaryDto>,
}

static MEMORY_CACHE: OnceLock<RwLock<Option<String>>> = OnceLock::new();
static INDEXED_CACHE: OnceLock<RwLock<Option<Arc<IndexedEvaluationsBundle>>>> = OnceLock::new();
static FETCH_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static HTTP_CLIENT: OnceLock<reqwest::Client> = OnceLock::new();

fn memory_cache() -> &'static RwLock<Option<String>> {
    MEMORY_CACHE.get_or_init(|| RwLock::new(None))
}

fn indexed_cache() -> &'static RwLock<Option<Arc<IndexedEvaluationsBundle>>> {
    INDEXED_CACHE.get_or_init(|| RwLock::new(None))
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

/// Libera os caches em RAM do bundle pré-enriquecido (chamado no onTrimMemory do Android).
pub fn clear_memory_cache() {
    if let Ok(mut lock) = memory_cache().try_write() {
        *lock = None;
    }
    if let Ok(mut lock) = indexed_cache().try_write() {
        *lock = None;
    }
}

fn normalize_text(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut prev_space = true;
    for ch in value.chars() {
        let mapped = match ch {
            'á' | 'à' | 'â' | 'ã' | 'ä' | 'Á' | 'À' | 'Â' | 'Ã' | 'Ä' => 'A',
            'é' | 'è' | 'ê' | 'ë' | 'É' | 'È' | 'Ê' | 'Ë' => 'E',
            'í' | 'ì' | 'î' | 'ï' | 'Í' | 'Ì' | 'Î' | 'Ï' => 'I',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' | 'Ó' | 'Ò' | 'Ô' | 'Õ' | 'Ö' => 'O',
            'ú' | 'ù' | 'û' | 'ü' | 'Ú' | 'Ù' | 'Û' | 'Ü' => 'U',
            'ç' | 'Ç' => 'C',
            'ñ' | 'Ñ' => 'N',
            'ý' | 'ÿ' | 'Ý' => 'Y',
            c if c.is_ascii_alphanumeric() => c.to_ascii_uppercase(),
            _ => ' ',
        };
        if mapped == ' ' {
            if !prev_space {
                out.push(' ');
                prev_space = true;
            }
        } else {
            out.push(mapped);
            prev_space = false;
        }
    }
    if out.ends_with(' ') {
        out.pop();
    }
    out
}

fn professor_key_of(raw: &str) -> String {
    let norm = normalize_text(raw);
    for prefix in ["PROFESSORA ", "PROFESSOR ", "PROF "] {
        if let Some(rest) = norm.strip_prefix(prefix) {
            return rest.trim().to_string();
        }
    }
    norm
}

fn is_stopword(token: &str) -> bool {
    matches!(
        token,
        "DE" | "DA"
            | "DO"
            | "DAS"
            | "DOS"
            | "E"
            | "A"
            | "O"
            | "AS"
            | "OS"
            | "EM"
            | "NO"
            | "NA"
            | "NOS"
            | "NAS"
            | "AO"
            | "AOS"
            | "PARA"
            | "POR"
            | "COM"
    )
}

fn map_roman(token: &str) -> &str {
    match token {
        "I" => "1",
        "II" => "2",
        "III" => "3",
        "IV" => "4",
        "V" => "5",
        "VI" => "6",
        "VII" => "7",
        "VIII" => "8",
        "IX" => "9",
        "X" => "10",
        other => other,
    }
}

fn normalize_discipline_tokens(value: &str) -> Vec<String> {
    normalize_text(value)
        .split(' ')
        .filter(|t| !t.is_empty() && !is_stopword(t))
        .map(map_roman)
        .map(|t| {
            if t.len() > 4 && t.ends_with('S') {
                t[..t.len() - 1].to_string()
            } else {
                t.to_string()
            }
        })
        .collect()
}

fn discipline_key_of(ev: &ProfessorEvaluationDto) -> String {
    if let Some(code) = ev.discipline_code.as_deref() {
        if !code.is_empty() {
            return code.to_string();
        }
    }
    let tokens = normalize_discipline_tokens(&ev.discipline);
    if !tokens.is_empty() {
        return tokens.join(" ");
    }
    normalize_text(&ev.discipline)
}

fn has_consistent_difficulty_consensus(evals: &[ProfessorEvaluationDto]) -> bool {
    if evals.len() < CONSENSUS_MIN_EVALUATIONS {
        return false;
    }
    let mut counts: HashMap<&str, usize> = HashMap::new();
    let mut reported_total = 0usize;
    for e in evals {
        if let Some(level) = e.difficulty_level.as_deref().filter(|v| !v.is_empty()) {
            *counts.entry(level).or_insert(0) += 1;
            reported_total += 1;
        }
    }
    if reported_total < 2 {
        return false;
    }
    let mode_count = counts.values().copied().max().unwrap_or(0);
    (mode_count as f64) / (reported_total as f64) >= CONSENSUS_MAJORITY_RATIO
}

fn sort_professor_summaries(summaries: &mut [ProfessorSummaryDto], sort_by: &str) {
    summaries.sort_by(|a, b| match sort_by {
        "recommendation_desc" => b
            .recommendation_rate
            .cmp(&a.recommendation_rate)
            .then_with(|| b.evaluations_count.cmp(&a.evaluations_count)),
        "rating_desc" => {
            let a_score = a.average_didatica.unwrap_or(-1.0);
            let b_score = b.average_didatica.unwrap_or(-1.0);
            b_score
                .total_cmp(&a_score)
                .then_with(|| b.evaluations_count.cmp(&a.evaluations_count))
        }
        "rating_asc" => {
            let a_score = a.average_didatica.unwrap_or(99.0);
            let b_score = b.average_didatica.unwrap_or(99.0);
            a_score
                .total_cmp(&b_score)
                .then_with(|| b.evaluations_count.cmp(&a.evaluations_count))
        }
        _ => b.evaluations_count.cmp(&a.evaluations_count).then_with(|| {
            let a_score = a.average_didatica.unwrap_or(0.0);
            let b_score = b.average_didatica.unwrap_or(0.0);
            b_score.total_cmp(&a_score)
        }),
    });
}

fn sort_discipline_summaries(summaries: &mut [DisciplineSummaryDto], sort_by: &str) {
    summaries.sort_by(|a, b| match sort_by {
        "recommendation_desc" => b
            .recommendation_rate
            .cmp(&a.recommendation_rate)
            .then_with(|| b.evaluations_count.cmp(&a.evaluations_count)),
        "rating_desc" => {
            let a_score = a.average_didatica.unwrap_or(-1.0);
            let b_score = b.average_didatica.unwrap_or(-1.0);
            b_score
                .total_cmp(&a_score)
                .then_with(|| b.evaluations_count.cmp(&a.evaluations_count))
        }
        "rating_asc" => {
            let a_score = a.average_didatica.unwrap_or(99.0);
            let b_score = b.average_didatica.unwrap_or(99.0);
            a_score
                .total_cmp(&b_score)
                .then_with(|| b.evaluations_count.cmp(&a.evaluations_count))
        }
        _ => b.evaluations_count.cmp(&a.evaluations_count).then_with(|| {
            let a_score = a.average_didatica.unwrap_or(0.0);
            let b_score = b.average_didatica.unwrap_or(0.0);
            b_score.total_cmp(&a_score)
        }),
    });
}

fn build_indexed_bundle(raw_json: &str) -> Result<IndexedEvaluationsBundle, String> {
    let parsed: PreEnrichedBundleJson = serde_json::from_str(raw_json)
        .map_err(|e| format!("Falha ao interpretar bundle de avaliações: {}", e))?;

    if parsed.evaluations.is_empty() {
        return Err("Bundle de avaliações está vazio.".to_string());
    }

    struct ProfAcc {
        key: String,
        display_name: String,
        siape: Option<String>,
        photo_url: Option<String>,
        is_sigaa_verified: Option<bool>,
        evaluations: Vec<ProfessorEvaluationDto>,
    }

    struct DiscAcc {
        key: String,
        display_name: String,
        discipline_code: Option<String>,
        is_sigaa_verified: bool,
        evaluations: Vec<ProfessorEvaluationDto>,
    }

    let mut prof_acc_list: Vec<ProfAcc> = Vec::new();
    let mut prof_idx_by_key: HashMap<String, usize> = HashMap::new();

    let mut disc_acc_list: Vec<DiscAcc> = Vec::new();
    let mut disc_idx_by_key: HashMap<String, usize> = HashMap::new();

    let mut entries: Vec<EvalSearchEntry> = Vec::with_capacity(parsed.evaluations.len());

    for ev in parsed.evaluations {
        let p_key = professor_key_of(&ev.professor);
        let p_idx = if p_key.is_empty() {
            None
        } else if let Some(&idx) = prof_idx_by_key.get(&p_key) {
            let acc = &mut prof_acc_list[idx];
            if ev.professor.trim().len() > acc.display_name.len() {
                acc.display_name = ev.professor.trim().to_string();
            }
            if acc.siape.is_none() && ev.siape.is_some() {
                acc.siape = ev.siape.clone();
            }
            if acc.photo_url.is_none() && ev.photo_url.is_some() {
                acc.photo_url = ev.photo_url.clone();
            }
            if ev.is_sigaa_verified == Some(true) {
                acc.is_sigaa_verified = Some(true);
            }
            acc.evaluations.push(ev.clone());
            Some(idx)
        } else {
            let idx = prof_acc_list.len();
            prof_idx_by_key.insert(p_key.clone(), idx);
            prof_acc_list.push(ProfAcc {
                key: p_key,
                display_name: ev.professor.trim().to_string(),
                siape: ev.siape.clone(),
                photo_url: ev.photo_url.clone(),
                is_sigaa_verified: ev.is_sigaa_verified,
                evaluations: vec![ev.clone()],
            });
            Some(idx)
        };

        let d_key = discipline_key_of(&ev);
        let d_idx = if d_key.is_empty() {
            None
        } else if let Some(&idx) = disc_idx_by_key.get(&d_key) {
            let acc = &mut disc_acc_list[idx];
            if (ev.discipline_code.is_some() && acc.discipline_code.is_none())
                || ev.discipline.trim().len() > acc.display_name.len()
            {
                acc.display_name = ev.discipline.trim().to_string();
            }
            if acc.discipline_code.is_none() && ev.discipline_code.is_some() {
                acc.discipline_code = ev.discipline_code.clone();
            }
            if ev.discipline_code.is_some() {
                acc.is_sigaa_verified = true;
            }
            acc.evaluations.push(ev.clone());
            Some(idx)
        } else {
            let idx = disc_acc_list.len();
            disc_idx_by_key.insert(d_key.clone(), idx);
            disc_acc_list.push(DiscAcc {
                key: d_key,
                display_name: ev.discipline.trim().to_string(),
                discipline_code: ev.discipline_code.clone(),
                is_sigaa_verified: ev.discipline_code.is_some(),
                evaluations: vec![ev.clone()],
            });
            Some(idx)
        };

        entries.push(EvalSearchEntry {
            campus: ev.campus,
            recommendation: ev.recommendation,
            difficulty_level: ev.difficulty_level,
            attendance_strictness: ev.attendance_strictness,
            prof_norm: normalize_text(&ev.professor),
            prof_raw_norm: ev
                .professor_raw
                .as_deref()
                .map(normalize_text)
                .unwrap_or_default(),
            disc_norm: normalize_text(&ev.discipline),
            disc_raw_norm: ev
                .discipline_raw
                .as_deref()
                .map(normalize_text)
                .unwrap_or_default(),
            dept_norm: normalize_text(&ev.department),
            feedback_norm: normalize_text(&ev.feedback),
            prof_summary_idx: p_idx,
            disc_summary_idx: d_idx,
        });
    }

    let mut professor_summaries: Vec<ProfessorSummaryDto> = Vec::with_capacity(prof_acc_list.len());
    for mut group in prof_acc_list {
        group
            .evaluations
            .sort_by(|a, b| b.created_at_iso.cmp(&a.created_at_iso));

        let mut score_sum = 0.0_f64;
        let mut score_count = 0usize;
        let mut recommend_yes = 0u32;
        let mut recommend_depende = 0u32;
        let mut recommend_no = 0u32;

        let mut campuses: Vec<String> = Vec::new();
        let mut seen_campuses: HashSet<String> = HashSet::new();
        let mut departments: Vec<String> = Vec::new();
        let mut seen_depts: HashSet<String> = HashSet::new();
        let mut disciplines_order: Vec<String> = Vec::new();
        let mut disciplines_map: HashMap<String, String> = HashMap::new();

        for e in &group.evaluations {
            if let Some(s) = e.didatica_score.filter(|v| !v.is_nan()) {
                score_sum += s;
                score_count += 1;
            }
            match e.recommendation.as_str() {
                "sim" => recommend_yes += 1,
                "depende" => recommend_depende += 1,
                "nao" => recommend_no += 1,
                _ => {}
            }
            if !e.campus.is_empty() && seen_campuses.insert(e.campus.clone()) {
                campuses.push(e.campus.clone());
            }
            let dept_norm = normalize_text(&e.department);
            if !dept_norm.is_empty() && seen_depts.insert(dept_norm) {
                departments.push(e.department.trim().to_string());
            }
            let d_key = discipline_key_of(e);
            if !d_key.is_empty() {
                let candidate = e.discipline.trim().to_string();
                match disciplines_map.get_mut(&d_key) {
                    Some(prev) => {
                        if candidate.len() > prev.len() {
                            *prev = candidate;
                        }
                    }
                    None => {
                        disciplines_order.push(d_key.clone());
                        disciplines_map.insert(d_key, candidate);
                    }
                }
            }
        }

        let total = group.evaluations.len() as u32;
        let average_didatica = if score_count > 0 {
            Some(((score_sum / (score_count as f64)) * 10.0).round() / 10.0)
        } else {
            None
        };
        let recommendation_rate = if total > 0 {
            (((recommend_yes as f64) / (total as f64)) * 100.0).round() as u32
        } else {
            0
        };
        let disciplines = disciplines_order
            .into_iter()
            .filter_map(|k| disciplines_map.remove(&k))
            .collect();
        let sigaa_profile = group
            .siape
            .as_deref()
            .and_then(|s| parsed.profiles_by_siape.get(s))
            .cloned();
        let has_consistent = has_consistent_difficulty_consensus(&group.evaluations);

        professor_summaries.push(ProfessorSummaryDto {
            professor_key: group.key,
            professor_name: group.display_name,
            siape: group.siape,
            photo_url: group.photo_url,
            is_sigaa_verified: group.is_sigaa_verified,
            sigaa_profile,
            evaluations_count: total,
            average_didatica,
            recommend_yes_count: recommend_yes,
            recommend_depende_count: recommend_depende,
            recommend_no_count: recommend_no,
            recommendation_rate,
            has_consistent_levels: Some(has_consistent),
            campuses,
            departments,
            disciplines,
            evaluations: group.evaluations,
        });
    }

    let mut discipline_summaries: Vec<DisciplineSummaryDto> =
        Vec::with_capacity(disc_acc_list.len());
    for mut group in disc_acc_list {
        group
            .evaluations
            .sort_by(|a, b| b.created_at_iso.cmp(&a.created_at_iso));

        let mut score_sum = 0.0_f64;
        let mut score_count = 0usize;
        let mut recommend_yes = 0u32;
        let mut recommend_depende = 0u32;
        let mut recommend_no = 0u32;

        let mut campuses: Vec<String> = Vec::new();
        let mut seen_campuses: HashSet<String> = HashSet::new();
        let mut departments: Vec<String> = Vec::new();
        let mut seen_depts: HashSet<String> = HashSet::new();
        let mut profs_order: Vec<String> = Vec::new();
        let mut profs_map: HashMap<String, String> = HashMap::new();

        for e in &group.evaluations {
            if let Some(s) = e.didatica_score.filter(|v| !v.is_nan()) {
                score_sum += s;
                score_count += 1;
            }
            match e.recommendation.as_str() {
                "sim" => recommend_yes += 1,
                "depende" => recommend_depende += 1,
                "nao" => recommend_no += 1,
                _ => {}
            }
            if !e.campus.is_empty() && seen_campuses.insert(e.campus.clone()) {
                campuses.push(e.campus.clone());
            }
            let dept_norm = normalize_text(&e.department);
            if !dept_norm.is_empty() && seen_depts.insert(dept_norm) {
                departments.push(e.department.trim().to_string());
            }
            let p_key = professor_key_of(&e.professor);
            if !p_key.is_empty() {
                let candidate = e.professor.trim().to_string();
                match profs_map.get_mut(&p_key) {
                    Some(prev) => {
                        if candidate.len() > prev.len() {
                            *prev = candidate;
                        }
                    }
                    None => {
                        profs_order.push(p_key.clone());
                        profs_map.insert(p_key, candidate);
                    }
                }
            }
        }

        let total = group.evaluations.len() as u32;
        let average_didatica = if score_count > 0 {
            Some(((score_sum / (score_count as f64)) * 10.0).round() / 10.0)
        } else {
            None
        };
        let recommendation_rate = if total > 0 {
            (((recommend_yes as f64) / (total as f64)) * 100.0).round() as u32
        } else {
            0
        };
        let professors: Vec<String> = profs_order
            .into_iter()
            .filter_map(|k| profs_map.remove(&k))
            .collect();
        let professors_count = professors.len() as u32;
        let has_consistent = has_consistent_difficulty_consensus(&group.evaluations);

        discipline_summaries.push(DisciplineSummaryDto {
            discipline_key: group.key,
            discipline_name: group.display_name,
            discipline_code: group.discipline_code,
            is_sigaa_verified: Some(group.is_sigaa_verified),
            evaluations_count: total,
            professors_count,
            average_didatica,
            recommend_yes_count: recommend_yes,
            recommend_depende_count: recommend_depende,
            recommend_no_count: recommend_no,
            recommendation_rate,
            has_consistent_levels: Some(has_consistent),
            campuses,
            departments,
            professors,
            evaluations: group.evaluations,
        });
    }

    Ok(IndexedEvaluationsBundle {
        entries,
        professor_summaries,
        discipline_summaries,
    })
}

fn query_indexed_bundle(
    bundle: &IndexedEvaluationsBundle,
    filters: Option<&ProfessorEvaluationFiltersDto>,
    include_unfiltered: bool,
) -> ProfessorEvaluationsQueryResultDto {
    let sort_by = filters
        .and_then(|f| f.sort_by.as_deref())
        .unwrap_or("reviews_desc");

    let query_norm = filters
        .and_then(|f| f.query.as_deref())
        .map(normalize_text)
        .filter(|q| !q.is_empty());
    let campus = filters
        .and_then(|f| f.campus.as_deref())
        .filter(|v| !v.is_empty() && *v != "all");
    let recommendation = filters
        .and_then(|f| f.recommendation.as_deref())
        .filter(|v| !v.is_empty() && *v != "all");
    let difficulty = filters
        .and_then(|f| f.difficulty.as_deref())
        .filter(|v| !v.is_empty() && *v != "all");
    let attendance = filters
        .and_then(|f| f.attendance.as_deref())
        .filter(|v| !v.is_empty() && *v != "all");

    let has_active_filter = query_norm.is_some()
        || campus.is_some()
        || recommendation.is_some()
        || difficulty.is_some()
        || attendance.is_some();

    let mut summaries = if !has_active_filter {
        bundle.professor_summaries.clone()
    } else {
        let mut matched_prof = vec![false; bundle.professor_summaries.len()];
        for entry in &bundle.entries {
            if let Some(c) = campus {
                if entry.campus != c {
                    continue;
                }
            }
            if let Some(r) = recommendation {
                if entry.recommendation != r {
                    continue;
                }
            }
            if let Some(d) = difficulty {
                if entry.difficulty_level.as_deref() != Some(d) {
                    continue;
                }
            }
            if let Some(a) = attendance {
                if entry.attendance_strictness != a {
                    continue;
                }
            }
            if let Some(ref q) = query_norm {
                if !entry.prof_norm.contains(q.as_str())
                    && !entry.prof_raw_norm.contains(q.as_str())
                    && !entry.disc_norm.contains(q.as_str())
                    && !entry.disc_raw_norm.contains(q.as_str())
                    && !entry.dept_norm.contains(q.as_str())
                    && !entry.feedback_norm.contains(q.as_str())
                {
                    continue;
                }
            }
            if let Some(idx) = entry.prof_summary_idx {
                matched_prof[idx] = true;
            }
        }
        matched_prof
            .into_iter()
            .enumerate()
            .filter(|&(_, hit)| hit)
            .map(|(idx, _)| bundle.professor_summaries[idx].clone())
            .collect()
    };

    let mut discipline_summaries = if !has_active_filter {
        bundle.discipline_summaries.clone()
    } else {
        let mut matched_disc = vec![false; bundle.discipline_summaries.len()];
        for entry in &bundle.entries {
            if let Some(c) = campus {
                if entry.campus != c {
                    continue;
                }
            }
            if let Some(r) = recommendation {
                if entry.recommendation != r {
                    continue;
                }
            }
            if let Some(d) = difficulty {
                if entry.difficulty_level.as_deref() != Some(d) {
                    continue;
                }
            }
            if let Some(a) = attendance {
                if entry.attendance_strictness != a {
                    continue;
                }
            }
            if let Some(ref q) = query_norm {
                if !entry.prof_norm.contains(q.as_str())
                    && !entry.prof_raw_norm.contains(q.as_str())
                    && !entry.disc_norm.contains(q.as_str())
                    && !entry.disc_raw_norm.contains(q.as_str())
                    && !entry.dept_norm.contains(q.as_str())
                    && !entry.feedback_norm.contains(q.as_str())
                {
                    continue;
                }
            }
            if let Some(idx) = entry.disc_summary_idx {
                matched_disc[idx] = true;
            }
        }
        matched_disc
            .into_iter()
            .enumerate()
            .filter(|&(_, hit)| hit)
            .map(|(idx, _)| bundle.discipline_summaries[idx].clone())
            .collect()
    };

    sort_professor_summaries(&mut summaries, sort_by);
    sort_discipline_summaries(&mut discipline_summaries, sort_by);

    let (unfiltered_summaries, unfiltered_discipline_summaries) = if include_unfiltered {
        if !has_active_filter && sort_by == "reviews_desc" {
            (Some(summaries.clone()), Some(discipline_summaries.clone()))
        } else {
            let mut uf_prof = bundle.professor_summaries.clone();
            let mut uf_disc = bundle.discipline_summaries.clone();
            sort_professor_summaries(&mut uf_prof, "reviews_desc");
            sort_discipline_summaries(&mut uf_disc, "reviews_desc");
            (Some(uf_prof), Some(uf_disc))
        }
    } else {
        (None, None)
    };

    ProfessorEvaluationsQueryResultDto {
        summaries,
        discipline_summaries,
        unfiltered_summaries,
        unfiltered_discipline_summaries,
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
        let lock = memory_cache().read().await;
        if let Some(cached) = &*lock {
            return Ok(cached.clone());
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

async fn load_indexed_bundle(
    app: &AppHandle,
    force_refresh: bool,
) -> Result<Arc<IndexedEvaluationsBundle>, String> {
    if !force_refresh {
        let lock = indexed_cache().read().await;
        if let Some(cached) = &*lock {
            return Ok(Arc::clone(cached));
        }
    }

    let raw_json = fetch_pre_enriched_bundle(app, force_refresh).await?;
    let indexed = tokio::task::spawn_blocking(move || build_indexed_bundle(&raw_json))
        .await
        .map_err(|e| format!("Falha interna ao indexar avaliações: {}", e))??;

    let arc = Arc::new(indexed);
    let mut lock = indexed_cache().write().await;
    *lock = Some(Arc::clone(&arc));
    // Libera a string JSON bruta (~2.2 MB) da RAM agora que o índice estruturado está em memória
    if let Ok(mut raw_lock) = memory_cache().try_write() {
        *raw_lock = None;
    }
    Ok(arc)
}

/// Filtra, agrupa e ordena avaliações de docentes diretamente em Rust sobre o índice em memória.
pub async fn query_professor_evaluations(
    app: &AppHandle,
    filters: Option<ProfessorEvaluationFiltersDto>,
    force_refresh: bool,
    include_unfiltered: bool,
) -> Result<ProfessorEvaluationsQueryResultDto, String> {
    let indexed = load_indexed_bundle(app, force_refresh).await?;
    tokio::task::spawn_blocking(move || {
        query_indexed_bundle(&indexed, filters.as_ref(), include_unfiltered)
    })
    .await
    .map_err(|e| format!("Falha interna ao filtrar avaliações: {}", e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_and_keys_consistently_with_domain() {
        assert_eq!(
            normalize_text("  Cálculo 1 - Turma A! "),
            "CALCULO 1 TURMA A"
        );
        assert_eq!(professor_key_of("Prof. Carla Rocha"), "CARLA ROCHA");
        assert_eq!(professor_key_of("Professora Maria"), "MARIA");
        assert_eq!(
            normalize_discipline_tokens("Cálculo II - Fundamentos Teóricos"),
            vec!["CALCULO", "2", "FUNDAMENTO", "TEORICO"]
        );
    }

    #[test]
    fn indexes_and_queries_real_bundle() {
        let path = PathBuf::from("../dist-data/professor-evaluations.json");
        if !path.exists() {
            return;
        }
        let raw = std::fs::read_to_string(&path).expect("ler bundle de avaliações");
        let indexed = build_indexed_bundle(&raw).expect("indexar bundle real");
        assert!(!indexed.professor_summaries.is_empty());
        assert!(!indexed.discipline_summaries.is_empty());

        let unfiltered = query_indexed_bundle(&indexed, None, true);
        assert_eq!(
            unfiltered.summaries.len(),
            indexed.professor_summaries.len()
        );
        assert!(unfiltered.unfiltered_summaries.is_some());

        let filtered = query_indexed_bundle(
            &indexed,
            Some(&ProfessorEvaluationFiltersDto {
                query: Some("cic0002".to_string()),
                sort_by: Some("recommendation_desc".to_string()),
                ..Default::default()
            }),
            false,
        );
        assert!(!filtered.summaries.is_empty());
        assert!(filtered.summaries.len() < unfiltered.summaries.len());
        assert!(filtered.unfiltered_summaries.is_none());
    }
}
