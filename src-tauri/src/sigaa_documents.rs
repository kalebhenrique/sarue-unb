use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;
use std::time::Duration;

const SIGAA_ORIGIN: &str = "https://sigaa.unb.br";
const MAX_CSS_BYTES: usize = 512 * 1024;
const MAX_IMAGE_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HtmlDocumentKind {
    EnrollmentCertificate,
    GradesReport,
}

impl HtmlDocumentKind {
    pub fn from_kind_str(kind: &str) -> Option<Self> {
        match kind {
            "enrollment-certificate" => Some(Self::EnrollmentCertificate),
            "grades-report" => Some(Self::GradesReport),
            _ => None,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::EnrollmentCertificate => "do atestado de matrícula",
            Self::GradesReport => "do relatório de notas",
        }
    }
}

/// Resolve a URL relativa de um recurso do SIGAA para uma URL absoluta confiável
/// (restrita aos domínios oficiais `sigaa.unb.br` e `sig.unb.br`).
pub fn resolve_sigaa_asset_url(raw_url: &str, base_url: &str) -> Option<String> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty()
        || trimmed.starts_with("data:")
        || trimmed.starts_with("javascript:")
        || trimmed.starts_with('#')
    {
        return None;
    }

    let resolved = if trimmed.starts_with("https://") || trimmed.starts_with("http://") {
        trimmed.to_string()
    } else if trimmed.starts_with("//") {
        format!("https:{trimmed}")
    } else if trimmed.starts_with('/') {
        format!("{SIGAA_ORIGIN}{trimmed}")
    } else {
        let base_dir = base_url
            .split('#')
            .next()
            .unwrap_or(base_url)
            .split('?')
            .next()
            .unwrap_or(base_url);
        let dir = match base_dir.rfind('/') {
            Some(pos) => &base_dir[..=pos],
            None => return Some(format!("{SIGAA_ORIGIN}/{trimmed}")),
        };
        format!("{dir}{trimmed}")
    };

    // Segurança: só permite baixar recursos dos hosts oficiais da UnB/SIGAA
    let lower = resolved.to_ascii_lowercase();
    if lower.starts_with("https://sigaa.unb.br/")
        || lower.starts_with("http://sigaa.unb.br/")
        || lower.starts_with("https://sig.unb.br/")
        || lower.starts_with("http://sig.unb.br/")
    {
        Some(resolved)
    } else {
        None
    }
}

/// Decodifica bytes HTTP como UTF-8 quando válido, ou faz fallback para ISO-8859-1 (Latin-1),
/// comum em páginas JSP legadas do SIGAA.
pub fn decode_sigaa_html_bytes(bytes: &[u8]) -> String {
    match std::str::from_utf8(bytes) {
        Ok(valid_utf8) => valid_utf8.to_string(),
        Err(_) => bytes.iter().map(|&b| b as char).collect(),
    }
}

fn decode_basic_html_entities(input: &str) -> String {
    let mut s = input
        .replace("&aacute;", "á")
        .replace("&Aacute;", "Á")
        .replace("&agrave;", "à")
        .replace("&Agrave;", "À")
        .replace("&acirc;", "â")
        .replace("&Acirc;", "Â")
        .replace("&atilde;", "ã")
        .replace("&Atilde;", "Ã")
        .replace("&eacute;", "é")
        .replace("&Eacute;", "É")
        .replace("&ecirc;", "ê")
        .replace("&Ecirc;", "Ê")
        .replace("&iacute;", "í")
        .replace("&Iacute;", "Í")
        .replace("&oacute;", "ó")
        .replace("&Oacute;", "Ó")
        .replace("&ocirc;", "ô")
        .replace("&Ocirc;", "Ô")
        .replace("&otilde;", "õ")
        .replace("&Otilde;", "Õ")
        .replace("&uacute;", "ú")
        .replace("&Uacute;", "Ú")
        .replace("&ccedil;", "ç")
        .replace("&Ccedil;", "Ç")
        .replace("&nbsp;", " ");

    // Entidades numéricas decimais (ex.: &#237; -> í, &#243; -> ó)
    static NUM_RE: OnceLock<Regex> = OnceLock::new();
    let num_re = NUM_RE.get_or_init(|| Regex::new(r"&#(\d{2,5});").unwrap());
    s = num_re
        .replace_all(&s, |caps: &regex::Captures| {
            caps[1]
                .parse::<u32>()
                .ok()
                .and_then(char::from_u32)
                .map(|c| c.to_string())
                .unwrap_or_else(|| caps[0].to_string())
        })
        .into_owned();
    s
}

/// Detecta se o HTML retornado pelo SIGAA corresponde a uma tela de login ou sessão expirada.
pub fn looks_like_login_or_expired(html: &str) -> bool {
    let lower = decode_basic_html_entities(html).to_ascii_lowercase();
    lower.contains("vertelalogin")
        || lower.contains("name=\"user.login\"")
        || lower.contains("name='user.login'")
        || lower.contains("name=\"j_username\"")
        || lower.contains("action=\"/cas/login")
        || lower.contains("autenticacao.unb.br")
        || lower.contains("sessão expirada")
        || lower.contains("sessao expirada")
}

/// Valida se o HTML realmente contém o relatório esperado (e não uma página genérica/vazia).
pub fn validate_report_html(html: &str, kind: HtmlDocumentKind) -> Result<(), String> {
    if html.trim().len() < 200 {
        return Err(format!(
            "O SIGAA retornou uma resposta incompleta para o relatório {}.",
            kind.label()
        ));
    }

    if looks_like_login_or_expired(html) {
        return Err("Sessão do SIGAA expirada. Tente novamente.".to_string());
    }

    let decoded = decode_basic_html_entities(html);
    let lower = decoded.to_lowercase();
    match kind {
        HtmlDocumentKind::EnrollmentCertificate => {
            let has_title = lower.contains("atestado de matrícula")
                || lower.contains("atestado de matricula")
                || lower.contains("atestado_matricula");
            let has_body = lower.contains("turmas matriculadas")
                || lower.contains("tabela de horários")
                || lower.contains("tabela de horarios")
                || lower.contains("componentes curriculares");
            if !has_title || !has_body {
                return Err(
                    "Não foi possível emitir o atestado de matrícula. Verifique se você possui matrícula ativa no semestre atual."
                        .to_string(),
                );
            }
        }
        HtmlDocumentKind::GradesReport => {
            let has_title = lower.contains("relatório de notas")
                || lower.contains("relatorio de notas")
                || lower.contains("notas do(a) aluno(a)");
            let has_table = lower.contains("<table")
                && (lower.contains("disciplina")
                    || lower.contains("faltas")
                    || lower.contains("resultado"));
            if !has_title || !has_table {
                return Err(
                    "Não foi possível emitir o relatório de notas. O SIGAA não retornou os dados esperados."
                        .to_string(),
                );
            }
        }
    }

    Ok(())
}

/// Extrai atribuições de grade horária feitas por `<script>` inline no Atestado de Matrícula
/// do SIGAA e injeta os valores diretamente nos elementos (`<td>`/`<span>`/`<div>`) correspondentes.
/// Se o script usar formato diferente ou não preencher, aplica fallback determinístico lendo
/// os horários da tabela "Turmas Matriculadas" e preenchendo a "Tabela de Horários".
pub fn prefill_schedule_grid_from_scripts(html: &str) -> String {
    static SCRIPT_RE: OnceLock<Regex> = OnceLock::new();
    static VAR_GET_RE: OnceLock<Regex> = OnceLock::new();
    static VAR_SET_RE: OnceLock<Regex> = OnceLock::new();
    static DIRECT_SET_RE: OnceLock<Regex> = OnceLock::new();
    static HELPER_SET_RE: OnceLock<Regex> = OnceLock::new();

    let script_re =
        SCRIPT_RE.get_or_init(|| Regex::new(r"(?is)<script\b[^>]*>([\s\S]*?)</script>").unwrap());

    // 1) var elem = document.getElementById('3_M3'); ... elem.innerHTML = ...
    let var_get_re = VAR_GET_RE.get_or_init(|| {
        Regex::new(
            r#"(?s)(?:var|let|const)?\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*document\.getElementById\(\s*['"]([^'"]+)['"]\s*\)"#,
        )
        .unwrap()
    });
    // Captura tanto atribuição direta (`elem.innerHTML = 'COD'`) quanto ternário do SIGAA
    // (`elem.innerHTML = elem.innerHTML == '---' ? 'COD' : elem.innerHTML + ', COD'`)
    let var_set_re = VAR_SET_RE.get_or_init(|| {
        Regex::new(
            r#"(?s)([A-Za-z_$][A-Za-z0-9_$]*)\.innerHTML\s*(\+?=)\s*(?:[^;'"]*?\?\s*)?['"]([^'"]*)['"]"#,
        )
        .unwrap()
    });

    // 2) document.getElementById('3_M3').innerHTML = 'ENE0067';
    let direct_set_re = DIRECT_SET_RE.get_or_init(|| {
        Regex::new(
            r#"(?s)document\.getElementById\(\s*['"]([^'"]+)['"]\s*\)\.innerHTML\s*(\+?=)\s*(?:[^;'"]*?\?\s*)?['"]([^'"]*)['"]"#,
        )
        .unwrap()
    });

    // 3) setHorario('3_M3', 'ENE0067') ou $('#3_M3').html('ENE0067')
    let helper_set_re = HELPER_SET_RE.get_or_init(|| {
        Regex::new(
            r#"(?s)(?:setHorario\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]*)['"]\s*\)|\$\(\s*['"]#([^'"]+)['"]\s*\)\.html\(\s*['"]([^'"]*)['"]\s*\))"#,
        )
        .unwrap()
    });

    let mut cell_values: HashMap<String, String> = HashMap::new();

    for cap in script_re.captures_iter(html) {
        let body = &cap[1];

        for m in direct_set_re.captures_iter(body) {
            let id = m[1].trim().to_string();
            let is_append = &m[2] == "+=";
            let val = sanitize_cell_text(&m[3]);
            apply_cell_assignment(&mut cell_values, id, val, is_append);
        }

        for m in helper_set_re.captures_iter(body) {
            let (id, raw_val) = if let (Some(a), Some(b)) = (m.get(1), m.get(2)) {
                (a.as_str().trim().to_string(), b.as_str())
            } else if let (Some(a), Some(b)) = (m.get(3), m.get(4)) {
                (a.as_str().trim().to_string(), b.as_str())
            } else {
                continue;
            };
            let val = sanitize_cell_text(raw_val);
            apply_cell_assignment(&mut cell_values, id, val, false);
        }

        // Mapeia variáveis locais `elem = document.getElementById(...)` sequencialmente
        let mut var_to_id: HashMap<String, String> = HashMap::new();
        let mut events: Vec<(usize, bool, String, String, bool)> = Vec::new();
        for m in var_get_re.captures_iter(body) {
            if let Some(full) = m.get(0) {
                events.push((
                    full.start(),
                    true,
                    m[1].to_string(),
                    m[2].trim().to_string(),
                    false,
                ));
            }
        }
        for m in var_set_re.captures_iter(body) {
            if let Some(full) = m.get(0) {
                events.push((
                    full.start(),
                    false,
                    m[1].to_string(),
                    m[3].to_string(),
                    &m[2] == "+=",
                ));
            }
        }
        events.sort_by_key(|e| e.0);

        for (_, is_get, var_name, payload, is_append) in events {
            if is_get {
                var_to_id.insert(var_name, payload);
            } else if let Some(id) = var_to_id.get(&var_name) {
                let val = sanitize_cell_text(&payload);
                apply_cell_assignment(&mut cell_values, id.clone(), val, is_append);
            }
        }
    }

    let mut result = html.to_string();
    let mut applied_any = false;

    for (id, value) in cell_values {
        if value.is_empty() || value == "---" {
            continue;
        }
        let escaped_id = regex::escape(&id);
        let pattern = format!(
            r#"(?is)(<(?:td|span|div)\b[^>]*\bid\s*=\s*['"]{escaped_id}['"][^>]*>)([\s\S]*?)(</(?:td|span|div)>)"#
        );
        if let Ok(el_re) = Regex::new(&pattern) {
            if el_re.is_match(&result) {
                applied_any = true;
                result = el_re
                    .replace(&result, |caps: &regex::Captures| {
                        format!("{}{}{}", &caps[1], value, &caps[3])
                    })
                    .into_owned();
            }
        }
    }

    if !applied_any {
        result = prefill_schedule_grid_from_enrolled_table(&result);
    }

    result
}

/// Fallback determinístico: lê `(código, horário SIGAA)` da tabela de turmas matriculadas
/// e preenche as células correspondentes da "Tabela de Horários" (por horário da linha e coluna Dom..Sab).
fn prefill_schedule_grid_from_enrolled_table(html: &str) -> String {
    static TR_RE: OnceLock<Regex> = OnceLock::new();
    static TD_RE: OnceLock<Regex> = OnceLock::new();
    static TAG_RE: OnceLock<Regex> = OnceLock::new();
    static CODE_RE: OnceLock<Regex> = OnceLock::new();
    static SCHED_TOKEN_RE: OnceLock<Regex> = OnceLock::new();

    let tr_re = TR_RE.get_or_init(|| Regex::new(r"(?is)<tr\b[^>]*>([\s\S]*?)</tr>").unwrap());
    let td_re = TD_RE.get_or_init(|| Regex::new(r"(?is)<td\b[^>]*>([\s\S]*?)</td>").unwrap());
    let tag_re = TAG_RE.get_or_init(|| Regex::new(r"(?is)<[^>]+>").unwrap());
    let code_re = CODE_RE.get_or_init(|| Regex::new(r"\b([A-Z]{3}\d{4})\b").unwrap());
    let sched_token_re =
        SCHED_TOKEN_RE.get_or_init(|| Regex::new(r"\b([1-7]+)([MTN])([1-6]+)\b").unwrap());

    // Mapeia (turno_periodo, dia_1_a_7) -> lista de códigos de disciplinas
    let mut slot_map: HashMap<(String, usize), Vec<String>> = HashMap::new();

    for tr_cap in tr_re.captures_iter(html) {
        let row_html = &tr_cap[1];
        let cells: Vec<String> = td_re
            .captures_iter(row_html)
            .map(|c| {
                decode_basic_html_entities(&tag_re.replace_all(&c[1], " "))
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ")
            })
            .collect();

        if cells.len() < 4 {
            continue;
        }
        let Some(code_cap) = code_re.captures(&cells[0]) else {
            continue;
        };
        let disc_code = code_cap[1].to_string();

        // Procura tokens de horário SIGAA (ex: 35T45, 6M1234) nas demais colunas da linha
        for cell in cells.iter().skip(1) {
            for tok in sched_token_re.captures_iter(cell) {
                let days = &tok[1];
                let shift = &tok[2];
                let periods = &tok[3];
                for d_ch in days.chars() {
                    let Some(day_num) = d_ch.to_digit(10).map(|n| n as usize) else {
                        continue;
                    };
                    if !(1..=7).contains(&day_num) {
                        continue;
                    }
                    for p_ch in periods.chars() {
                        let key = (format!("{shift}{p_ch}"), day_num);
                        let list = slot_map.entry(key).or_default();
                        if !list.contains(&disc_code) {
                            list.push(disc_code.clone());
                        }
                    }
                }
            }
        }
    }

    if slot_map.is_empty() {
        return html.to_string();
    }

    // Mapeia o horário de início exibido na 1ª coluna da Tabela de Horários do SIGAA UnB -> turno+período
    let time_to_slot = |first_cell_text: &str| -> Option<&'static str> {
        let compact: String = first_cell_text
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect();
        if compact.starts_with("08:00") || compact.starts_with("8:00") {
            Some("M1")
        } else if compact.starts_with("08:55") || compact.starts_with("8:55") {
            Some("M2")
        } else if compact.starts_with("10:00") {
            Some("M3")
        } else if compact.starts_with("10:55") {
            Some("M4")
        } else if compact.starts_with("12:00") {
            Some("M5")
        } else if compact.starts_with("12:55") {
            Some("T1")
        } else if compact.starts_with("14:00") {
            Some("T2")
        } else if compact.starts_with("14:55") {
            Some("T3")
        } else if compact.starts_with("16:00") {
            Some("T4")
        } else if compact.starts_with("16:55") {
            Some("T5")
        } else if compact.starts_with("18:00") {
            Some("T6")
        } else if compact.starts_with("19:00") {
            Some("N1")
        } else if compact.starts_with("19:50") {
            Some("N2")
        } else if compact.starts_with("20:50") {
            Some("N3")
        } else if compact.starts_with("21:40") {
            Some("N4")
        } else {
            None
        }
    };

    static TD_FULL_RE: OnceLock<Regex> = OnceLock::new();
    let td_full_re =
        TD_FULL_RE.get_or_init(|| Regex::new(r"(?is)(<td\b[^>]*>)([\s\S]*?)(</td>)").unwrap());

    tr_re
        .replace_all(html, |tr_caps: &regex::Captures| {
            let full_tr = &tr_caps[0];
            let tds: Vec<regex::Captures> = td_full_re.captures_iter(full_tr).collect();
            // Linha da Tabela de Horários tem 8 colunas: Horários + Dom(1)..Sab(7)
            if tds.len() != 8 {
                return full_tr.to_string();
            }
            let first_text = tag_re.replace_all(&tds[0][2], " ");
            let Some(slot_code) = time_to_slot(&first_text) else {
                return full_tr.to_string();
            };

            let mut col_idx = 0usize;
            td_full_re
                .replace_all(full_tr, |td_caps: &regex::Captures| {
                    let current_col = col_idx;
                    col_idx += 1;
                    if current_col == 0 || current_col > 7 {
                        return td_caps[0].to_string();
                    }
                    let key = (slot_code.to_string(), current_col);
                    if let Some(codes) = slot_map.get(&key) {
                        format!("{}{}{}", &td_caps[1], codes.join("<br/>"), &td_caps[3])
                    } else {
                        td_caps[0].to_string()
                    }
                })
                .into_owned()
        })
        .into_owned()
}

fn apply_cell_assignment(
    map: &mut HashMap<String, String>,
    id: String,
    val: String,
    is_append: bool,
) {
    if id.is_empty() || val.is_empty() {
        return;
    }
    if is_append {
        map.entry(id)
            .and_modify(|existing| {
                if !existing.contains(&val) {
                    existing.push_str("<br/>");
                    existing.push_str(&val);
                }
            })
            .or_insert(val);
    } else {
        map.insert(id, val);
    }
}

fn sanitize_cell_text(raw: &str) -> String {
    let unescaped = raw
        .replace("\\n", " ")
        .replace("\\r", "")
        .replace("\\t", " ")
        .replace("\\/", "/");
    // Permite apenas <br> / <br/> simples e texto escapado; bloqueia qualquer outra tag
    static CELL_TAG_RE: OnceLock<Regex> = OnceLock::new();
    let tag_re = CELL_TAG_RE.get_or_init(|| Regex::new(r"(?is)<[^>]+>").unwrap());
    tag_re
        .replace_all(unescaped.trim(), |caps: &regex::Captures| {
            let tag = caps[0].trim();
            let normalized: String = tag
                .chars()
                .filter(|c| !c.is_whitespace())
                .collect::<String>()
                .to_ascii_lowercase();
            if normalized == "<br>" || normalized == "<br/>" {
                "<br/>".to_string()
            } else {
                String::new()
            }
        })
        .trim()
        .to_string()
}

/// Remove `<script>`, `<noscript>`, handlers inline `on*` e injeta CSS mínimo de impressão A4
/// preservando o `<!DOCTYPE>` (inclusive Quirks Mode) e os estilos originais do SIGAA.
pub fn sanitize_and_prepare_print_html(html: &str) -> String {
    static SCRIPT_RE: OnceLock<Regex> = OnceLock::new();
    static NOSCRIPT_RE: OnceLock<Regex> = OnceLock::new();
    static INLINE_HANDLER_RE: OnceLock<Regex> = OnceLock::new();
    static HEAD_CLOSE_RE: OnceLock<Regex> = OnceLock::new();
    static CHARSET_META_RE: OnceLock<Regex> = OnceLock::new();
    static ISO_RE: OnceLock<Regex> = OnceLock::new();

    let script_re =
        SCRIPT_RE.get_or_init(|| Regex::new(r"(?is)<script\b[^>]*>[\s\S]*?</script>").unwrap());
    let noscript_re = NOSCRIPT_RE
        .get_or_init(|| Regex::new(r"(?is)<noscript\b[^>]*>[\s\S]*?</noscript>").unwrap());
    let inline_handler_re = INLINE_HANDLER_RE
        .get_or_init(|| Regex::new(r#"(?i)\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*')"#).unwrap());

    let mut out = script_re.replace_all(html, "").into_owned();
    out = noscript_re.replace_all(&out, "").into_owned();
    out = inline_handler_re.replace_all(&out, "").into_owned();

    let print_style = r#"<style data-sarue-print="true">
@page { size: A4 portrait; margin: 10mm; }
body { padding: 14px 18px !important; box-sizing: border-box; }
.naoImprimir, #painel-erros, #barra-sistema, #menu-dropdown, #relatorio-rodape a, #voltar { display: none !important; }
@media print {
  body { padding: 0 !important; }
  .naoImprimir, #painel-erros, #barra-sistema, #menu-dropdown, #relatorio-rodape a, #voltar { display: none !important; }
}
</style>"#;

    let head_close_re = HEAD_CLOSE_RE.get_or_init(|| Regex::new(r"(?i)</head>").unwrap());
    let charset_meta_re =
        CHARSET_META_RE.get_or_init(|| Regex::new(r"(?i)<meta\b[^>]*charset\s*=").unwrap());
    if charset_meta_re.is_match(&out) {
        // Garante UTF-8 já que salvamos/carregamos o HTML sanitizado em UTF-8
        let iso_re = ISO_RE.get_or_init(|| {
            Regex::new(r"(?i)charset\s*=\s*(?:iso-8859-1|latin1|windows-1252)").unwrap()
        });
        out = iso_re.replace_all(&out, "charset=UTF-8").into_owned();
    }

    let injected = format!(r#"<meta charset="UTF-8">{print_style}"#);
    if head_close_re.is_match(&out) {
        out = head_close_re
            .replace(&out, format!("{injected}\n</head>"))
            .into_owned();
    } else {
        out = format!("{injected}\n{out}");
    }

    out
}

/// Embute stylesheets (`<link rel="stylesheet">`) e imagens (`<img src="...">`) do domínio do SIGAA
/// diretamente no HTML como `<style>` e `data:` URIs, permitindo renderização 100% offline.
pub async fn inline_sigaa_resources(
    client: &reqwest::Client,
    html: &str,
    base_url: &str,
) -> String {
    static LINK_RE: OnceLock<Regex> = OnceLock::new();
    static HREF_RE: OnceLock<Regex> = OnceLock::new();
    static REL_RE: OnceLock<Regex> = OnceLock::new();
    static IMG_RE: OnceLock<Regex> = OnceLock::new();
    static SRC_RE: OnceLock<Regex> = OnceLock::new();

    let link_re = LINK_RE.get_or_init(|| Regex::new(r#"(?is)<link\b[^>]*>"#).unwrap());
    let href_re =
        HREF_RE.get_or_init(|| Regex::new(r#"(?i)\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')"#).unwrap());
    let rel_re =
        REL_RE.get_or_init(|| Regex::new(r#"(?i)\brel\s*=\s*(?:"([^"]+)"|'([^']+)')"#).unwrap());
    let img_re = IMG_RE.get_or_init(|| Regex::new(r#"(?is)<img\b[^>]*>"#).unwrap());
    let src_re =
        SRC_RE.get_or_init(|| Regex::new(r#"(?i)\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')"#).unwrap());

    let mut out = html.to_string();

    // 1. Coleta todos os <link rel="stylesheet"> e <img src="..."> com URL resolvida
    let link_matches: Vec<(String, String)> = link_re
        .find_iter(&out)
        .filter_map(|m| {
            let tag = m.as_str();
            let is_stylesheet = rel_re
                .captures(tag)
                .and_then(|c| c.get(1).or_else(|| c.get(2)))
                .map(|r| r.as_str().to_ascii_lowercase().contains("stylesheet"))
                .unwrap_or(false);
            if !is_stylesheet {
                return None;
            }
            let href = href_re
                .captures(tag)
                .and_then(|c| c.get(1).or_else(|| c.get(2)))?
                .as_str();
            let url = resolve_sigaa_asset_url(href, base_url)?;
            Some((tag.to_string(), url))
        })
        .collect();

    let img_matches: Vec<(String, String)> = img_re
        .find_iter(&out)
        .filter_map(|m| {
            let tag = m.as_str();
            let src = src_re
                .captures(tag)
                .and_then(|c| c.get(1).or_else(|| c.get(2)))?
                .as_str();
            if src.trim().starts_with("data:") {
                return None;
            }
            let url = resolve_sigaa_asset_url(src, base_url)?;
            Some((tag.to_string(), url))
        })
        .collect();

    // 2. Baixa todas as URLs únicas (CSS e imagens) em paralelo via JoinSet
    let unique_css_urls: HashSet<String> = link_matches.iter().map(|(_, u)| u.clone()).collect();
    let unique_img_urls: HashSet<String> = img_matches.iter().map(|(_, u)| u.clone()).collect();

    let mut css_set = tokio::task::JoinSet::new();
    for url in unique_css_urls {
        let client_cloned = client.clone();
        css_set.spawn(async move {
            let fetched = fetch_text_asset(&client_cloned, &url, MAX_CSS_BYTES).await;
            (url, fetched)
        });
    }

    let mut img_set = tokio::task::JoinSet::new();
    for url in unique_img_urls {
        let client_cloned = client.clone();
        img_set.spawn(async move {
            let fetched = fetch_image_data_uri(&client_cloned, &url, MAX_IMAGE_BYTES).await;
            (url, fetched)
        });
    }

    let mut css_cache: HashMap<String, Option<String>> = HashMap::new();
    while let Some(res) = css_set.join_next().await {
        if let Ok((url, val)) = res {
            css_cache.insert(url, val);
        }
    }

    let mut img_cache: HashMap<String, Option<String>> = HashMap::new();
    while let Some(res) = img_set.join_next().await {
        if let Ok((url, val)) = res {
            img_cache.insert(url, val);
        }
    }

    // 3. Aplica substituições preservando ordem original no HTML
    for (tag, url) in link_matches {
        if let Some(Some(css)) = css_cache.get(&url) {
            let replacement = format!("<style>\n{css}\n</style>");
            out = out.replacen(&tag, &replacement, 1);
        }
    }

    for (tag, url) in img_matches {
        if let Some(Some(data_uri)) = img_cache.get(&url) {
            let replaced_tag = src_re
                .replace(&tag, format!(r#" src="{data_uri}""#))
                .into_owned();
            out = out.replacen(&tag, &replaced_tag, 1);
        }
    }

    out
}

async fn fetch_text_asset(client: &reqwest::Client, url: &str, max_bytes: usize) -> Option<String> {
    let res = client
        .get(url)
        .timeout(Duration::from_secs(8))
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let bytes = res.bytes().await.ok()?;
    if bytes.is_empty() || bytes.len() > max_bytes {
        return None;
    }
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

async fn fetch_image_data_uri(
    client: &reqwest::Client,
    url: &str,
    max_bytes: usize,
) -> Option<String> {
    let res = client
        .get(url)
        .timeout(Duration::from_secs(8))
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let header_mime = res
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(';').next())
        .map(|s| s.trim().to_ascii_lowercase());

    let bytes = res.bytes().await.ok()?;
    if bytes.is_empty() || bytes.len() > max_bytes {
        return None;
    }

    let mime = header_mime
        .filter(|m| m.starts_with("image/"))
        .unwrap_or_else(|| guess_image_mime(url).to_string());

    Some(format!("data:{mime};base64,{}", BASE64.encode(&bytes)))
}

fn guess_image_mime(url: &str) -> &'static str {
    let lower = url.split('?').next().unwrap_or(url).to_ascii_lowercase();
    if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else if lower.ends_with(".gif") {
        "image/gif"
    } else if lower.ends_with(".svg") {
        "image/svg+xml"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else {
        "image/png"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_only_official_sigaa_urls() {
        assert_eq!(
            resolve_sigaa_asset_url(
                "/shared/css/relatorio.css",
                "https://sigaa.unb.br/sigaa/portais/discente/discente.jsf"
            ),
            Some("https://sigaa.unb.br/shared/css/relatorio.css".to_string())
        );
        assert_eq!(
            resolve_sigaa_asset_url(
                "img/logo.png",
                "https://sigaa.unb.br/sigaa/portais/discente/discente.jsf"
            ),
            Some("https://sigaa.unb.br/sigaa/portais/discente/img/logo.png".to_string())
        );
        assert_eq!(
            resolve_sigaa_asset_url(
                "https://evil.example.com/x.png",
                "https://sigaa.unb.br/sigaa/"
            ),
            None
        );
        assert_eq!(
            resolve_sigaa_asset_url("data:image/png;base64,AAAA", "https://sigaa.unb.br/sigaa/"),
            None
        );
    }

    #[test]
    fn validates_enrollment_certificate_and_rejects_login() {
        let login_html = "<html><body><form action=\"/cas/login\"><input name=\"j_username\"/></form></body></html>";
        assert!(validate_report_html(login_html, HtmlDocumentKind::EnrollmentCertificate).is_err());

        let valid_html = format!(
            "<html><body><h2>Atestado de Matrícula</h2><h3>Turmas Matriculadas: 2</h3>{}</body></html>",
            " ".repeat(200)
        );
        assert!(validate_report_html(&valid_html, HtmlDocumentKind::EnrollmentCertificate).is_ok());
    }

    #[test]
    fn validates_grades_report() {
        let valid_html = format!(
            "<html><body><h2>Relatório de Notas do(a) Aluno(a)</h2><table><tr><th>Disciplina</th></tr></table>{}</body></html>",
            " ".repeat(200)
        );
        assert!(validate_report_html(&valid_html, HtmlDocumentKind::GradesReport).is_ok());

        let entity_html = format!(
            "<html><body><h2>Relat&oacute;rio de Notas do(a) Aluno(a)</h2><table><tr><th>Disciplina</th></tr></table>{}</body></html>",
            " ".repeat(200)
        );
        assert!(validate_report_html(&entity_html, HtmlDocumentKind::GradesReport).is_ok());

        let latin1_bytes =
            b"<html><body><h2>Atestado de Matr\xedcula</h2><h3>Turmas Matriculadas: 1</h3>"
                .to_vec();
        let mut padded = latin1_bytes;
        padded.extend(std::iter::repeat_n(b' ', 200));
        padded.extend_from_slice(b"</body></html>");
        let decoded = decode_sigaa_html_bytes(&padded);
        assert!(validate_report_html(&decoded, HtmlDocumentKind::EnrollmentCertificate).is_ok());

        let invalid_html = format!("<html><body><p>Vazio</p>{}</body></html>", " ".repeat(200));
        assert!(validate_report_html(&invalid_html, HtmlDocumentKind::GradesReport).is_err());
    }

    #[test]
    fn prefills_schedule_grid_and_strips_scripts_preserving_quirks_mode() {
        let raw_html = r##"<html>
<head><title>Atestado</title></head>
<body>
  <div class="naoImprimir"><a href="#" onclick="window.print()">Imprimir</a></div>
  <table>
    <tr><td id="3_M3">---</td><td id="6_M1">---</td></tr>
  </table>
  <p>Código de verificação: 0a4889d6ab</p>
  <script type="text/javascript">
    var elem = document.getElementById('3_M3');
    if (elem) elem.innerHTML = 'ENE0067';
    document.getElementById('6_M1').innerHTML = 'IFD0177';
  </script>
</body>
</html>"##;

        let filled = prefill_schedule_grid_from_scripts(raw_html);
        let sanitized = sanitize_and_prepare_print_html(&filled);

        assert!(sanitized.contains(r#"<td id="3_M3">ENE0067</td>"#));
        assert!(sanitized.contains(r#"<td id="6_M1">IFD0177</td>"#));
        assert!(sanitized.contains("0a4889d6ab"));
        assert!(!sanitized.contains("<script"));
        assert!(!sanitized.contains("onclick="));
        assert!(!sanitized.starts_with("<!DOCTYPE")); // Quirks Mode preservado
        assert!(sanitized.contains("size: A4 portrait"));
    }

    #[test]
    fn prefills_schedule_grid_from_enrolled_table_fallback() {
        let raw_html = r##"<html>
<body>
  <table>
    <tr><td>IFD0175</td><td>FISICA 2</td><td>02</td><td>MATRICULADO(A)</td><td>35T45 (10/08/2026 - 14/12/2026)</td></tr>
    <tr><td>IFD0177</td><td>FISICA 2 EXPERIMENTAL</td><td>03</td><td>MATRICULADO(A)</td><td>6M1234</td></tr>
    <tr><td>ENE0067</td><td>SINAIS E SISTEMAS</td><td>02</td><td>MATRICULADO(A)</td><td>35M34</td></tr>
  </table>
  <table>
    <tr><th>Horários</th><th>Dom</th><th>Seg</th><th>Ter</th><th>Qua</th><th>Qui</th><th>Sex</th><th>Sab</th></tr>
    <tr><td>08:00 - 08:55</td><td>---</td><td>---</td><td>---</td><td>---</td><td>---</td><td>---</td><td>---</td></tr>
    <tr><td>10:00 - 10:55</td><td>---</td><td>---</td><td>---</td><td>---</td><td>---</td><td>---</td><td>---</td></tr>
    <tr><td>16:00 - 16:55</td><td>---</td><td>---</td><td>---</td><td>---</td><td>---</td><td>---</td><td>---</td></tr>
  </table>
</body>
</html>"##;

        let filled = prefill_schedule_grid_from_scripts(raw_html);
        assert!(filled.contains("<tr><td>08:00 - 08:55</td><td>---</td><td>---</td><td>---</td><td>---</td><td>---</td><td>IFD0177</td><td>---</td></tr>"));
        assert!(filled.contains("<tr><td>10:00 - 10:55</td><td>---</td><td>---</td><td>ENE0067</td><td>---</td><td>ENE0067</td><td>IFD0177</td><td>---</td></tr>"));
        assert!(filled.contains("<tr><td>16:00 - 16:55</td><td>---</td><td>---</td><td>IFD0175</td><td>---</td><td>IFD0175</td><td>---</td><td>---</td></tr>"));
    }
}
