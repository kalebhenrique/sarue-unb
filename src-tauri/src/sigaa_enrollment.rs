use crate::models::{
    EnrollmentFlowKind, EnrollmentPeriodStatus, EnrollmentReceipt, EnrollmentReceiptItem,
    SigaaEnrollmentSnapshot,
};
use crate::sigaa::SigaaClient;
use regex::Regex;
use reqwest::header::{CONTENT_TYPE, REFERER};
use scraper::{Html, Selector};
use std::sync::OnceLock;

const SIGAA_BASE_URL: &str = "https://sigaa.unb.br";
const DISCENTE_URL: &str = "https://sigaa.unb.br/sigaa/portais/discente/discente.jsf";

const MENU_REGULAR_ENROLLMENT: &str =
    "menu_form_menu_discente_discente_menu:A]#{ matriculaGraduacao.telaInstrucoes}";
const MENU_SUMMER_ENROLLMENT: &str =
    "menu_form_menu_discente_discente_menu:A]#{ confirmacaoMatriculaFeriasBean.iniciar}";
const MENU_REGULAR_RECEIPT: &str =
    "menu_form_menu_discente_discente_menu:A]#{ matriculaGraduacao.verComprovanteSolicitacoes}";
const MENU_SUMMER_RECEIPT: &str =
    "menu_form_menu_discente_discente_menu:A]#{ portalDiscente.atestadoMatriculaUnbFerias}";

fn menu_action_for_receipt(kind: EnrollmentFlowKind) -> &'static str {
    match kind {
        EnrollmentFlowKind::Summer => MENU_SUMMER_RECEIPT,
        EnrollmentFlowKind::Regular => MENU_REGULAR_RECEIPT,
    }
}

fn encode_sigaa_iso_8859_1_bytes(value: &str) -> Vec<u8> {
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
            other => out.push_str(&format!("%{:02X}", other)),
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

fn resolve_sigaa_url(action: &str, fallback: &str) -> String {
    let trimmed = action.trim();
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else if trimmed.starts_with('/') {
        format!("{}{}", SIGAA_BASE_URL, trimmed)
    } else if trimmed.is_empty() {
        fallback.to_string()
    } else {
        format!("{}/{}", SIGAA_BASE_URL, trimmed)
    }
}

fn clean_whitespace(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn normalize_code(code: &str) -> String {
    code.trim().to_uppercase()
}

fn extract_semester(text: &str) -> Option<String> {
    static SEM_RE: OnceLock<Regex> = OnceLock::new();
    let re = SEM_RE.get_or_init(|| Regex::new(r"\b(20\d{2}\.[1-4])\b").unwrap());
    re.captures(text)
        .and_then(|c| c.get(1).map(|m| m.as_str().to_string()))
}

fn extract_painel_erros(html: &str) -> Option<String> {
    let doc = Html::parse_document(html);
    let sel_err = Selector::parse("#painel-erros ul.erros li, ul.erros li").ok()?;
    let msgs: Vec<String> = doc
        .select(&sel_err)
        .map(|el| clean_whitespace(&el.text().collect::<Vec<_>>().join(" ")))
        .filter(|s| !s.is_empty())
        .collect();
    if !msgs.is_empty() {
        return Some(msgs.join(" • "));
    }
    let has_info_list = Selector::parse("#painel-erros ul.info, #painel-erros ul.warning")
        .ok()
        .is_some_and(|sel| doc.select(&sel).next().is_some());
    if has_info_list {
        return None;
    }
    let sel_panel = Selector::parse("#painel-erros").ok()?;
    let text = doc
        .select(&sel_panel)
        .next()
        .map(|el| clean_whitespace(&el.text().collect::<Vec<_>>().join(" ")))?;
    let cleaned = text.replace("(x) fechar mensagens", "").trim().to_string();
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned)
    }
}

fn extract_form_action(html: &str, form_id: &str, fallback_url: &str) -> String {
    let doc = Html::parse_document(html);
    if let Ok(sel) = Selector::parse("form") {
        for form in doc.select(&sel) {
            let id = form.value().attr("id").unwrap_or("");
            if id == form_id {
                return resolve_sigaa_url(form.value().attr("action").unwrap_or(""), fallback_url);
            }
        }
    }
    fallback_url.to_string()
}

async fn post_menu_action(
    client: &reqwest::Client,
    portal_html: &str,
    menu_action: &str,
) -> Result<(String, String), String> {
    let (vs, id_val) = SigaaClient::extract_portal_viewstate_and_id(portal_html);
    let action_url = extract_form_action(portal_html, "menu:form_menu_discente", DISCENTE_URL);

    let mut params = vec![
        (
            "menu:form_menu_discente".to_string(),
            "menu:form_menu_discente".to_string(),
        ),
        ("jscook_action".to_string(), menu_action.to_string()),
        ("javax.faces.ViewState".to_string(), vs),
    ];
    if !id_val.is_empty() {
        params.push(("id".to_string(), id_val));
    }

    let res = client
        .post(&action_url)
        .header(REFERER, DISCENTE_URL)
        .header(
            CONTENT_TYPE,
            "application/x-www-form-urlencoded; charset=ISO-8859-1",
        )
        .body(encode_form_body(&params))
        .send()
        .await
        .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;

    crate::http_error::check_http_status("SIGAA", res.status())?;
    let final_url = res.url().to_string();
    let bytes = res
        .bytes()
        .await
        .map_err(|e| crate::http_error::describe_reqwest_error("SIGAA", &e))?;
    let html = crate::sigaa_documents::decode_sigaa_html_bytes(&bytes);
    Ok((final_url, html))
}

fn parse_enrollment_period_status(
    kind: EnrollmentFlowKind,
    html: &str,
    url: &str,
) -> EnrollmentPeriodStatus {
    let lower_html = html.to_lowercase();
    let lower_url = url.to_lowercase();
    let err_msg = extract_painel_erros(html);

    let is_summer_open = lower_url.contains("turmas_ferias")
        || html.contains("lista-turmas-curriculo")
        || lower_html.contains("turmas de férias abertas")
        || lower_html.contains("turmas de ferias abertas");
    let is_regular_open = (lower_url.contains("matricula")
        && !lower_url.contains("ferias")
        && !lower_url.contains("comprovante"))
        || lower_html.contains("instruções para matrícula")
        || lower_html.contains("instrucoes para matricula");

    let is_closed_error = err_msg
        .as_deref()
        .map(|m| {
            let lm = m.to_lowercase();
            lm.contains("não está no período")
                || lm.contains("nao esta no periodo")
                || lm.contains("não há período")
                || lm.contains("fora do período")
        })
        .unwrap_or(false);

    let is_open = match kind {
        EnrollmentFlowKind::Summer => is_summer_open && !is_closed_error,
        EnrollmentFlowKind::Regular => is_regular_open && !is_closed_error,
    };

    let semester = if is_open {
        let doc = Html::parse_document(html);
        let caption_text =
            Selector::parse("#lista-turmas-curriculo caption, table.listagem caption, h2")
                .ok()
                .and_then(|sel| {
                    doc.select(&sel)
                        .map(|el| clean_whitespace(&el.text().collect::<Vec<_>>().join(" ")))
                        .find(|t| extract_semester(t).is_some())
                });
        caption_text
            .as_deref()
            .and_then(extract_semester)
            .or_else(|| extract_semester(html))
    } else {
        None
    };

    let message = if is_open {
        None
    } else {
        err_msg.or_else(|| {
            Some(match kind {
                EnrollmentFlowKind::Summer => {
                    "Fora do período de matrícula em turmas de férias.".to_string()
                }
                EnrollmentFlowKind::Regular => {
                    "Fora do período oficial de matrículas on-line.".to_string()
                }
            })
        })
    };

    EnrollmentPeriodStatus {
        kind,
        is_open,
        semester,
        message,
    }
}

fn is_pending_receipt_status(status: &str) -> bool {
    let lower = status.to_lowercase();
    if lower.contains("indefer")
        || lower.contains("cancelad")
        || lower.contains("removid")
        || lower.contains("trancad")
        || lower.contains("exclu")
        || lower.contains("deferid")
    {
        return false;
    }
    lower.contains("processamento")
        || lower.contains("espera")
        || lower.contains("aguard")
        || lower.contains("solicitad")
        || lower.contains("pendent")
        || lower.contains("em an")
}

#[derive(Debug, PartialEq, Eq)]
enum ReceiptParseOutcome {
    Found(EnrollmentReceipt),
    Empty,
    Unavailable,
}

fn parse_enrollment_receipt(kind: EnrollmentFlowKind, html: &str) -> ReceiptParseOutcome {
    if let Some(msg) = extract_painel_erros(html) {
        let lower = msg.to_lowercase();
        if lower.contains("não possui matrículas")
            || lower.contains("nao possui matriculas")
            || lower.contains("não possui solicita")
            || lower.contains("nao possui solicita")
            || lower.contains("nenhuma solicita")
        {
            return ReceiptParseOutcome::Empty;
        }
        return ReceiptParseOutcome::Unavailable;
    }

    let doc = Html::parse_document(html);
    let Some(sel_heading) = Selector::parse("h2, h3, caption").ok() else {
        return ReceiptParseOutcome::Unavailable;
    };
    let mut receipt_number = None;
    let mut semester = None;

    static NUM_RE: OnceLock<Regex> = OnceLock::new();
    let num_re = NUM_RE.get_or_init(|| Regex::new(r"(?i)n[°º]?\s*(\d+)").unwrap());
    for el in doc.select(&sel_heading) {
        let txt = clean_whitespace(&el.text().collect::<Vec<_>>().join(" "));
        if receipt_number.is_none() && txt.to_lowercase().contains("comprovante") {
            receipt_number = num_re
                .captures(&txt)
                .and_then(|c| c.get(1).map(|m| m.as_str().to_string()));
        }
        if semester.is_none() {
            semester = extract_semester(&txt);
        }
    }
    if semester.is_none() {
        if let Ok(body_sel) = Selector::parse("#conteudo, body") {
            if let Some(body) = doc.select(&body_sel).next() {
                let txt = body.text().collect::<Vec<_>>().join(" ");
                semester = extract_semester(&txt);
            }
        }
    }

    static COMP_RE: OnceLock<Regex> = OnceLock::new();
    let comp_re =
        COMP_RE.get_or_init(|| Regex::new(r"^([A-Z]{2,6}\d{3,6})\s*[-–]\s*(.+)$").unwrap());
    static TURMA_RE: OnceLock<Regex> = OnceLock::new();
    let turma_re = TURMA_RE.get_or_init(|| Regex::new(r"(?i)(\d+[A-Z]?)").unwrap());

    let mut items = Vec::new();
    static LOCAL_RE: OnceLock<Regex> = OnceLock::new();
    let local_re = LOCAL_RE.get_or_init(|| Regex::new(r"(?i)Local:\s*([^\n]+)$").unwrap());
    static CODE_RE: OnceLock<Regex> = OnceLock::new();
    let code_re = CODE_RE.get_or_init(|| Regex::new(r"^[A-Z]{2,6}\d{3,6}$").unwrap());
    static TYPE_SPLIT_RE: OnceLock<Regex> = OnceLock::new();
    let type_split_re = TYPE_SPLIT_RE.get_or_init(|| Regex::new(r"(?i)\s+Tipo:\s*").unwrap());

    if let Ok(sel_mat_row) = Selector::parse("table#matriculas tr") {
        let Ok(sel_td_inner) = Selector::parse("td") else {
            return ReceiptParseOutcome::Unavailable;
        };
        let sel_name_span = Selector::parse("span.componente").ok();
        for row in doc.select(&sel_mat_row) {
            let td_els: Vec<_> = row.select(&sel_td_inner).collect();
            if td_els.len() < 5 {
                continue;
            }
            let code_text = normalize_code(&clean_whitespace(
                &td_els[0].text().collect::<Vec<_>>().join(" "),
            ));
            if !code_re.is_match(&code_text) {
                continue;
            }
            let detail_text = clean_whitespace(&td_els[1].text().collect::<Vec<_>>().join(" "));
            let classroom = local_re
                .captures(&detail_text)
                .and_then(|c| c.get(1).map(|m| m.as_str().trim().to_string()))
                .filter(|s| !s.is_empty());
            let discipline_name = sel_name_span
                .as_ref()
                .and_then(|sel| td_els[1].select(sel).next())
                .map(|el| clean_whitespace(&el.text().collect::<Vec<_>>().join(" ")))
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| {
                    type_split_re
                        .split(&detail_text)
                        .next()
                        .unwrap_or(&detail_text)
                        .trim()
                        .to_string()
                });
            let class_code = clean_whitespace(&td_els[2].text().collect::<Vec<_>>().join(" "));
            let status = clean_whitespace(&td_els[3].text().collect::<Vec<_>>().join(" "));
            let schedule_code = clean_whitespace(&td_els[4].text().collect::<Vec<_>>().join(" "));
            let is_pending = is_pending_receipt_status(&status);

            items.push(EnrollmentReceiptItem {
                discipline_code: code_text,
                discipline_name,
                class_code,
                classroom,
                schedule_code: if schedule_code.is_empty() {
                    None
                } else {
                    Some(schedule_code)
                },
                status,
                is_pending,
            });
        }
    }

    if items.is_empty() {
        let Ok(sel_row) = Selector::parse("table.listagem tbody tr, table.listagem tr") else {
            return ReceiptParseOutcome::Unavailable;
        };
        let Ok(sel_td) = Selector::parse("td") else {
            return ReceiptParseOutcome::Unavailable;
        };

        for row in doc.select(&sel_row) {
            let cells: Vec<String> = row
                .select(&sel_td)
                .map(|td| clean_whitespace(&td.text().collect::<Vec<_>>().join(" ")))
                .collect();
            if cells.len() < 4 {
                continue;
            }
            let Some(cap) = comp_re.captures(&cells[0]) else {
                continue;
            };
            let discipline_code = normalize_code(&cap[1]);
            let discipline_name = cap[2].trim().to_string();
            let class_code = turma_re
                .captures(&cells[1])
                .and_then(|c| c.get(1).map(|m| m.as_str().to_string()))
                .unwrap_or_else(|| cells[1].trim().to_string());
            let classroom = if cells[2].is_empty() {
                None
            } else {
                Some(cells[2].clone())
            };
            let status = cells[3].clone();
            let is_pending = is_pending_receipt_status(&status);

            items.push(EnrollmentReceiptItem {
                discipline_code,
                discipline_name,
                class_code,
                classroom,
                schedule_code: None,
                status,
                is_pending,
            });
        }
    }

    if items.is_empty() && receipt_number.is_none() {
        return ReceiptParseOutcome::Empty;
    }

    ReceiptParseOutcome::Found(EnrollmentReceipt {
        kind,
        semester,
        receipt_number,
        items,
    })
}

pub async fn fetch_enrollment_snapshot(
    matricula: &str,
    senha: &str,
) -> Result<SigaaEnrollmentSnapshot, String> {
    let sigaa = SigaaClient::new();
    let (client, portal_html, _) = sigaa.get_authenticated_portal(matricula, senha).await?;

    let (reg_url, reg_html) =
        post_menu_action(&client, &portal_html, MENU_REGULAR_ENROLLMENT).await?;
    let regular_period =
        parse_enrollment_period_status(EnrollmentFlowKind::Regular, &reg_html, &reg_url);

    let (sum_url, sum_html) =
        post_menu_action(&client, &portal_html, MENU_SUMMER_ENROLLMENT).await?;
    let summer_period =
        parse_enrollment_period_status(EnrollmentFlowKind::Summer, &sum_html, &sum_url);

    let (regular_receipt, regular_receipt_unavailable) =
        match post_menu_action(&client, &portal_html, MENU_REGULAR_RECEIPT).await {
            Ok((_, html)) => match parse_enrollment_receipt(EnrollmentFlowKind::Regular, &html) {
                ReceiptParseOutcome::Found(receipt) => (Some(receipt), false),
                ReceiptParseOutcome::Empty => (None, false),
                ReceiptParseOutcome::Unavailable => (None, true),
            },
            Err(e) => {
                log::warn!("[Enrollment] Falha ao ler comprovante regular: {}", e);
                (None, true)
            }
        };

    let (summer_receipt, summer_receipt_unavailable) =
        match post_menu_action(&client, &portal_html, MENU_SUMMER_RECEIPT).await {
            Ok((_, html)) => match parse_enrollment_receipt(EnrollmentFlowKind::Summer, &html) {
                ReceiptParseOutcome::Found(receipt) => (Some(receipt), false),
                ReceiptParseOutcome::Empty => (None, false),
                ReceiptParseOutcome::Unavailable => (None, true),
            },
            Err(e) => {
                log::warn!("[Enrollment] Falha ao ler comprovante de férias: {}", e);
                (None, true)
            }
        };

    Ok(SigaaEnrollmentSnapshot {
        regular_period,
        summer_period,
        regular_receipt,
        summer_receipt,
        regular_receipt_unavailable,
        summer_receipt_unavailable,
        fetched_at: chrono::Utc::now().to_rfc3339(),
    })
}

pub async fn fetch_enrollment_receipt_html(
    matricula: &str,
    senha: &str,
    kind: EnrollmentFlowKind,
) -> Result<String, String> {
    let sigaa = SigaaClient::new();
    let (client, portal_html, _) = sigaa.get_authenticated_portal(matricula, senha).await?;
    let (final_url, html) =
        post_menu_action(&client, &portal_html, menu_action_for_receipt(kind)).await?;

    if let Some(err) = extract_painel_erros(&html) {
        if SigaaClient::is_enrollment_processing_message(&err) {
            return Err(
                "O SIGAA está processando as matrículas no momento. Aguarde o fim do processamento para baixar o comprovante."
                    .to_string(),
            );
        }
        return Err(err);
    }

    let prepared = match kind {
        EnrollmentFlowKind::Summer => {
            crate::sigaa_documents::prefill_schedule_grid_from_scripts(&html)
        }
        EnrollmentFlowKind::Regular => html,
    };
    let inlined =
        crate::sigaa_documents::inline_sigaa_resources(&client, &prepared, &final_url).await;
    Ok(crate::sigaa_documents::sanitize_and_prepare_print_html(
        &inlined,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_closed_regular_period_error() {
        let html = r#"
            <html><body>
            <div id="painel-erros">
              <ul class="erros">
                <li>Não está no período oficial de matrículas on-line. Período de Matrícula: das 07:00 do dia 27/07/2026 até 29/07/2026</li>
              </ul>
            </div>
            </body></html>
        "#;
        let status = parse_enrollment_period_status(
            EnrollmentFlowKind::Regular,
            html,
            "https://sigaa.unb.br/sigaa/portais/discente/discente.jsf",
        );
        assert!(!status.is_open);
        assert!(status.message.unwrap().contains("27/07/2026"));
    }

    #[test]
    fn parses_open_summer_period_status() {
        let html = r#"
            <html><body>
            <table class="listagem" id="lista-turmas-curriculo">
              <caption>Turmas de Férias Abertas para período 2026.4 (2)</caption>
            </table>
            </body></html>
        "#;
        let period = parse_enrollment_period_status(
            EnrollmentFlowKind::Summer,
            html,
            "https://sigaa.unb.br/sigaa/graduacao/matricula/ferias/turmas_ferias.jsf",
        );
        assert!(period.is_open);
        assert_eq!(period.semester.as_deref(), Some("2026.4"));
    }

    #[test]
    fn parses_regular_receipt_rows() {
        let html = r#"
            <html><body>
              <h2>Comprovante de Solicitação de Matrícula N° 443229</h2>
              <h3>Turmas selecionadas (2026.2)</h3>
              <table class="listagem">
                <tr class="linhaPar">
                  <td>CIC0099 - ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES - 60h</td>
                  <td>Turma 02</td>
                  <td>PJC BT 092</td>
                  <td>DEFERIDA</td>
                </tr>
                <tr class="linhaImpar">
                  <td>ENE0067 - SINAIS E SISTEMAS - 60h</td>
                  <td>Turma 01</td>
                  <td>FT BT-43/15</td>
                  <td>EM PROCESSAMENTO</td>
                </tr>
              </table>
            </body></html>
        "#;
        let ReceiptParseOutcome::Found(receipt) =
            parse_enrollment_receipt(EnrollmentFlowKind::Regular, html)
        else {
            panic!("expected receipt");
        };
        assert_eq!(receipt.receipt_number.as_deref(), Some("443229"));
        assert_eq!(receipt.semester.as_deref(), Some("2026.2"));
        assert_eq!(receipt.items.len(), 2);
        assert!(!receipt.items[0].is_pending);
        assert!(receipt.items[1].is_pending);
    }

    #[test]
    fn parses_real_summer_atestado_matricula_table() {
        let html = r#"
            <html><body>
              <h2>Atestado de Matrícula</h2>
              <table id="identificacao">
                <tr><td>Período Letivo:</td><td>2026.4 (11/01/2027 à 17/02/2027)</td></tr>
              </table>
              <table id="matriculas" cellspacing="0">
                <tr><th>Cód.</th><th>Componentes Curriculares/Docentes</th><th>Turma</th><th>Status</th><th>Horário</th></tr>
                <tr>
                  <td>CIC0099</td>
                  <td><span class="componente">ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES</span> DOCENTE Tipo: DISCIPLINA Local: A definir</td>
                  <td>01</td>
                  <td>EM ESPERA</td>
                  <td>23456M1234</td>
                </tr>
              </table>
            </body></html>
        "#;
        let ReceiptParseOutcome::Found(receipt) =
            parse_enrollment_receipt(EnrollmentFlowKind::Summer, html)
        else {
            panic!("expected receipt");
        };
        assert_eq!(receipt.semester.as_deref(), Some("2026.4"));
        assert_eq!(receipt.items.len(), 1);
        let item = &receipt.items[0];
        assert_eq!(item.discipline_code, "CIC0099");
        assert_eq!(
            item.discipline_name,
            "ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES"
        );
        assert_eq!(item.class_code, "01");
        assert_eq!(item.classroom.as_deref(), Some("A definir"));
        assert_eq!(item.schedule_code.as_deref(), Some("23456M1234"));
        assert_eq!(item.status, "EM ESPERA");
        assert!(item.is_pending);
    }

    #[test]
    fn distinguishes_empty_receipt_from_processing_block() {
        let empty_html = r#"
            <html><body><div id="painel-erros"><ul class="erros">
              <li>O discente selecionado não possui solicitações de matrícula.</li>
            </ul></div></body></html>
        "#;
        assert_eq!(
            parse_enrollment_receipt(EnrollmentFlowKind::Regular, empty_html),
            ReceiptParseOutcome::Empty
        );

        let processing_html = r#"
            <html><body><div id="painel-erros"><ul class="erros">
              <li>Não é possível emitir o comprovante durante o processamento das matrículas.</li>
            </ul></div></body></html>
        "#;
        assert_eq!(
            parse_enrollment_receipt(EnrollmentFlowKind::Regular, processing_html),
            ReceiptParseOutcome::Unavailable
        );
    }
}
