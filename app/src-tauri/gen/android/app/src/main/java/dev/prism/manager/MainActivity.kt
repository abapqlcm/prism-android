package dev.prism.manager

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import java.lang.ref.WeakReference
import java.util.concurrent.ConcurrentLinkedQueue

class MainActivity : TauriActivity() {
  companion object {
    private val pendingShares = ConcurrentLinkedQueue<String>()
    private val urlPattern = Regex("https?://[^\\s<>\"'()]+|ftps?://[^\\s<>\"'()]+|magnet:\\?[^\\s<>\"'()]+", RegexOption.IGNORE_CASE)
    @Volatile
    private var webViewRef: WeakReference<WebView>? = null

    @JvmStatic
    fun offerShare(url: String) {
      val clean = url.trim()
      if (clean.isEmpty()) return
      pendingShares.offer(clean)
      webViewRef?.get()?.post {
        webViewRef?.get()?.evaluateJavascript(
          "window.dispatchEvent(new Event('prism:share-ready'))",
          null
        )
      }
    }

    @JvmStatic
    fun takePendingShare(): String? = pendingShares.poll()

    @JvmStatic
    fun hasPendingShare(): Boolean = pendingShares.isNotEmpty()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    handleShareIntent(intent, notifyWebView = false)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webViewRef = WeakReference(webView)
    if (pendingShares.isNotEmpty()) {
      webView.postDelayed({
        webView.evaluateJavascript(
          "window.dispatchEvent(new Event('prism:share-ready'))",
          null
        )
      }, 650L)
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    handleShareIntent(intent, notifyWebView = true)
  }

  private fun handleShareIntent(intent: Intent?, notifyWebView: Boolean) {
    if (intent == null || intent.action != Intent.ACTION_SEND) return
    val mime = intent.type ?: return
    if (!mime.startsWith("text/")) return
    val text = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      intent.getStringExtra(Intent.EXTRA_TEXT)
    } else {
      @Suppress("DEPRECATION")
      intent.getStringExtra(Intent.EXTRA_TEXT)
    } ?: return
    val url = extractUrl(text) ?: return
    if (notifyWebView) {
      offerShare(url)
    } else {
      val clean = url.trim()
      if (clean.isNotEmpty()) pendingShares.offer(clean)
    }
  }

  private fun extractUrl(raw: String): String? {
    val trimmed = raw.trim()
    if (trimmed.isEmpty()) return null
    val match = urlPattern.find(trimmed)
    return match?.value?.trimEnd('.', ',', ';', ')', ']')
  }
}
