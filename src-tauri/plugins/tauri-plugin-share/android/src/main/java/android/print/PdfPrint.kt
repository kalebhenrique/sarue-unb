package android.print

import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import java.io.File

/**
 * Helper no pacote `android.print` para invocar os callbacks package-private
 * de `PrintDocumentAdapter` (`LayoutResultCallback` / `WriteResultCallback`)
 * e gravar um PDF diretamente em arquivo sem abrir o diálogo nativo do PrintManager.
 */
class PdfPrint(private val printAttributes: PrintAttributes) {
  interface Callback {
    fun onSuccess(file: File)
    fun onFailure(message: String)
  }

  fun print(
    printAdapter: PrintDocumentAdapter,
    outputFile: File,
    callback: Callback,
  ) {
    printAdapter.onStart()
    printAdapter.onLayout(
      null,
      printAttributes,
      CancellationSignal(),
      object : PrintDocumentAdapter.LayoutResultCallback() {
        override fun onLayoutFinished(info: PrintDocumentInfo?, changed: Boolean) {
          val pfd = try {
            outputFile.parentFile?.mkdirs()
            if (!outputFile.exists()) {
              outputFile.createNewFile()
            }
            ParcelFileDescriptor.open(
              outputFile,
              ParcelFileDescriptor.MODE_TRUNCATE or ParcelFileDescriptor.MODE_READ_WRITE,
            )
          } catch (ex: Exception) {
            printAdapter.onFinish()
            callback.onFailure(ex.message ?: "Falha ao abrir arquivo temporário para PDF")
            return
          }

          printAdapter.onWrite(
            arrayOf(PageRange.ALL_PAGES),
            pfd,
            CancellationSignal(),
            object : PrintDocumentAdapter.WriteResultCallback() {
              override fun onWriteFinished(pages: Array<out PageRange>?) {
                try {
                  pfd.close()
                } catch (_: Exception) {
                }
                printAdapter.onFinish()
                if (pages == null || pages.isEmpty() || !outputFile.exists() || outputFile.length() == 0L) {
                  callback.onFailure("Nenhuma página foi gerada ao converter o relatório em PDF")
                } else {
                  callback.onSuccess(outputFile)
                }
              }

              override fun onWriteFailed(error: CharSequence?) {
                try {
                  pfd.close()
                } catch (_: Exception) {
                }
                printAdapter.onFinish()
                callback.onFailure(error?.toString() ?: "Falha ao gravar páginas do PDF")
              }

              override fun onWriteCancelled() {
                try {
                  pfd.close()
                } catch (_: Exception) {
                }
                printAdapter.onFinish()
                callback.onFailure("Geração de PDF cancelada")
              }
            },
          )
        }

        override fun onLayoutFailed(error: CharSequence?) {
          printAdapter.onFinish()
          callback.onFailure(error?.toString() ?: "Falha ao calcular layout de impressão do PDF")
        }

        override fun onLayoutCancelled() {
          printAdapter.onFinish()
          callback.onFailure("Cálculo de layout do PDF cancelado")
        }
      },
      null,
    )
  }
}
