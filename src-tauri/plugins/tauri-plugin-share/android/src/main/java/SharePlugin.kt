package br.unb.sarue.share

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.print.PdfPrint
import android.print.PrintAttributes
import android.util.Base64
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.content.FileProvider
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

@InvokeArg
class ShareImageArgs {
  lateinit var base64Png: String
  var filename: String = "grade-unb.png"
  var title: String? = null
}

@InvokeArg
class ShareTextFileArgs {
  lateinit var content: String
  var filename: String = "sarue-backup.json"
  var mimeType: String = "application/json"
  var title: String? = null
}

@InvokeArg
class SharePdfFileArgs {
  lateinit var base64Pdf: String
  var filename: String = "documento.pdf"
  var title: String? = null
}

@InvokeArg
class RenderStudentCardArgs {
  lateinit var pdfBase64: String
}

@InvokeArg
class SavePdfFileArgs {
  lateinit var base64Pdf: String
  var filename: String = "documento.pdf"
  var title: String? = null
}

@InvokeArg
class RenderHtmlToPdfArgs {
  lateinit var html: String
}

@InvokeArg
class OpenContentUriArgs {
  lateinit var uri: String
  var mimeType: String? = null
}

@TauriPlugin
class SharePlugin(private val activity: Activity) : Plugin(activity) {
  @Command
  fun renderStudentCardPdf(invoke: Invoke) {
    val args = try {
      invoke.parseArgs(RenderStudentCardArgs::class.java)
    } catch (ex: Exception) {
      invoke.reject(ex.message ?: "Argumentos inválidos para renderStudentCardPdf")
      return
    }

    Thread {
      var tempPdf: File? = null
      var pfd: ParcelFileDescriptor? = null
      var renderer: PdfRenderer? = null
      var page: PdfRenderer.Page? = null
      var fullBitmap: Bitmap? = null
      var croppedBitmap: Bitmap? = null

      try {
        if (args.pdfBase64.length > 10_000_000) {
          invoke.reject("PDF excede o limite máximo de 10 MB")
          return@Thread
        }
        val cleanBase64 = args.pdfBase64
          .substringAfter("base64,", args.pdfBase64)
          .trim()
        val pdfBytes = Base64.decode(cleanBase64, Base64.DEFAULT)

        val cacheDir = File(activity.cacheDir, "pdf_render").apply { mkdirs() }
        tempPdf = File.createTempFile("student_card_", ".pdf", cacheDir)
        tempPdf.writeBytes(pdfBytes)

        pfd = ParcelFileDescriptor.open(tempPdf, ParcelFileDescriptor.MODE_READ_ONLY)
        renderer = PdfRenderer(pfd)
        if (renderer.pageCount <= 0) {
          invoke.reject("PDF da carteirinha não possui páginas")
          return@Thread
        }

        page = renderer.openPage(0)
        val scale = 2.5f
        val width = min(2400, max(1, (page.width * scale).roundToInt()))
        val height = min(2400, max(1, (page.height * scale).roundToInt()))

        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        fullBitmap = bitmap
        val canvas = Canvas(bitmap)
        canvas.drawColor(Color.WHITE)
        page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)

        val fullPageDataUrl = bitmapToDataUrl(bitmap)
        croppedBitmap = cropNonWhiteRegion(bitmap)
        val croppedDataUrl = if (croppedBitmap != null && croppedBitmap !== bitmap) {
          bitmapToDataUrl(croppedBitmap!!)
        } else {
          fullPageDataUrl
        }

        val ret = JSObject()
        ret.put("croppedDataUrl", croppedDataUrl)
        ret.put("fullPageDataUrl", fullPageDataUrl)
        invoke.resolve(ret)
      } catch (ex: Exception) {
        invoke.reject(ex.message ?: "Falha ao renderizar PDF da carteirinha nativamente")
      } finally {
        try { page?.close() } catch (_: Exception) {}
        try { renderer?.close() } catch (_: Exception) {}
        try { pfd?.close() } catch (_: Exception) {}
        try {
          if (croppedBitmap != null && croppedBitmap !== fullBitmap) {
            croppedBitmap?.recycle()
          }
          fullBitmap?.recycle()
        } catch (_: Exception) {}
        try { tempPdf?.delete() } catch (_: Exception) {}
      }
    }.start()
  }

  private fun bitmapToDataUrl(bitmap: Bitmap): String {
    val out = ByteArrayOutputStream()
    bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
    val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    return "data:image/png;base64,$b64"
  }

  private fun cropNonWhiteRegion(src: Bitmap): Bitmap {
    val w = src.width
    val h = src.height
    if (w <= 0 || h <= 0) return src

    val pixels = IntArray(w * h)
    src.getPixels(pixels, 0, w, 0, 0, w, h)

    var minX = w
    var minY = h
    var maxX = 0
    var maxY = 0
    var found = false

    for (y in 0 until h) {
      val rowOffset = y * w
      for (x in 0 until w) {
        val c = pixels[rowOffset + x]
        val a = (c ushr 24) and 0xFF
        val r = (c ushr 16) and 0xFF
        val g = (c ushr 8) and 0xFF
        val b = c and 0xFF
        if (a > 16 && (r < 245 || g < 245 || b < 245)) {
          if (x < minX) minX = x
          if (y < minY) minY = y
          if (x > maxX) maxX = x
          if (y > maxY) maxY = y
          found = true
        }
      }
    }

    if (!found) return src

    val pad = (min(w, h) * 0.035f).roundToInt()
    val cropX = max(0, minX - pad)
    val cropY = max(0, minY - pad)
    val cropW = min(w - cropX, maxX - minX + pad * 2)
    val cropH = min(h - cropY, maxY - minY + pad * 2)

    if (cropW < 50 || cropH < 50) return src
    return Bitmap.createBitmap(src, cropX, cropY, cropW, cropH)
  }
  @Command
  fun isPlayStoreInstall(invoke: Invoke) {
    try {
      val pm = activity.packageManager
      val pkg = activity.packageName
      val installer = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
        pm.getInstallSourceInfo(pkg).installingPackageName
      } else {
        @Suppress("DEPRECATION")
        pm.getInstallerPackageName(pkg)
      }
      val ret = JSObject()
      ret.put("isPlayStore", installer == "com.android.vending")
      invoke.resolve(ret)
    } catch (_: Exception) {
      val ret = JSObject()
      ret.put("isPlayStore", false)
      invoke.resolve(ret)
    }
  }

  @Command
  fun shareImage(invoke: Invoke) {
    val args = try {
      invoke.parseArgs(ShareImageArgs::class.java)
    } catch (ex: Exception) {
      invoke.reject(ex.message ?: "Argumentos inválidos para shareImage")
      return
    }

    try {
      val cleanBase64 = args.base64Png.substringAfter("base64,", args.base64Png)
      val imageBytes = Base64.decode(cleanBase64, Base64.DEFAULT)

      val sanitizedName = args.filename
        .substringAfterLast('/')
        .substringAfterLast('\\')
        .replace(Regex("[^a-zA-Z0-9._-]"), "_")
        .ifBlank { "grade-unb.png" }

      val shareDir = File(activity.cacheDir, "shared_images").apply { mkdirs() }
      val imageFile = File(shareDir, sanitizedName)
      imageFile.writeBytes(imageBytes)

      val uri = FileProvider.getUriForFile(
        activity,
        "${activity.packageName}.fileprovider",
        imageFile
      )

      val shareTitle = args.title ?: "Compartilhar imagem"
      val sendIntent = Intent(Intent.ACTION_SEND).apply {
        type = "image/png"
        putExtra(Intent.EXTRA_STREAM, uri)
        putExtra(Intent.EXTRA_SUBJECT, shareTitle)
        clipData = ClipData.newRawUri("", uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }

      val chooserIntent = Intent.createChooser(sendIntent, shareTitle)
      activity.runOnUiThread {
        try {
          activity.startActivity(chooserIntent)
          invoke.resolve()
        } catch (ex: Exception) {
          invoke.reject(ex.message ?: "Não foi possível abrir o seletor de compartilhamento")
        }
      }
    } catch (ex: Exception) {
      invoke.reject(ex.message ?: "Falha ao preparar imagem para compartilhamento")
    }
  }

  @Command
  fun shareTextFile(invoke: Invoke) {
    val args = try {
      invoke.parseArgs(ShareTextFileArgs::class.java)
    } catch (ex: Exception) {
      invoke.reject(ex.message ?: "Argumentos inválidos para shareTextFile")
      return
    }

    try {
      val sanitizedName = args.filename
        .substringAfterLast('/')
        .substringAfterLast('\\')
        .replace(Regex("[^a-zA-Z0-9._-]"), "_")
        .ifBlank { "sarue-backup.json" }

      val shareDir = File(activity.cacheDir, "shared_files").apply { mkdirs() }
      // Limpa exportações anteriores antes de gravar a nova (nunca após startActivity,
      // pois o app receptor lê a URI de forma assíncrona).
      shareDir.listFiles()?.forEach { old ->
        try { old.delete() } catch (_: Exception) {}
      }
      val targetFile = File(shareDir, sanitizedName)
      targetFile.writeText(args.content, Charsets.UTF_8)

      val uri = FileProvider.getUriForFile(
        activity,
        "${activity.packageName}.fileprovider",
        targetFile
      )

      val shareTitle = args.title ?: "Exportar backup"
      val mime = args.mimeType.ifBlank { "application/json" }
      val sendIntent = Intent(Intent.ACTION_SEND).apply {
        type = mime
        putExtra(Intent.EXTRA_STREAM, uri)
        putExtra(Intent.EXTRA_SUBJECT, shareTitle)
        clipData = ClipData.newRawUri("", uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }

      val chooserIntent = Intent.createChooser(sendIntent, shareTitle)
      activity.runOnUiThread {
        try {
          activity.startActivity(chooserIntent)
          invoke.resolve()
        } catch (ex: Exception) {
          invoke.reject(ex.message ?: "Não foi possível abrir o seletor de compartilhamento")
        }
      }
    } catch (ex: Exception) {
      invoke.reject(ex.message ?: "Falha ao preparar arquivo para compartilhamento")
    }
  }

  /**
   * Salva o PDF diretamente na pasta Downloads (MediaStore), sem share sheet.
   * Sem permissão extra no Android 10+ (API 29+). Em versões anteriores rejeita
   * para o chamador cair no fluxo de compartilhamento.
   */
  @Command
  fun savePdfFile(invoke: Invoke) {
    val args = try {
      invoke.parseArgs(SavePdfFileArgs::class.java)
    } catch (ex: Exception) {
      invoke.reject(ex.message ?: "Argumentos inválidos para savePdfFile")
      return
    }

    Thread {
      var uri: android.net.Uri? = null
      try {
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.Q) {
          invoke.reject("Salvamento direto requer Android 10 ou superior")
          return@Thread
        }
        val cleanBase64 = args.base64Pdf.substringAfter("base64,", args.base64Pdf)
        val pdfBytes = Base64.decode(cleanBase64, Base64.DEFAULT)

        val sanitizedName = args.filename
          .substringAfterLast('/')
          .substringAfterLast('\\')
          .replace(Regex("[^a-zA-Z0-9._-]"), "_")
          .ifBlank { "documento.pdf" }

        val values = android.content.ContentValues().apply {
          put(android.provider.MediaStore.Downloads.DISPLAY_NAME, sanitizedName)
          put(android.provider.MediaStore.Downloads.MIME_TYPE, "application/pdf")
          put(
            android.provider.MediaStore.Downloads.RELATIVE_PATH,
            android.os.Environment.DIRECTORY_DOWNLOADS
          )
        }
        val resolver = activity.contentResolver
        uri = resolver.insert(
          android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI,
          values
        ) ?: throw IllegalStateException("Não foi possível criar o arquivo em Downloads")
        resolver.openOutputStream(uri)?.use { it.write(pdfBytes) }
          ?: throw IllegalStateException("Não foi possível escrever o arquivo em Downloads")

        val ret = JSObject()
        ret.put("outcome", "saved")
        ret.put("path", "Download/$sanitizedName")
        ret.put("uri", uri.toString())
        invoke.resolve(ret)
      } catch (ex: Exception) {
        try { uri?.let { activity.contentResolver.delete(it, null, null) } } catch (_: Exception) {}
        invoke.reject(ex.message ?: "Falha ao salvar PDF em Downloads")
      }
    }.start()
  }

  @Command
  fun openContentUri(invoke: Invoke) {
    val args = try {
      invoke.parseArgs(OpenContentUriArgs::class.java)
    } catch (ex: Exception) {
      invoke.reject(ex.message ?: "Argumentos inválidos para openContentUri")
      return
    }

    if (!args.uri.startsWith("content://")) {
      invoke.reject("URI inválida para abertura de arquivo.")
      return
    }

    val intent = Intent(Intent.ACTION_VIEW).apply {
      setDataAndType(android.net.Uri.parse(args.uri), args.mimeType ?: "application/pdf")
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }

    activity.runOnUiThread {
      try {
        activity.startActivity(intent)
        invoke.resolve(JSObject())
      } catch (_: android.content.ActivityNotFoundException) {
        invoke.reject("Nenhum aplicativo encontrado para abrir este arquivo.")
      } catch (ex: Exception) {
        invoke.reject(ex.message ?: "Não foi possível abrir o arquivo.")
      }
    }
  }

  @Command
  fun sharePdfFile(invoke: Invoke) {
    val args = try {
      invoke.parseArgs(SharePdfFileArgs::class.java)
    } catch (ex: Exception) {
      invoke.reject(ex.message ?: "Argumentos inválidos para sharePdfFile")
      return
    }

    try {
      val cleanBase64 = args.base64Pdf.substringAfter("base64,", args.base64Pdf)
      val pdfBytes = Base64.decode(cleanBase64, Base64.DEFAULT)

      val sanitizedName = args.filename
        .substringAfterLast('/')
        .substringAfterLast('\\')
        .replace(Regex("[^a-zA-Z0-9._-]"), "_")
        .ifBlank { "documento.pdf" }

      val shareDir = File(activity.cacheDir, "shared_files").apply { mkdirs() }
      shareDir.listFiles()?.forEach { old ->
        try { old.delete() } catch (_: Exception) {}
      }
      val targetFile = File(shareDir, sanitizedName)
      targetFile.writeBytes(pdfBytes)

      val uri = FileProvider.getUriForFile(
        activity,
        "${activity.packageName}.fileprovider",
        targetFile
      )

      val shareTitle = args.title ?: "Compartilhar documento"
      val sendIntent = Intent(Intent.ACTION_SEND).apply {
        type = "application/pdf"
        putExtra(Intent.EXTRA_STREAM, uri)
        putExtra(Intent.EXTRA_SUBJECT, shareTitle)
        clipData = ClipData.newRawUri("", uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }

      val chooserIntent = Intent.createChooser(sendIntent, shareTitle)
      activity.runOnUiThread {
        try {
          activity.startActivity(chooserIntent)
          invoke.resolve()
        } catch (ex: Exception) {
          invoke.reject(ex.message ?: "Não foi possível abrir o seletor de compartilhamento")
        }
      }
    } catch (ex: Exception) {
      invoke.reject(ex.message ?: "Falha ao preparar PDF para compartilhamento")
    }
  }

  @Command
  fun renderHtmlToPdf(invoke: Invoke) {
    val args = try {
      invoke.parseArgs(RenderHtmlToPdfArgs::class.java)
    } catch (ex: Exception) {
      invoke.reject(ex.message ?: "Argumentos inválidos para renderHtmlToPdf")
      return
    }

    if (args.html.isBlank()) {
      invoke.reject("HTML do relatório está vazio")
      return
    }
    if (args.html.length > 8_000_000) {
      invoke.reject("HTML do relatório excede o limite máximo permitido")
      return
    }

    val mainHandler = Handler(Looper.getMainLooper())
    val finished = AtomicBoolean(false)

    activity.runOnUiThread {
      var webView: WebView? = null
      var tempPdf: File? = null
      var timeoutRunnable: Runnable? = null

      fun cleanup() {
        timeoutRunnable?.let { mainHandler.removeCallbacks(it) }
        timeoutRunnable = null
        val wv = webView
        webView = null
        if (wv != null) {
          try {
            wv.stopLoading()
            wv.webViewClient = WebViewClient()
            wv.destroy()
          } catch (_: Exception) {
          }
        }
        val file = tempPdf
        tempPdf = null
        if (file != null) {
          try {
            file.delete()
          } catch (_: Exception) {
          }
        }
      }

      fun finishError(message: String) {
        if (!finished.compareAndSet(false, true)) return
        cleanup()
        invoke.reject(message)
      }

      val timer = Runnable {
        finishError("Tempo limite excedido ao converter o relatório em PDF.")
      }
      timeoutRunnable = timer
      mainHandler.postDelayed(timer, 15_000L)

      try {
        val cacheDir = File(activity.cacheDir, "html_pdf").apply { mkdirs() }
        tempPdf = File.createTempFile("sigaa_report_", ".pdf", cacheDir)
        val outFile = tempPdf!!

        val wv = WebView(activity).apply {
          settings.javaScriptEnabled = false
          settings.blockNetworkLoads = true
          settings.allowFileAccess = false
          settings.allowContentAccess = false
          settings.loadsImagesAutomatically = true
          settings.useWideViewPort = false
          settings.loadWithOverviewMode = false
        }
        webView = wv

        wv.webViewClient = object : WebViewClient() {
          override fun shouldOverrideUrlLoading(
            view: WebView?,
            request: WebResourceRequest?,
          ): Boolean = true

          override fun onPageFinished(view: WebView?, url: String?) {
            if (finished.get() || view == null) return
            val attrs = PrintAttributes.Builder()
              .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
              .setResolution(PrintAttributes.Resolution("pdf", "pdf", 300, 300))
              .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
              .build()

            val adapter = view.createPrintDocumentAdapter("sigaa-report")
            PdfPrint(attrs).print(
              adapter,
              outFile,
              object : PdfPrint.Callback {
                override fun onSuccess(file: File) {
                  if (!finished.compareAndSet(false, true)) return
                  try {
                    val bytes = file.readBytes()
                    val isPdf = bytes.size >= 5 &&
                      bytes[0] == '%'.code.toByte() &&
                      bytes[1] == 'P'.code.toByte() &&
                      bytes[2] == 'D'.code.toByte() &&
                      bytes[3] == 'F'.code.toByte() &&
                      bytes[4] == '-'.code.toByte()
                    if (!isPdf) {
                      cleanup()
                      invoke.reject("Arquivo gerado pela WebView não é um PDF válido.")
                      return
                    }
                    val pdfBase64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
                    cleanup()
                    val ret = JSObject()
                    ret.put("pdfBase64", pdfBase64)
                    invoke.resolve(ret)
                  } catch (ex: Exception) {
                    cleanup()
                    invoke.reject(ex.message ?: "Falha ao ler PDF gerado")
                  }
                }

                override fun onFailure(message: String) {
                  finishError(message)
                }
              },
            )
          }
        }

        wv.loadDataWithBaseURL("about:blank", args.html, "text/html", "UTF-8", null)
      } catch (ex: Exception) {
        finishError(ex.message ?: "Falha ao inicializar WebView para geração de PDF")
      }
    }
  }
}
