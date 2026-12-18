use crate::models::{
    InstitutionalEvaluation, InstitutionalEvaluationChoice, InstitutionalEvaluationComment,
    InstitutionalEvaluationQuestion, InstitutionalEvaluationSubmitResult,
    InstitutionalEvaluationTarget, InstitutionalQuestionnaire,
};
use crate::sigaa::SigaaClient;
use regex::Regex;
use reqwest::header::CONTENT_TYPE;
use scraper::{ElementRef, Html, Selector};
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

const SIGAA_BASE_URL: &str = "https://sigaa.unb.br";
const DASHBOARD_URL: &str = "https://sigaa.unb.br/sigaa/portais/discente/discente.jsf";
const QUESTIONNAIRE_PATH: &str = "/sigaa/avaliacao/discente.jsf";

const MENU_FORM_ID: &str = "menu:form_menu_discente";
const MENU_ACTION_CURRENT: &str =
    "menu_form_menu_discente_discente_menu:A]#{ calendarioAvaliacaoInstitucionalBean.listar }";
const LIST_FORM_ID: &str = "form";
const LIST_HEADING: &str = "Lista de Avaliações Institucionais";
const LIST_CAPTION: &str = "Lista de Avaliações Institucionais";
const INTRO_TITLE: &str = "Avaliação Institucional";
const INTRO_LINK_TEXT: &str = "Preencher Avaliação";
const QUESTIONNAIRE_TITLE: &str = "Questionário da Avaliação da Docência pelo Aluno";
const SAVE_COMMAND: &str = "Salvar";
const FINALIZE_COMMAND: &str = "Finalizar";
const VIEWSTATE_FIELD: &str = "javax.faces.ViewState";
const ALREADY_ANSWERED_MSG: &str = "avaliacao institucional ja realizada";
const REGISTERED_CONFIRMATION: &str = "avaliacao institucional cadastrado(a) com sucesso!";
const ALL_INSTRUCTORS: &str = "Todos";
const MAX_COMMENT_LENGTH: usize = 600;

const EXPECTED_COLUMNS: [&str; 5] = [
    "Ano-Período",
    "Formulário",
    "Perfil Entrevistado",
    "Ensino à Distância",
    "Período de Resposta",
];

fn params_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"'([^']+)'\s*:\s*'([^']*)'").unwrap())
}

fn semester_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^\d{4}\.\d+$").unwrap())
}

fn response_period_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^(\d{2}/\d{2}/\d{4})\s+[aà]\s+(\d{2}/\d{2}/\d{4})$").unwrap())
}

fn classroom_id_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^PainelTurma\.show\((\d+)\)$").unwrap())
}

fn instructor_prefix_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^\d+\s*-\s*").unwrap())
}

fn finalized_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(
            r"\b(?:finalizad|concluid|respondid|preenchid|enviad|realizad|registrad)[ao]s?\b",
        )
        .unwrap()
    })
}

fn clean_text(el: ElementRef<'_>) -> String {
    let raw: String = el.text().collect();
    raw.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn strip_diacritics_ascii_lower(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        let lower = ch.to_lowercase().next().unwrap_or(ch);
        let mapped = match lower {
            'á' | 'à' | 'â' | 'ã' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            'ñ' => 'n',
            other => other,
        };
        out.push(mapped);
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn normalize_newlines(value: &str) -> String {
    value.replace("\r\n", "\n").replace('\r', "\n")
}

/// Codifica texto no formato ISO-8859-1 usado pelo SIGAA, convertendo caracteres
/// fora do range Latin-1 em referências numéricas `&#NNNN;`.
pub fn encode_sigaa_iso_8859_1_bytes(value: &str) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(value.len());
    for ch in value.chars() {
        let code = ch as u32;
        if code <= 0xFF {
            bytes.push(code as u8);
        } else {
            bytes.extend_from_slice(format!("&#{};", code).as_bytes());
        }
    }
    bytes
}

fn percent_encode_iso_8859_1(value: &str) -> String {
    let bytes = encode_sigaa_iso_8859_1_bytes(value);
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'*' => {
                out.push(b as char);
            }
            b' ' => out.push('+'),
            other => {
                out.push_str(&format!("%{:02X}", other));
            }
        }
    }
    out
}

fn encode_form_body(params: &[(String, String)]) -> String {
    params
        .iter()
        .map(|(k, v)| {
            format!(
                "{}={}",
                percent_encode_iso_8859_1(k),
                percent_encode_iso_8859_1(v)
            )
        })
        .collect::<Vec<_>>()
        .join("&")
}

fn resolve_sigaa_url(action: &str) -> String {
    let trimmed = action.trim();
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else if trimmed.starts_with('/') {
        format!("{}{}", SIGAA_BASE_URL, trimmed)
    } else if trimmed.is_empty() {
        DASHBOARD_URL.to_string()
    } else {
        format!("{}/{}", SIGAA_BASE_URL, trimmed)
    }
}

fn parse_br_date_to_iso(br_date: &str) -> Result<String, String> {
    let parts: Vec<&str> = br_date.split('/').collect();
    if parts.len() != 3 {
        return Err(format!(
            "Data inválida na avaliação institucional: {}",
            br_date
        ));
    }
    let day: u32 = parts[0]
        .parse()
        .map_err(|_| format!("Dia inválido: {}", br_date))?;
    let month: u32 = parts[1]
        .parse()
        .map_err(|_| format!("Mês inválido: {}", br_date))?;
    let year: u32 = parts[2]
        .parse()
        .map_err(|_| format!("Ano inválido: {}", br_date))?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return Err(format!("Data fora do intervalo: {}", br_date));
    }
    Ok(format!("{:04}-{:02}-{:02}", year, month, day))
}

fn link_params(onclick: &str) -> Vec<(String, String)> {
    params_re()
        .captures_iter(onclick)
        .map(|cap| (cap[1].to_string(), cap[2].to_string()))
        .collect()
}

fn find_form_by_id<'a>(doc: &'a Html, form_id: &str) -> Result<ElementRef<'a>, String> {
    let sel = Selector::parse("form").unwrap();
    doc.select(&sel)
        .find(|f| f.value().attr("id") == Some(form_id))
        .ok_or_else(|| format!("Form `{}` não encontrado na página do SIGAA.", form_id))
}

fn read_viewstate(form: ElementRef<'_>) -> Result<String, String> {
    let sel = Selector::parse("input").unwrap();
    for input in form.select(&sel) {
        if input.value().attr("name") == Some(VIEWSTATE_FIELD) {
            if let Some(val) = input.value().attr("value") {
                if !val.is_empty() {
                    return Ok(val.to_string());
                }
            }
        }
    }
    Err(format!(
        "`{}` ausente — sessão expirada ou layout do SIGAA mudou.",
        VIEWSTATE_FIELD
    ))
}

fn option_value(option: ElementRef<'_>) -> String {
    option
        .value()
        .attr("value")
        .map(|s| s.to_string())
        .unwrap_or_else(|| option.text().collect::<String>())
}

fn option_sel() -> &'static Selector {
    static SEL: OnceLock<Selector> = OnceLock::new();
    SEL.get_or_init(|| Selector::parse("option").unwrap())
}

fn input_sel() -> &'static Selector {
    static SEL: OnceLock<Selector> = OnceLock::new();
    SEL.get_or_init(|| Selector::parse("input").unwrap())
}

fn select_name_sel() -> &'static Selector {
    static SEL: OnceLock<Selector> = OnceLock::new();
    SEL.get_or_init(|| Selector::parse("select[name]").unwrap())
}

fn textarea_name_sel() -> &'static Selector {
    static SEL: OnceLock<Selector> = OnceLock::new();
    SEL.get_or_init(|| Selector::parse("textarea[name]").unwrap())
}

fn selected_value(select: ElementRef<'_>) -> String {
    let sel = option_sel();
    let mut first: Option<ElementRef<'_>> = None;
    for opt in select.select(sel) {
        if first.is_none() {
            first = Some(opt);
        }
        if opt.value().attr("selected").is_some() {
            return option_value(opt);
        }
    }
    first.map(option_value).unwrap_or_default()
}

fn form_defaults(form: ElementRef<'_>) -> Vec<(String, String)> {
    let mut map: HashMap<String, String> = HashMap::new();
    let mut order: Vec<String> = Vec::new();

    let mut insert = |k: String, v: String| {
        if !map.contains_key(&k) {
            order.push(k.clone());
        }
        map.insert(k, v);
    };

    for field in form.select(input_sel()) {
        let Some(name) = field.value().attr("name") else {
            continue;
        };
        if name.is_empty() || field.value().attr("disabled").is_some() {
            continue;
        }
        let kind = field
            .value()
            .attr("type")
            .unwrap_or("text")
            .to_ascii_lowercase();
        if matches!(
            kind.as_str(),
            "submit" | "image" | "button" | "reset" | "file"
        ) {
            continue;
        }
        if matches!(kind.as_str(), "checkbox" | "radio") && field.value().attr("checked").is_none()
        {
            continue;
        }
        let val = field.value().attr("value").unwrap_or("").to_string();
        insert(name.to_string(), val);
    }

    for field in form.select(select_name_sel()) {
        if field.value().attr("disabled").is_some() {
            continue;
        }
        if let Some(name) = field.value().attr("name") {
            insert(name.to_string(), selected_value(field));
        }
    }

    for field in form.select(textarea_name_sel()) {
        if field.value().attr("disabled").is_some() {
            continue;
        }
        if let Some(name) = field.value().attr("name") {
            let text: String = field.text().collect();
            insert(name.to_string(), text);
        }
    }

    order
        .into_iter()
        .filter_map(|k| map.remove(&k).map(|v| (k, v)))
        .collect()
}

fn merge_params(
    base: Vec<(String, String)>,
    overrides: Vec<(String, String)>,
) -> Vec<(String, String)> {
    let mut map: HashMap<String, String> = HashMap::new();
    let mut order: Vec<String> = Vec::new();
    for (k, v) in base.into_iter().chain(overrides) {
        if !map.contains_key(&k) {
            order.push(k.clone());
        }
        map.insert(k, v);
    }
    order
        .into_iter()
        .filter_map(|k| map.remove(&k).map(|v| (k, v)))
        .collect()
}

fn build_postback(
    form: ElementRef<'_>,
    params: Vec<(String, String)>,
) -> Result<(String, Vec<(String, String)>), String> {
    let form_name = form
        .value()
        .attr("name")
        .or_else(|| form.value().attr("id"))
        .ok_or_else(|| "Form do postback sem `name` nem `id`.".to_string())?;
    let viewstate = read_viewstate(form)?;
    let action = resolve_sigaa_url(form.value().attr("action").unwrap_or(""));

    let mut payload = vec![(form_name.to_string(), form_name.to_string())];
    payload.extend(params);
    payload.push((VIEWSTATE_FIELD.to_string(), viewstate));
    Ok((action, payload))
}

fn build_menu_action(
    form: ElementRef<'_>,
    menu_action: &str,
) -> Result<(String, Vec<(String, String)>), String> {
    let _ = read_viewstate(form)?;
    let action = resolve_sigaa_url(form.value().attr("action").unwrap_or(""));
    let defaults = form_defaults(form);
    let payload = merge_params(
        defaults,
        vec![("jscook_action".to_string(), menu_action.to_string())],
    );
    Ok((action, payload))
}

#[derive(Debug, Clone)]
struct ParsedListingRow {
    evaluation: InstitutionalEvaluation,
    link_params: Vec<(String, String)>,
}

fn parse_evaluations_listing(html: &str) -> Result<Vec<ParsedListingRow>, String> {
    let doc = Html::parse_document(html);
    let h2_sel = Selector::parse("#conteudo h2").unwrap();
    let heading_ok = doc
        .select(&h2_sel)
        .next()
        .map(|h| clean_text(h).ends_with(LIST_HEADING))
        .unwrap_or(false);
    if !heading_ok {
        return Err("Tela de lista de avaliações institucionais não encontrada no SIGAA.".into());
    }

    let table_sel = Selector::parse("#conteudo table.formulario").unwrap();
    let caption_sel = Selector::parse("caption").unwrap();
    let table = doc
        .select(&table_sel)
        .find(|t| {
            t.select(&caption_sel)
                .next()
                .map(|c| clean_text(c) == LIST_CAPTION)
                .unwrap_or(false)
        })
        .ok_or_else(|| {
            "Tabela de avaliações institucionais não encontrada no SIGAA.".to_string()
        })?;

    let tr_sel = Selector::parse("tr").unwrap();
    let cell_sel = Selector::parse("td, th").unwrap();
    let a_sel = Selector::parse("a").unwrap();

    let mut rows_iter = table.select(&tr_sel);
    let Some(header_row) = rows_iter.next() else {
        return Ok(vec![]);
    };

    let header_cols: Vec<String> = header_row
        .select(&cell_sel)
        .take(EXPECTED_COLUMNS.len())
        .map(clean_text)
        .collect();
    let expected: Vec<String> = EXPECTED_COLUMNS.iter().map(|s| s.to_string()).collect();
    if header_cols != expected {
        return Err("Colunas inesperadas na lista de avaliações institucionais.".into());
    }

    let mut out = Vec::new();
    for row in rows_iter {
        let cells: Vec<String> = row.select(&cell_sel).map(clean_text).collect();
        if cells.len() < EXPECTED_COLUMNS.len() {
            continue;
        }
        let link = row.select(&a_sel).find(|a| {
            a.value()
                .attr("id")
                .map(|id| id.contains("form:responder"))
                .unwrap_or(false)
        });
        let Some(link) = link else {
            continue;
        };
        let onclick = link.value().attr("onclick").unwrap_or("");
        let params = link_params(onclick);
        let sigaa_id_str = params
            .iter()
            .find(|(k, _)| k == "id")
            .map(|(_, v)| v.as_str())
            .unwrap_or("");
        let sigaa_id: u32 = sigaa_id_str
            .parse()
            .map_err(|_| "Link sem ID válido na lista de avaliações institucionais.".to_string())?;

        let semester = cells[0].clone();
        let title = cells[1].clone();
        let profile = cells[2].clone();
        let distance_key = strip_diacritics_ascii_lower(&cells[3]);
        let period_raw = cells[4].clone();

        if !semester_re().is_match(&semester) || title.is_empty() || profile.is_empty() {
            return Err("Campos inesperados na lista de avaliações institucionais.".into());
        }
        let distance_learning = match distance_key.as_str() {
            "sim" => true,
            "nao" => false,
            _ => return Err("Campo Ensino à Distância inesperado na avaliação.".into()),
        };
        let Some(dates) = response_period_re().captures(&period_raw) else {
            return Err(format!(
                "Período de resposta inesperado na avaliação: {}",
                period_raw
            ));
        };
        let starts_on = parse_br_date_to_iso(&dates[1])?;
        let ends_on = parse_br_date_to_iso(&dates[2])?;

        out.push(ParsedListingRow {
            evaluation: InstitutionalEvaluation {
                sigaa_id,
                semester,
                title,
                respondent_profile: Some(profile),
                distance_learning,
                response_starts_on: starts_on,
                response_ends_on: ends_on,
                answered: false,
            },
            link_params: params,
        });
    }

    Ok(out)
}

fn is_already_answered_page(html: &str) -> bool {
    let doc = Html::parse_document(html);
    let sel = Selector::parse("#painel-erros li").unwrap();
    doc.select(&sel)
        .any(|li| strip_diacritics_ascii_lower(&clean_text(li)).contains(ALREADY_ANSWERED_MSG))
}

fn extract_intro_start_postback(html: &str) -> Result<(String, Vec<(String, String)>), String> {
    let doc = Html::parse_document(html);
    let h2_sel = Selector::parse("#conteudo h2").unwrap();
    let heading_ok = doc
        .select(&h2_sel)
        .next()
        .map(|h| clean_text(h) == INTRO_TITLE)
        .unwrap_or(false);
    if !heading_ok {
        return Err("Tela inicial da avaliação institucional incompleta.".into());
    }

    let form_sel = Selector::parse("#conteudo form").unwrap();
    let a_sel = Selector::parse("a[onclick]").unwrap();
    for form in doc.select(&form_sel) {
        if let Some(link) = form
            .select(&a_sel)
            .find(|a| clean_text(*a) == INTRO_LINK_TEXT)
        {
            let params = link_params(link.value().attr("onclick").unwrap_or(""));
            if params.is_empty() {
                return Err("Ação JSF ausente no botão Preencher Avaliação.".into());
            }
            return build_postback(form, params);
        }
    }
    Err("Botão 'Preencher Avaliação' não encontrado na tela inicial.".into())
}

fn read_choices(select: ElementRef<'_>) -> Vec<InstitutionalEvaluationChoice> {
    let mut choices = Vec::new();
    for opt in select.select(option_sel()) {
        if opt.value().attr("disabled").is_some() {
            continue;
        }
        let val = option_value(opt);
        let label = clean_text(opt);
        if !val.is_empty() && !label.is_empty() {
            choices.push(InstitutionalEvaluationChoice { value: val, label });
        }
    }
    choices
}

fn read_recipients(select: ElementRef<'_>) -> Vec<InstitutionalEvaluationChoice> {
    // No SIGAA, "Nenhum" e "Todos" compartilham valor -1: fica só "Todos".
    let mut map: HashMap<String, InstitutionalEvaluationChoice> = HashMap::new();
    let mut order: Vec<String> = Vec::new();
    for choice in read_choices(select) {
        if !map.contains_key(&choice.value) {
            order.push(choice.value.clone());
            map.insert(choice.value.clone(), choice);
        } else if choice.label == ALL_INSTRUCTORS {
            map.insert(choice.value.clone(), choice);
        }
    }
    order.into_iter().filter_map(|k| map.remove(&k)).collect()
}

fn parse_target_header(
    classroom: ElementRef<'_>,
    instructor: ElementRef<'_>,
) -> Result<(u32, String, String), String> {
    let onclick = classroom.value().attr("onclick").unwrap_or("");
    let cap = classroom_id_re()
        .captures(onclick)
        .ok_or_else(|| "ID da turma ausente no cabeçalho da avaliação.".to_string())?;
    let classroom_id: u32 = cap[1]
        .parse()
        .map_err(|_| "ID da turma inválido no cabeçalho da avaliação.".to_string())?;
    let label = clean_text(classroom);
    let raw_name = instructor.value().attr("title").unwrap_or("").trim();
    let cleaned_name = instructor_prefix_re()
        .replace(raw_name, "")
        .trim()
        .to_string();
    if label.is_empty() || cleaned_name.is_empty() {
        return Err("Turma ou docente ausente no cabeçalho da avaliação.".into());
    }
    Ok((classroom_id, label, cleaned_name))
}

pub fn parse_questionnaire(
    html: &str,
    evaluation: InstitutionalEvaluation,
) -> Result<InstitutionalQuestionnaire, String> {
    let doc = Html::parse_document(html);
    let form_sel = Selector::parse("#conteudo form#form").unwrap();
    let form = doc
        .select(&form_sel)
        .next()
        .ok_or_else(|| "Formulário da avaliação institucional ausente.".to_string())?;

    let h2_sel = Selector::parse("h2").unwrap();
    let heading_ok = form
        .select(&h2_sel)
        .next()
        .map(|h| clean_text(h).ends_with(QUESTIONNAIRE_TITLE))
        .unwrap_or(false);
    if !heading_ok {
        return Err("Tela de questionário da avaliação institucional ausente.".into());
    }

    let desc_sel = Selector::parse(".descricaoOperacao").unwrap();
    let instructions = form
        .select(&desc_sel)
        .next()
        .map(clean_text)
        .filter(|s| !s.is_empty());

    let targets = parse_targets(form)?;
    let comments = parse_comments(form)?;

    Ok(InstitutionalQuestionnaire {
        evaluation,
        instructions,
        targets,
        comments,
    })
}

fn parse_targets(form: ElementRef<'_>) -> Result<Vec<InstitutionalEvaluationTarget>, String> {
    let block_sel = Selector::parse(r#"[id^="dimensoes-avaliacao-"] .aba"#).unwrap();
    let table_sel = Selector::parse("table").unwrap();
    let tr_sel = Selector::parse("tr").unwrap();
    let td_sel = Selector::parse("td").unwrap();
    let link_sel = Selector::parse(r#"a[onclick^="PainelTurma.show("]"#).unwrap();
    let acronym_sel = Selector::parse("acronym[title]").unwrap();
    let select_sel = Selector::parse("select").unwrap();

    type TargetKey = (u32, String, String);
    let mut order: Vec<TargetKey> = Vec::new();
    let mut questions_by_target: HashMap<TargetKey, Vec<InstitutionalEvaluationQuestion>> =
        HashMap::new();

    for block in form.select(&block_sel) {
        // Apenas tabelas filhas diretas do bloco .aba
        let direct_tables: Vec<ElementRef<'_>> = block
            .children()
            .filter_map(ElementRef::wrap)
            .filter(|el| el.value().name() == "table")
            .collect();
        let tables_to_scan = if direct_tables.is_empty() {
            block.select(&table_sel).collect::<Vec<_>>()
        } else {
            direct_tables
        };

        let mut columns: HashMap<usize, TargetKey> = HashMap::new();

        for table in tables_to_scan {
            for row in table.select(&tr_sel) {
                let cells: Vec<ElementRef<'_>> = row
                    .children()
                    .filter_map(ElementRef::wrap)
                    .filter(|el| el.value().name() == "td")
                    .collect();
                if cells.is_empty() {
                    // Fallback caso td esteja aninhado
                    let _ = &td_sel;
                    continue;
                }

                let is_pergunta = row
                    .value()
                    .attr("class")
                    .map(|c| c.split_whitespace().any(|cls| cls == "pergunta"))
                    .unwrap_or(false);

                if is_pergunta {
                    if columns.is_empty() {
                        return Err("Pergunta sem cabeçalho de turmas na avaliação.".into());
                    }
                    let prompt = clean_text(cells[0]);
                    if prompt.is_empty() {
                        return Err("Enunciado ausente no questionário da avaliação.".into());
                    }
                    let mut found_any = false;
                    for (idx, cell) in cells.iter().enumerate().skip(1) {
                        if let Some(select) = cell.select(&select_sel).next() {
                            found_any = true;
                            let Some(target_key) = columns.get(&idx) else {
                                return Err("Campo de resposta sem turma na avaliação.".into());
                            };
                            let field = select
                                .value()
                                .attr("name")
                                .map(|s| s.trim().to_string())
                                .filter(|s| !s.is_empty())
                                .ok_or_else(|| {
                                    "Campo sem nome no formulário da avaliação.".to_string()
                                })?;
                            let choices = read_choices(select);
                            if choices.is_empty() {
                                return Err("Opções ausentes no questionário da avaliação.".into());
                            }
                            let selected = selected_value(select);
                            let answer = if selected.is_empty() {
                                None
                            } else {
                                Some(selected)
                            };
                            if !questions_by_target.contains_key(target_key) {
                                order.push(target_key.clone());
                            }
                            questions_by_target
                                .entry(target_key.clone())
                                .or_default()
                                .push(InstitutionalEvaluationQuestion {
                                    prompt: prompt.clone(),
                                    field,
                                    choices,
                                    answer,
                                });
                        }
                    }
                    if !found_any {
                        return Err("Pergunta sem campos de resposta na avaliação.".into());
                    }
                } else if row.select(&link_sel).next().is_some() {
                    columns.clear();
                    let links: Vec<Option<ElementRef<'_>>> =
                        cells.iter().map(|c| c.select(&link_sel).next()).collect();
                    if let Some(classroom) = links.first().copied().flatten() {
                        for (idx, cell) in cells.iter().enumerate().skip(1) {
                            if let Some(instructor) = cell.select(&acronym_sel).next() {
                                columns.insert(idx, parse_target_header(classroom, instructor)?);
                            }
                        }
                    } else {
                        for (idx, link_opt) in links.iter().enumerate() {
                            if let Some(link) = link_opt {
                                columns.insert(idx, parse_target_header(*link, *link)?);
                            }
                        }
                    }
                }
            }
        }
    }

    if order.is_empty() {
        return Err("Perguntas por turma ausentes no questionário da avaliação.".into());
    }

    Ok(order
        .into_iter()
        .filter_map(|key| {
            let questions = questions_by_target.remove(&key)?;
            Some(InstitutionalEvaluationTarget {
                classroom_sigaa_id: key.0,
                classroom_label: key.1,
                instructor: key.2,
                questions,
            })
        })
        .collect())
}

fn parse_comments(form: ElementRef<'_>) -> Result<Vec<InstitutionalEvaluationComment>, String> {
    let textarea_sel = Selector::parse("#comentario textarea").unwrap();
    let select_sel = Selector::parse("select").unwrap();
    let mut comments = Vec::new();

    for textarea in form.select(&textarea_sel) {
        let field = textarea
            .value()
            .attr("name")
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "Campo de comentário sem nome no formulário.".to_string())?;

        // Procura ancestral <td>
        let td_parent = textarea
            .ancestors()
            .filter_map(ElementRef::wrap)
            .find(|el| el.value().name() == "td");

        let (label, select_el) = if let Some(td) = td_parent {
            let direct_text: String = td
                .children()
                .filter_map(|n| n.value().as_text().map(|t| t.text.as_ref()))
                .collect::<Vec<_>>()
                .join(" ");
            let label = direct_text.split_whitespace().collect::<Vec<_>>().join(" ");
            let sel = td.select(&select_sel).next();
            (label, sel)
        } else {
            // Procura irmão anterior <h5>
            let mut prev = textarea.prev_sibling();
            let mut h5_label = String::new();
            while let Some(node) = prev {
                if let Some(el) = ElementRef::wrap(node) {
                    if el.value().name() == "h5" {
                        h5_label = clean_text(el);
                        break;
                    }
                }
                prev = node.prev_sibling();
            }
            (h5_label, None)
        };

        if label.is_empty() {
            return Err("Rótulo ausente nos comentários da avaliação.".into());
        }

        let raw_text: String = textarea.text().collect();
        let text = if raw_text.is_empty() {
            None
        } else {
            Some(raw_text)
        };

        let (instructor_field, instructor_answer, instructor_choices) =
            if let Some(select) = select_el {
                let ifield = select
                    .value()
                    .attr("name")
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "Seletor de docente sem nome no comentário.".to_string())?;
                let sel_val = selected_value(select);
                let ianswer = if sel_val.is_empty() {
                    None
                } else {
                    Some(sel_val)
                };
                let ichoices = read_recipients(select);
                (Some(ifield), ianswer, ichoices)
            } else {
                (None, None, vec![])
            };

        comments.push(InstitutionalEvaluationComment {
            label,
            field,
            text,
            instructor_field,
            instructor_answer,
            instructor_choices,
        });
    }

    Ok(comments)
}

fn normalize_answers(
    questionnaire: &InstitutionalQuestionnaire,
    answers: &HashMap<String, Option<String>>,
) -> Result<HashMap<String, String>, String> {
    let mut allowed_options: HashMap<String, HashSet<String>> = HashMap::new();
    for target in &questionnaire.targets {
        for q in &target.questions {
            let mut set: HashSet<String> = q.choices.iter().map(|c| c.value.clone()).collect();
            set.insert(String::new());
            allowed_options.insert(q.field.clone(), set);
        }
    }
    let mut comment_fields: HashSet<String> = HashSet::new();
    for c in &questionnaire.comments {
        comment_fields.insert(c.field.clone());
        if let Some(ifield) = &c.instructor_field {
            let set: HashSet<String> = c
                .instructor_choices
                .iter()
                .map(|ch| ch.value.clone())
                .collect();
            allowed_options.insert(ifield.clone(), set);
        }
    }

    let mut normalized = HashMap::new();
    for (field, maybe_val) in answers {
        let value = normalize_newlines(maybe_val.as_deref().unwrap_or(""));
        if comment_fields.contains(field) {
            let encoded = encode_sigaa_iso_8859_1_bytes(&value);
            if encoded.len() > MAX_COMMENT_LENGTH {
                return Err(
                    "O comentário deve ter até 600 caracteres (emojis e símbolos especiais ocupam mais espaço no SIGAA)."
                        .into(),
                );
            }
        } else if let Some(valid) = allowed_options.get(field) {
            if !valid.contains(&value) {
                return Err(format!(
                    "Opção inválida para o campo `{}` da avaliação.",
                    field
                ));
            }
        } else {
            return Err(format!(
                "Campo `{}` ausente do questionário da avaliação.",
                field
            ));
        }
        normalized.insert(field.clone(), value);
    }

    Ok(normalized)
}

fn reflects_answers(
    questionnaire: &InstitutionalQuestionnaire,
    values: &HashMap<String, String>,
) -> bool {
    let mut saved: HashMap<String, String> = HashMap::new();
    for target in &questionnaire.targets {
        for q in &target.questions {
            saved.insert(q.field.clone(), q.answer.clone().unwrap_or_default());
        }
    }
    for c in &questionnaire.comments {
        saved.insert(
            c.field.clone(),
            normalize_newlines(c.text.as_deref().unwrap_or("")),
        );
        if let Some(ifield) = &c.instructor_field {
            saved.insert(
                ifield.clone(),
                c.instructor_answer.clone().unwrap_or_default(),
            );
        }
    }
    values
        .iter()
        .all(|(field, expected)| saved.get(field).map(|s| s.as_str()) == Some(expected.as_str()))
}

fn build_evaluation_submit(
    html: &str,
    command: &str,
    values: &HashMap<String, String>,
) -> Result<(String, Vec<(String, String)>), String> {
    let doc = Html::parse_document(html);
    let form_sel = Selector::parse("#conteudo form#form").unwrap();
    let form = doc
        .select(&form_sel)
        .next()
        .ok_or_else(|| "Formulário da avaliação institucional ausente.".to_string())?;

    let btn_sel = Selector::parse("table.botoes a[onclick]").unwrap();
    let link = form
        .select(&btn_sel)
        .find(|a| clean_text(*a) == command)
        .ok_or_else(|| format!("Ação `{}` ausente no questionário da avaliação.", command))?;

    let params = link_params(link.value().attr("onclick").unwrap_or(""));
    if params.is_empty() {
        return Err(format!("Link `{}` sem ação JSF.", command));
    }

    let (action, postback) = build_postback(form, params)?;
    let endpoint = action.split(';').next().unwrap_or(&action);
    let expected_endpoint = format!("{}{}", SIGAA_BASE_URL, QUESTIONNAIRE_PATH);
    if endpoint != expected_endpoint {
        return Err("Destino inesperado no envio da avaliação institucional.".into());
    }

    let defaults = form_defaults(form);
    let val_pairs: Vec<(String, String)> =
        values.iter().map(|(k, v)| (k.clone(), v.clone())).collect();
    let merged = merge_params(merge_params(defaults, val_pairs), postback);
    Ok((action, merged))
}

fn read_write_confirmation(html: &str) -> Result<Option<String>, String> {
    let doc = Html::parse_document(html);
    let err_sel = Selector::parse("ul.erros li, #painel-erros .erro").unwrap();
    let errors: Vec<String> = doc
        .select(&err_sel)
        .map(clean_text)
        .filter(|s| !s.is_empty())
        .collect();
    if !errors.is_empty() {
        return Err(errors.join(" "));
    }

    let ok_sel =
        Selector::parse("ul.sucesso li, #painel-erros .info, ul.info li, .mensagem-sucesso")
            .unwrap();
    for item in doc.select(&ok_sel) {
        let msg = clean_text(item);
        if msg.is_empty() {
            continue;
        }
        let key = strip_diacritics_ascii_lower(&msg);
        let confirms = key == REGISTERED_CONFIRMATION
            || ((key.contains("avaliacao") || key.contains("resposta"))
                && !key.split_whitespace().any(|w| w == "nao")
                && finalized_re().is_match(&key));
        if confirms {
            return Ok(Some(msg));
        }
    }
    Ok(None)
}

async fn post_sigaa_form(
    client: &reqwest::Client,
    url: &str,
    params: &[(String, String)],
) -> Result<String, String> {
    let body = encode_form_body(params);
    let res = client
        .post(url)
        .header(
            CONTENT_TYPE,
            "application/x-www-form-urlencoded; charset=ISO-8859-1",
        )
        .body(body)
        .send()
        .await
        .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;
    crate::http_error::check_http_status("SIGAA", res.status())?;
    res.text()
        .await
        .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))
}

async fn open_listing_page(
    client: &reqwest::Client,
    portal_html_hint: Option<&str>,
) -> Result<String, String> {
    if let Some(hint_html) = portal_html_hint {
        let parsed = {
            let doc = Html::parse_document(hint_html);
            find_form_by_id(&doc, MENU_FORM_ID)
                .and_then(|form| build_menu_action(form, MENU_ACTION_CURRENT))
        };
        if let Ok((action, payload)) = parsed {
            if let Ok(list_html) = post_sigaa_form(client, &action, &payload).await {
                if parse_evaluations_listing(&list_html).is_ok() {
                    return Ok(list_html);
                }
            }
        }
    }

    let res = client
        .get(DASHBOARD_URL)
        .send()
        .await
        .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;
    crate::http_error::check_http_status("SIGAA", res.status())?;
    let dashboard_html = res
        .text()
        .await
        .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;

    let (action, payload) = {
        let doc = Html::parse_document(&dashboard_html);
        let form = find_form_by_id(&doc, MENU_FORM_ID)?;
        build_menu_action(form, MENU_ACTION_CURRENT)?
    };
    post_sigaa_form(client, &action, &payload).await
}

async fn follow_evaluation_from_list_html(
    client: &reqwest::Client,
    list_html: &str,
    row: ParsedListingRow,
) -> Result<(InstitutionalEvaluation, String), String> {
    let (action, payload) = {
        let doc = Html::parse_document(list_html);
        let form = find_form_by_id(&doc, LIST_FORM_ID)?;
        build_postback(form, row.link_params)?
    };
    let intro_html = post_sigaa_form(client, &action, &payload).await?;
    Ok((row.evaluation, intro_html))
}

async fn follow_evaluation(
    client: &reqwest::Client,
    sigaa_id: u32,
    portal_html_hint: Option<&str>,
) -> Result<(InstitutionalEvaluation, String), String> {
    let list_html = open_listing_page(client, portal_html_hint).await?;
    let rows = parse_evaluations_listing(&list_html)?;
    let row = rows
        .into_iter()
        .find(|r| r.evaluation.sigaa_id == sigaa_id)
        .ok_or_else(|| "Avaliação institucional indisponível na lista do discente.".to_string())?;

    follow_evaluation_from_list_html(client, &list_html, row).await
}

async fn open_questionnaire_html(
    client: &reqwest::Client,
    sigaa_id: u32,
    portal_html_hint: Option<&str>,
) -> Result<(InstitutionalEvaluation, String), String> {
    let (evaluation, intro_html) = follow_evaluation(client, sigaa_id, portal_html_hint).await?;
    if is_already_answered_page(&intro_html) {
        return Err(
            "ALREADY_ANSWERED: O SIGAA informa que esta avaliação já foi respondida.".into(),
        );
    }
    let (action, payload) = extract_intro_start_postback(&intro_html)?;
    let questionnaire_html = post_sigaa_form(client, &action, &payload).await?;
    Ok((evaluation, questionnaire_html))
}

pub async fn list_institutional_evaluations(
    matricula: &str,
    senha: &str,
) -> Result<Vec<InstitutionalEvaluation>, String> {
    let sigaa = SigaaClient::new();
    let (client, portal_html, _aviso) = sigaa.get_authenticated_portal(matricula, senha).await?;

    let list_html = open_listing_page(&client, Some(&portal_html)).await?;
    let rows = parse_evaluations_listing(&list_html)?;
    let mut results = Vec::with_capacity(rows.len());

    for (idx, row) in rows.into_iter().enumerate() {
        let mut evaluation = row.evaluation.clone();
        // A primeira linha reutiliza diretamente o ViewState da listagem já aberta (economiza 2 roundtrips).
        let intro_res = if idx == 0 {
            follow_evaluation_from_list_html(&client, &list_html, row).await
        } else {
            follow_evaluation(&client, evaluation.sigaa_id, Some(&portal_html)).await
        };
        if let Ok((_, intro_html)) = intro_res {
            if is_already_answered_page(&intro_html) {
                evaluation.answered = true;
            }
        }
        results.push(evaluation);
    }

    Ok(results)
}

pub async fn get_institutional_questionnaire(
    matricula: &str,
    senha: &str,
    sigaa_id: u32,
) -> Result<InstitutionalQuestionnaire, String> {
    let sigaa = SigaaClient::new();
    let (client, portal_html, _aviso) = sigaa.get_authenticated_portal(matricula, senha).await?;
    let (evaluation, html) = open_questionnaire_html(&client, sigaa_id, Some(&portal_html)).await?;
    parse_questionnaire(&html, evaluation)
}

pub async fn save_institutional_evaluation_draft(
    matricula: &str,
    senha: &str,
    sigaa_id: u32,
    answers: HashMap<String, Option<String>>,
) -> Result<InstitutionalQuestionnaire, String> {
    let sigaa = SigaaClient::new();
    let (client, portal_html, _aviso) = sigaa.get_authenticated_portal(matricula, senha).await?;

    let (evaluation, html) = open_questionnaire_html(&client, sigaa_id, Some(&portal_html)).await?;
    let questionnaire = parse_questionnaire(&html, evaluation)?;
    let normalized = normalize_answers(&questionnaire, &answers)?;
    let (action, payload) = build_evaluation_submit(&html, SAVE_COMMAND, &normalized)?;
    let response_html = post_sigaa_form(&client, &action, &payload).await?;
    let _ = read_write_confirmation(&response_html)?;

    // Reabre o questionário para confirmar que o SIGAA persistiu o rascunho
    let (reopened_eval, reopened_html) = open_questionnaire_html(&client, sigaa_id, None)
        .await
        .map_err(|_| {
            "UNCONFIRMED: Não foi possível reabrir a avaliação para conferir o rascunho."
                .to_string()
        })?;
    let saved = parse_questionnaire(&reopened_html, reopened_eval)?;
    if !reflects_answers(&saved, &normalized) {
        return Err(
            "UNCONFIRMED: O rascunho reaberto no SIGAA não contém todas as alterações enviadas."
                .into(),
        );
    }
    Ok(saved)
}

pub async fn submit_institutional_evaluation(
    matricula: &str,
    senha: &str,
    sigaa_id: u32,
    answers: HashMap<String, Option<String>>,
) -> Result<InstitutionalEvaluationSubmitResult, String> {
    let sigaa = SigaaClient::new();
    let (client, portal_html, _aviso) = sigaa.get_authenticated_portal(matricula, senha).await?;

    let (evaluation, html) = open_questionnaire_html(&client, sigaa_id, Some(&portal_html)).await?;
    let questionnaire = parse_questionnaire(&html, evaluation)?;
    let normalized = normalize_answers(&questionnaire, &answers)?;
    let (action, payload) = build_evaluation_submit(&html, FINALIZE_COMMAND, &normalized)?;
    let response_html = post_sigaa_form(&client, &action, &payload)
        .await
        .map_err(|_| {
            "UNCONFIRMED: Não foi possível confirmar a finalização da avaliação no SIGAA."
                .to_string()
        })?;

    let confirmation = read_write_confirmation(&response_html)?.ok_or_else(|| {
        "UNCONFIRMED: O SIGAA não devolveu confirmação de finalização da avaliação.".to_string()
    })?;

    Ok(InstitutionalEvaluationSubmitResult { confirmation })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_iso_8859_1_and_xml_char_refs() {
        let bytes = encode_sigaa_iso_8859_1_bytes("Ótimo 👍");
        assert_eq!(bytes[0], 0xD3); // Ó
        let tail = String::from_utf8_lossy(&bytes[6..]);
        assert_eq!(tail, "&#128077;");
    }

    #[test]
    fn parses_listing_and_questionnaire() {
        let listing_html = r#"
        <div id="conteudo">
          <h2>Portal Discente &gt; Lista de Avaliações Institucionais</h2>
          <form id="form" action="/sigaa/avaliacao/calendario.jsf">
            <input type="hidden" name="javax.faces.ViewState" value="j_id1" />
            <table class="formulario">
              <caption>Lista de Avaliações Institucionais</caption>
              <thead>
                <tr>
                  <th>Ano-Período</th>
                  <th>Formulário</th>
                  <th>Perfil Entrevistado</th>
                  <th>Ensino à Distância</th>
                  <th>Período de Resposta</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>2026.2</td>
                  <td>Avaliação da Docência pelo Aluno</td>
                  <td>Discente</td>
                  <td>Não</td>
                  <td>01/12/2026 a 20/12/2026</td>
                  <td><a id="form:responder" onclick="jsfcljs(document.getElementById('form'),{'form:responder':'form:responder','id':'42'},'')">Responder</a></td>
                </tr>
              </tbody>
            </table>
          </form>
        </div>
        "#;

        let rows = parse_evaluations_listing(listing_html).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].evaluation.sigaa_id, 42);
        assert_eq!(rows[0].evaluation.semester, "2026.2");
        assert_eq!(rows[0].evaluation.response_starts_on, "2026-12-01");
        assert_eq!(rows[0].evaluation.response_ends_on, "2026-12-20");
        assert!(!rows[0].evaluation.distance_learning);

        let questionnaire_html = r#"
        <div id="conteudo">
          <form id="form" action="/sigaa/avaliacao/discente.jsf">
            <h2>Avaliação &gt; Questionário da Avaliação da Docência pelo Aluno</h2>
            <div class="descricaoOperacao">Responda com atenção.</div>
            <div id="dimensoes-avaliacao-1">
              <div class="aba">
                <table>
                  <tr>
                    <td><a onclick="PainelTurma.show(999)">CIC0004 - T01</a></td>
                    <td><acronym title="1 - MARIA SILVA">MS</acronym></td>
                  </tr>
                  <tr class="pergunta">
                    <td>1.1 A professora / O professor cumpriu o plano de ensino?</td>
                    <td>
                      <select name="q_1">
                        <option value="">--</option>
                        <option value="0">0</option>
                        <option value="10" selected="selected">10</option>
                        <option value="-1">N/A</option>
                      </select>
                    </td>
                  </tr>
                </table>
              </div>
            </div>
            <div id="comentario">
              <h5>Comentários gerais</h5>
              <textarea name="c_geral">Muito bom</textarea>
            </div>
            <table class="botoes">
              <tr><td><a onclick="jsfcljs(document.getElementById('form'),{'form:btnSalvar':'form:btnSalvar'},'')">Salvar</a></td></tr>
              <tr><td><a onclick="jsfcljs(document.getElementById('form'),{'form:btnFinalizar':'form:btnFinalizar'},'')">Finalizar</a></td></tr>
            </table>
            <input type="hidden" name="javax.faces.ViewState" value="j_id2" />
          </form>
        </div>
        "#;

        let q = parse_questionnaire(questionnaire_html, rows[0].evaluation.clone()).unwrap();
        assert_eq!(q.instructions.as_deref(), Some("Responda com atenção."));
        assert_eq!(q.targets.len(), 1);
        assert_eq!(q.targets[0].instructor, "MARIA SILVA");
        assert_eq!(q.targets[0].questions[0].answer.as_deref(), Some("10"));
        assert_eq!(q.comments.len(), 1);
        assert_eq!(q.comments[0].label, "Comentários gerais");
        assert_eq!(q.comments[0].text.as_deref(), Some("Muito bom"));
    }

    #[test]
    fn parses_write_confirmation() {
        let ok_html = r#"<ul class="sucesso"><li>Avaliação Institucional cadastrado(a) com sucesso!</li></ul>"#;
        let msg = read_write_confirmation(ok_html).unwrap();
        assert!(msg.is_some());

        let err_html =
            r#"<ul class="erros"><li>Responda todas as perguntas obrigatórias.</li></ul>"#;
        let err = read_write_confirmation(err_html).unwrap_err();
        assert!(err.contains("obrigatórias"));
    }
}
