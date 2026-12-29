package br.unb.sarue

import android.content.ComponentCallbacks2
import android.content.Intent
import android.os.Bundle
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  private var webViewRef: WebView? = null
  private var lastImeBottomDp: Int = -1

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webViewRef = webView
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    try {
      initPlatformVerifier(this)
    } catch (e: Throwable) {
      Logger.error("Falha ao inicializar platform verifier: $e")
    }

    ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content)) { v, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
      )
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
      v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      val imeBottomPx = maxOf(0, ime.bottom - bars.bottom)
      val imeBottomDp = (imeBottomPx / resources.displayMetrics.density).toInt()
      val wv = webViewRef
      if (wv != null && imeBottomDp != lastImeBottomDp) {
        lastImeBottomDp = imeBottomDp
        wv.evaluateJavascript(
          "document.documentElement.style.setProperty('--ime-bottom','${imeBottomDp}px')",
          null,
        )
      }
      insets.inset(bars.left, bars.top, bars.right, bars.bottom)
    }

    SarueSyncWorker.syncSchedule(this)
    handleOAuthIntent(intent)

    onBackPressedDispatcher.addCallback(
      this,
      object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
          val wv = webViewRef
          if (wv == null) {
            isEnabled = false
            onBackPressedDispatcher.onBackPressed()
            isEnabled = true
            return
          }
          wv.evaluateJavascript(
            "(function(){ return typeof window.__sarueHandleAndroidBack === 'function' ? window.__sarueHandleAndroidBack() : false; })()",
          ) { result ->
            if (result != "true" && !isFinishing && !isDestroyed) {
              isEnabled = false
              onBackPressedDispatcher.onBackPressed()
              isEnabled = true
            }
          }
        }
      },
    )
  }

  override fun onDestroy() {
    webViewRef = null
    super.onDestroy()
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    handleOAuthIntent(intent)
  }

  private fun handleOAuthIntent(intent: Intent?) {
    val data = intent?.data ?: return
    val scheme = data.scheme ?: return
    if (scheme.startsWith("com.googleusercontent.apps.") && data.path == "/oauth2redirect") {
      try {
        onGoogleOAuthRedirect(data.toString())
      } catch (e: Throwable) {
        Logger.error("Falha ao repassar callback OAuth do Google para o Rust: $e")
      }
      intent.data = null
    }
  }

  override fun onStop() {
    super.onStop()
    // Re-sincroniza constraints do WorkManager ao sair (caso o aluno tenha alterado Wi-Fi / Background Run)
    SarueSyncWorker.syncSchedule(this)
  }

  override fun onTrimMemory(level: Int) {
    super.onTrimMemory(level)
    val isRealMemoryPressure =
      level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND ||
        (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW &&
          level < ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN)
    if (isRealMemoryPressure) {
      try {
        onAndroidTrimMemory(level)
      } catch (e: Throwable) {
        Logger.error("Falha ao liberar caches nativos em onTrimMemory: $e")
      }
    }
  }

  private external fun initPlatformVerifier(context: Any)
  private external fun onAndroidTrimMemory(level: Int)
  private external fun onGoogleOAuthRedirect(uri: String)
}