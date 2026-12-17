package dev.prism.manager

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import java.io.File
import java.lang.ref.WeakReference
import java.util.concurrent.ConcurrentLinkedQueue

class MainActivity : TauriActivity() {
  companion object {
    private const val APP_FOLDER = "Rism"
    private val pendingShares = ConcurrentLinkedQueue<String>()
    private val urlPattern = Regex(
      "https?://[^\\s<>\"'()]+|ftps?://[^\\s<>\"'()]+|magnet:\\?[^\\s<>\"'()]+",
      RegexOption.IGNORE_CASE
    )

    @Volatile
    private var webViewRef: WeakReference<WebView>? = null

    @Volatile
    private var activityRef: WeakReference<MainActivity>? = null

    @Volatile
    private var cachedDownloadDir: String? = null

    private fun isWritable(dir: File): Boolean {
      return try {
        if (!dir.exists() && !dir.mkdirs()) return false
        if (!dir.isDirectory) return false
        val probe = File(dir, ".rism_probe_${System.nanoTime()}")
        probe.writeText("ok")
        probe.delete()
        true
      } catch (_: Throwable) {
        false
      }
    }

    /**
     * Returns a guaranteed-writable absolute download directory named "Rism".
     * Prefers public Downloads/Rism if already accessible; falls back to the
     * app-specific external files Download/Rism dir (zero permissions needed).
     */
    fun resolveDefaultDownloadDir(ctx: Context): String {
      val appCtx = ctx.applicationContext
      @Suppress("DEPRECATION")
      val publicDir = File(
        Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
        APP_FOLDER
      )
      if (publicDir.isAbsolute && isWritable(publicDir)) {
        cachedDownloadDir = publicDir.absolutePath
        return publicDir.absolutePath
      }

      val extBase = appCtx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
      if (extBase != null) {
        val appDir = File(extBase, APP_FOLDER)
        if (appDir.isAbsolute && isWritable(appDir)) {
          cachedDownloadDir = appDir.absolutePath
          return appDir.absolutePath
        }
      }

      val internal = File(File(appCtx.filesDir, "Download"), APP_FOLDER)
      internal.mkdirs()
      cachedDownloadDir = internal.absolutePath
      return internal.absolutePath
    }

    @JvmStatic
    fun resolveDefaultDownloadDir(): String {
      val ctx = activityRef?.get()?.applicationContext
      if (ctx != null) return resolveDefaultDownloadDir(ctx)
      return cachedDownloadDir ?: "/data/local/tmp/Rism"
    }

    @JvmStatic
    fun offerShare(url: String) {
      val clean = url.trim()
      if (clean.isEmpty()) return
      pendingShares.offer(clean)
      webViewRef?.get()?.post {
`        webViewRef?.get()?.evaluateJavascript(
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
    activityRef = WeakReference(this)
    resolveDefaultDownloadDir(this)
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
