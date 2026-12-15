use tauri::AppHandle;

/// Converte HTML sanitizado (com CSS e imagens embutidos) em PDF A4 retrato em base64,
/// 100% via WebView nativa do sistema operacional, sem diálogo de impressão e sem navegadores externos.
///
/// - **Android**: `android.webkit.WebView` offscreen + `PrintDocumentAdapter` via `tauri-plugin-share`.
/// - **macOS**: `WebviewWindow` oculta do Tauri + `WKWebView::printOperationWithPrintInfo` (`NSPrintSaveJob`).
/// - **Windows**: `WebviewWindow` oculta do Tauri + `ICoreWebView2_7::PrintToPdf` (WebView2).
/// - **Linux**: `WebviewWindow` oculta do Tauri + `webkit2gtk::PrintOperation` (`WebKitGTK`).
pub async fn render_html_to_pdf(app: &AppHandle, html: String) -> Result<String, String> {
    if html.trim().is_empty() {
        return Err("HTML do relatório está vazio.".to_string());
    }

    #[cfg(target_os = "android")]
    {
        use tauri_plugin_share::ShareExt;
        let app_handle = app.clone();
        tokio::task::spawn_blocking(move || {
            app_handle
                .share()
                .render_html_to_pdf(html)
                .map_err(|e| format!("Falha ao gerar PDF no Android: {e}"))
        })
        .await
        .map_err(|e| format!("Falha interna ao aguardar geração de PDF: {e}"))?
    }

    #[cfg(target_os = "macos")]
    {
        render_html_to_pdf_macos(app, html).await
    }

    #[cfg(target_os = "windows")]
    {
        render_html_to_pdf_windows(app, html).await
    }

    #[cfg(target_os = "linux")]
    {
        render_html_to_pdf_linux(app, html).await
    }

    #[cfg(not(any(
        target_os = "android",
        target_os = "macos",
        target_os = "windows",
        target_os = "linux"
    )))]
    {
        let _ = app;
        Err("Geração de PDF a partir de HTML não suportada nesta plataforma.".to_string())
    }
}

#[cfg(any(target_os = "windows", target_os = "linux"))]
fn create_temp_pdf_dir() -> Result<(std::path::PathBuf, std::path::PathBuf), String> {
    use std::time::{SystemTime, UNIX_EPOCH};
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let work_dir =
        std::env::temp_dir().join(format!("sarue-html-pdf-{}-{nonce}", std::process::id()));
    std::fs::create_dir_all(&work_dir)
        .map_err(|e| format!("Falha ao preparar diretório temporário de PDF: {e}"))?;
    let output_pdf = work_dir.join("report.pdf");
    Ok((work_dir, output_pdf))
}

#[cfg(any(target_os = "windows", target_os = "linux"))]
struct TempDirGuard(std::path::PathBuf);

#[cfg(any(target_os = "windows", target_os = "linux"))]
impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[cfg(any(target_os = "windows", target_os = "linux"))]
fn read_and_encode_pdf(output_pdf: &std::path::Path) -> Result<String, String> {
    use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};

    let bytes = std::fs::read(output_pdf)
        .map_err(|e| format!("Falha ao ler PDF gerado pela WebView: {e}"))?;
    if bytes.len() < 16 || &bytes[..5] != b"%PDF-" {
        return Err("O arquivo gerado pela WebView não é um PDF válido.".to_string());
    }
    Ok(BASE64.encode(&bytes))
}

#[cfg(target_os = "macos")]
async fn render_html_to_pdf_macos(app: &AppHandle, html: String) -> Result<String, String> {
    use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
    use block2::RcBlock;
    use objc2_foundation::{NSData, NSError, NSString};
    use objc2_web_kit::WKWebView;
    use std::sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    };
    use std::time::{Duration, SystemTime, UNIX_EPOCH};
    use tauri::{webview::PageLoadEvent, WebviewUrl, WebviewWindowBuilder};

    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let label = format!("sarue-pdf-render-{nonce}");

    let html_loading = Arc::new(AtomicBool::new(false));
    let html_loading_cb = html_loading.clone();

    let (load_tx, load_rx) = tokio::sync::oneshot::channel::<()>();
    let load_tx = Arc::new(Mutex::new(Some(load_tx)));
    let load_tx_cb = load_tx.clone();

    let blank_url: tauri::Url = "about:blank"
        .parse()
        .map_err(|e| format!("URL interna inválida: {e}"))?;

    let window = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(blank_url))
        .visible(false)
        .decorations(false)
        .skip_taskbar(true)
        .inner_size(794.0, 1123.0)
        .on_page_load(move |_wv, payload| {
            if matches!(payload.event(), PageLoadEvent::Finished)
                && html_loading_cb.load(Ordering::SeqCst)
            {
                if let Ok(mut slot) = load_tx_cb.lock() {
                    if let Some(tx) = slot.take() {
                        let _ = tx.send(());
                    }
                }
            }
        })
        .build()
        .map_err(|e| format!("Falha ao inicializar WebView oculta para PDF: {e}"))?;

    struct WindowGuard(tauri::WebviewWindow);
    impl Drop for WindowGuard {
        fn drop(&mut self) {
            let _ = self.0.destroy();
        }
    }
    let window_guard = WindowGuard(window.clone());

    // Carrega o HTML sanitizado diretamente no WKWebView
    let html_for_load = html;
    let html_loading_set = html_loading.clone();
    window
        .with_webview(move |platform_wv| unsafe {
            let wk: &WKWebView = &*(platform_wv.inner() as *const WKWebView);
            html_loading_set.store(true, Ordering::SeqCst);
            let ns_html = NSString::from_str(&html_for_load);
            let _ = wk.loadHTMLString_baseURL(&ns_html, None);
        })
        .map_err(|e| format!("Falha ao carregar HTML na WebView: {e}"))?;

    // Aguarda o término do carregamento da página HTML (com timeout)
    let _ = tokio::time::timeout(Duration::from_secs(12), load_rx).await;
    // Breve respiro para layout final de tabelas e imagens inline
    tokio::time::sleep(Duration::from_millis(100)).await;

    // Gera o PDF em memória via API assíncrona oficial WKWebView.createPDFWithConfiguration
    let (pdf_tx, pdf_rx) = tokio::sync::oneshot::channel::<Result<Vec<u8>, String>>();
    let pdf_tx = Arc::new(Mutex::new(Some(pdf_tx)));

    window
        .with_webview(move |platform_wv| unsafe {
            let wk: &WKWebView = &*(platform_wv.inner() as *const WKWebView);
            let tx_cb = pdf_tx.clone();
            let handler = RcBlock::new(move |data_ptr: *mut NSData, err_ptr: *mut NSError| {
                let res = if !err_ptr.is_null() {
                    let err = &*err_ptr;
                    Err(format!(
                        "Falha ao gerar PDF na WebView do macOS: {}",
                        err.localizedDescription()
                    ))
                } else if data_ptr.is_null() {
                    Err("A WebView do macOS retornou dados vazios ao gerar o PDF.".to_string())
                } else {
                    let data = &*data_ptr;
                    Ok(data.to_vec())
                };
                if let Ok(mut slot) = tx_cb.lock() {
                    if let Some(tx) = slot.take() {
                        let _ = tx.send(res);
                    }
                }
            });
            wk.createPDFWithConfiguration_completionHandler(None, &handler);
        })
        .map_err(|e| format!("Falha ao acionar geração de PDF na WebView: {e}"))?;

    let bytes = tokio::time::timeout(Duration::from_secs(15), pdf_rx)
        .await
        .map_err(|_| "Tempo limite excedido ao gerar o PDF na WebView do macOS.".to_string())?
        .map_err(|_| "Canal de geração de PDF encerrado inesperadamente.".to_string())??;

    drop(window_guard);

    if bytes.len() < 16 || &bytes[..5] != b"%PDF-" {
        return Err("O arquivo gerado pela WebView não é um PDF válido.".to_string());
    }
    Ok(BASE64.encode(&bytes))
}

#[cfg(target_os = "windows")]
async fn render_html_to_pdf_windows(app: &AppHandle, html: String) -> Result<String, String> {
    use std::sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    };
    use std::time::{Duration, SystemTime, UNIX_EPOCH};
    use tauri::{webview::PageLoadEvent, WebviewUrl, WebviewWindowBuilder};
    use webview2_com::{
        Microsoft::Web::WebView2::Win32::{ICoreWebView2Environment6, ICoreWebView2_7},
        PrintToPdfCompletedHandler,
    };
    use windows::core::{Interface, HSTRING, PCWSTR};

    let (work_dir, output_pdf) = create_temp_pdf_dir()?;
    let _temp_guard = TempDirGuard(work_dir);

    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let label = format!("sarue-pdf-render-{nonce}");

    let html_loading = Arc::new(AtomicBool::new(false));
    let html_loading_cb = html_loading.clone();

    let (load_tx, load_rx) = tokio::sync::oneshot::channel::<()>();
    let load_tx = Arc::new(Mutex::new(Some(load_tx)));
    let load_tx_cb = load_tx.clone();

    let blank_url: tauri::Url = "about:blank"
        .parse()
        .map_err(|e| format!("URL interna inválida: {e}"))?;

    let window = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(blank_url))
        .visible(false)
        .decorations(false)
        .skip_taskbar(true)
        .inner_size(794.0, 1123.0)
        .on_page_load(move |_wv, payload| {
            if matches!(payload.event(), PageLoadEvent::Finished)
                && html_loading_cb.load(Ordering::SeqCst)
            {
                if let Ok(mut slot) = load_tx_cb.lock() {
                    if let Some(tx) = slot.take() {
                        let _ = tx.send(());
                    }
                }
            }
        })
        .build()
        .map_err(|e| format!("Falha ao inicializar WebView2 oculta para PDF: {e}"))?;

    struct WindowGuard(tauri::WebviewWindow);
    impl Drop for WindowGuard {
        fn drop(&mut self) {
            let _ = self.0.destroy();
        }
    }
    let window_guard = WindowGuard(window.clone());

    let html_loading_set = html_loading.clone();
    window
        .with_webview(move |platform_wv| unsafe {
            if let Ok(core) = platform_wv.controller().CoreWebView2() {
                html_loading_set.store(true, Ordering::SeqCst);
                let wide = HSTRING::from(&html);
                let _ = core.NavigateToString(PCWSTR(wide.as_ptr()));
            }
        })
        .map_err(|e| format!("Falha ao carregar HTML na WebView2: {e}"))?;

    let _ = tokio::time::timeout(Duration::from_secs(12), load_rx).await;
    tokio::time::sleep(Duration::from_millis(120)).await;

    let (print_tx, print_rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
    let print_tx = Arc::new(Mutex::new(Some(print_tx)));
    let output_pdf_str = output_pdf.to_string_lossy().to_string();

    window
        .with_webview(move |platform_wv| unsafe {
            let core = match platform_wv.controller().CoreWebView2() {
                Ok(c) => c,
                Err(e) => {
                    if let Ok(mut slot) = print_tx.lock() {
                        if let Some(tx) = slot.take() {
                            let _ = tx.send(Err(format!("Falha ao acessar CoreWebView2: {e}")));
                        }
                    }
                    return;
                }
            };

            let core7: ICoreWebView2_7 = match core.cast() {
                Ok(c) => c,
                Err(e) => {
                    if let Ok(mut slot) = print_tx.lock() {
                        if let Some(tx) = slot.take() {
                            let _ = tx.send(Err(format!(
                                "Versão do WebView2 sem suporte a PrintToPdf: {e}"
                            )));
                        }
                    }
                    return;
                }
            };

            let print_settings = platform_wv
                .environment()
                .cast::<ICoreWebView2Environment6>()
                .ok()
                .and_then(|env6| env6.CreatePrintSettings().ok());

            if let Some(ref settings) = print_settings {
                // A4 retrato em polegadas (8.27 x 11.69) + margens de ~0.39in (10mm)
                let _ = settings.SetPageWidth(8.27);
                let _ = settings.SetPageHeight(11.69);
                let _ = settings.SetMarginTop(0.39);
                let _ = settings.SetMarginBottom(0.39);
                let _ = settings.SetMarginLeft(0.39);
                let _ = settings.SetMarginRight(0.39);
                let _ = settings.SetShouldPrintHeaderAndFooter(false);
                let _ = settings.SetShouldPrintBackgrounds(true);
            }

            let tx_done = print_tx.clone();
            let handler = PrintToPdfCompletedHandler::create(Box::new(move |err_code, ok| {
                let res = match err_code {
                    Ok(()) if ok => Ok(()),
                    Ok(()) => Err("WebView2 não confirmou a gravação do PDF.".to_string()),
                    Err(e) => Err(format!("Erro no PrintToPdf do WebView2: {e}")),
                };
                if let Ok(mut slot) = tx_done.lock() {
                    if let Some(tx) = slot.take() {
                        let _ = tx.send(res);
                    }
                }
                Ok(())
            }));

            let wide_path = HSTRING::from(&output_pdf_str);
            if let Err(e) = core7.PrintToPdf(
                PCWSTR(wide_path.as_ptr()),
                print_settings.as_ref(),
                &handler,
            ) {
                if let Ok(mut slot) = print_tx.lock() {
                    if let Some(tx) = slot.take() {
                        let _ = tx.send(Err(format!("Falha ao iniciar PrintToPdf: {e}")));
                    }
                }
            }
        })
        .map_err(|e| format!("Falha ao acionar impressão na WebView2: {e}"))?;

    let print_result = tokio::time::timeout(Duration::from_secs(15), print_rx)
        .await
        .map_err(|_| "Tempo limite excedido ao gerar o PDF na WebView2.".to_string())?
        .map_err(|_| "Canal de geração de PDF encerrado inesperadamente.".to_string())?;
    print_result?;

    drop(window_guard);
    read_and_encode_pdf(&output_pdf)
}

#[cfg(target_os = "linux")]
async fn render_html_to_pdf_linux(app: &AppHandle, html: String) -> Result<String, String> {
    use gtk::prelude::*;
    use std::sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    };
    use std::time::{Duration, SystemTime, UNIX_EPOCH};
    use tauri::{webview::PageLoadEvent, WebviewUrl, WebviewWindowBuilder};
    use webkit2gtk::{PrintOperation, PrintOperationExt, WebViewExt};

    let (work_dir, output_pdf) = create_temp_pdf_dir()?;
    let _temp_guard = TempDirGuard(work_dir);

    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let label = format!("sarue-pdf-render-{nonce}");

    let html_loading = Arc::new(AtomicBool::new(false));
    let html_loading_cb = html_loading.clone();

    let (load_tx, load_rx) = tokio::sync::oneshot::channel::<()>();
    let load_tx = Arc::new(Mutex::new(Some(load_tx)));
    let load_tx_cb = load_tx.clone();

    let blank_url: tauri::Url = "about:blank"
        .parse()
        .map_err(|e| format!("URL interna inválida: {e}"))?;

    let window = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(blank_url))
        .visible(false)
        .decorations(false)
        .skip_taskbar(true)
        .inner_size(794.0, 1123.0)
        .on_page_load(move |_wv, payload| {
            if matches!(payload.event(), PageLoadEvent::Finished)
                && html_loading_cb.load(Ordering::SeqCst)
            {
                if let Ok(mut slot) = load_tx_cb.lock() {
                    if let Some(tx) = slot.take() {
                        let _ = tx.send(());
                    }
                }
            }
        })
        .build()
        .map_err(|e| format!("Falha ao inicializar WebKitGTK oculto para PDF: {e}"))?;

    struct WindowGuard(tauri::WebviewWindow);
    impl Drop for WindowGuard {
        fn drop(&mut self) {
            let _ = self.0.destroy();
        }
    }
    let window_guard = WindowGuard(window.clone());

    let html_loading_set = html_loading.clone();
    window
        .with_webview(move |platform_wv| {
            html_loading_set.store(true, Ordering::SeqCst);
            platform_wv.inner().load_html(&html, None);
        })
        .map_err(|e| format!("Falha ao carregar HTML no WebKitGTK: {e}"))?;

    let _ = tokio::time::timeout(Duration::from_secs(12), load_rx).await;
    tokio::time::sleep(Duration::from_millis(120)).await;

    let (print_tx, print_rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
    let print_tx = Arc::new(Mutex::new(Some(print_tx)));
    let output_uri = format!("file://{}", output_pdf.to_string_lossy());

    window
        .with_webview(move |platform_wv| {
            let op = PrintOperation::new(&platform_wv.inner());
            let settings = gtk::PrintSettings::new();
            settings.set_printer("Print to File");
            settings.set("output-file-format", Some("pdf"));
            settings.set("output-uri", Some(&output_uri));
            let page_setup = gtk::PageSetup::new();
            page_setup.set_paper_size(&gtk::PaperSize::new(Some("iso_a4")));
            op.set_print_settings(&settings);
            op.set_page_setup(&page_setup);

            let tx_ok = print_tx.clone();
            op.connect_finished(move |_| {
                if let Ok(mut slot) = tx_ok.lock() {
                    if let Some(tx) = slot.take() {
                        let _ = tx.send(Ok(()));
                    }
                }
            });

            let tx_err = print_tx.clone();
            op.connect_failed(move |_, err| {
                if let Ok(mut slot) = tx_err.lock() {
                    if let Some(tx) = slot.take() {
                        let _ = tx.send(Err(format!("Erro ao imprimir no WebKitGTK: {err}")));
                    }
                }
            });

            op.print();
        })
        .map_err(|e| format!("Falha ao acionar impressão no WebKitGTK: {e}"))?;

    let print_result = tokio::time::timeout(Duration::from_secs(15), print_rx)
        .await
        .map_err(|_| "Tempo limite excedido ao gerar o PDF no WebKitGTK.".to_string())?
        .map_err(|_| "Canal de geração de PDF encerrado inesperadamente.".to_string())?;
    print_result?;

    drop(window_guard);
    read_and_encode_pdf(&output_pdf)
}
