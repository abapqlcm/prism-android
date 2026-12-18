package app.rism.manager

import android.Manifest
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.Settings
import android.util.Log
import android.view.View
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import java.io.File
import java.io.FileInputStream
import java.io.PrintWriter
import java.io.StringWriter
import java.lang.ref.WeakReference
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class MainActivity : TauriActivity() {
  companion object {
    private const val APP_FOLDER = "Rism"
    private const val PREFS_NAME = "rism_android_prefs"
    private const val KEY_CUSTOM_DIR = "custom_download_dir"
    private const val KEY_SAF_TREE_URI = "saf_tree_uri"
    private const val DOCUMENTS_UI_PKG = "com.android.documentsui"
    private const val DOCUMENTS_UI_GOOGLE_PKG = "com.google.android.documentsui"
    private val pendingShares = ConcurrentLinkedQueue<String>()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val urlPattern = Regex(
      "https?://[^\\s<>\"'()]+|ftps?://[^\\s<>\"'()]+|magnet:\\?[^\\s<>\"'()]+",
      RegexOption.IGNORE_CASE
    )

    @Volatile private var webViewRef: WeakReference<WebView>? = null
    @Volatile private var activityRef: WeakReference<MainActivity>? = null
    @Volatile private var appContextRef: WeakReference<Context>? = null
    @Volatile private var cachedDownloadDir: String? = null
    @Volatile private var pendingPermLatch: CountDownLatch? = null
    @Volatile private var pendingPermResult: Boolean = false
    @Volatile private var pendingFolderLatch: CountDownLatch? = null
    @Volatile private var pendingFolderResult: String = ""
    private const val PERM_REQ_CODE = 9104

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

    private const val TAG_CRASH = "RismCrash"

    private fun recordCrashLog(ctx: Context?, tag: String, msg: String, err: Throwable?) {
      try {
        Log.e(tag, msg, err)
        if (tag != TAG_CRASH) Log.e(TAG_CRASH, msg, err)
        val dir = File(ctx?.filesDir ?: return, "logs")
        dir.mkdirs()
        val ts = SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSS", Locale.US).format(Date())
        val sw = StringWriter()
        if (err != null) err.printStackTrace(PrintWriter(sw))
        File(dir, "rism-crash.log").appendText("[$ts] $msg\n$sw\n")
      } catch (_: Throwable) {
      }
    }

    /**
     * Single canonical download folder: /storage/emulated/0/Download/Rism.
     * Visible directly in every Android file manager under Download/Rism/<Category>/.
     */
    @Suppress("DEPRECATION")
    fun canonicalDownloadDir(): File {
      return File(
        Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
        APP_FOLDER
      )
    }

    fun activeDownloadDir(ctx: Context): File {
      val prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val custom = prefs.getString(KEY_CUSTOM_DIR, null)?.trim()
      if (!custom.isNullOrEmpty() && custom.startsWith("/")) {
        val f = File(custom)
        if (isWritable(f)) return f
      }
      return canonicalDownloadDir()
    }

    fun resolveDefaultDownloadDir(ctx: Context): String {
      val dir = activeDownloadDir(ctx)
      try { dir.mkdirs() } catch (_: Throwable) {}
      cachedDownloadDir = dir.absolutePath
      return dir.absolutePath
    }

    @JvmStatic
    fun resolveDefaultDownloadDir(): String {
      val ctx = activityRef?.get()?.applicationContext ?: appContextRef?.get()
      if (ctx != null) return resolveDefaultDownloadDir(ctx)
      return cachedDownloadDir ?: "/storage/emulated/0/Download/$APP_FOLDER"
    }

    @JvmStatic
    fun isDirectDownloadWritable(): Boolean {
      return isWritable(canonicalDownloadDir())
    }

    /**
     * Publishes a completed file into public /storage/emulated/0/Download/Rism/<Category>/.
     * Idempotent and panic-free: if the file is already in Download/Rism, scans and returns it;
     * otherwise tries direct copy or MediaStore.Downloads (zero storage permission needed on Android 10+).
     */
    @JvmStatic
    fun publishToDownloads(stagingPath: String, fileName: String, category: String, mimeType: String): String {
      val src = File(stagingPath)
      if (!src.isFile) return stagingPath
      val ctx = activityRef?.get()?.applicationContext ?: appContextRef?.get() ?: return stagingPath
      val cleanCat = category.trim().trim('/', '\\')
      val subFolder = if (cleanCat.isEmpty() || cleanCat.equals("other", ignoreCase = true)) {
        APP_FOLDER
      } else {
        "$APP_FOLDER/$cleanCat"
      }
      val canonicalRoot = canonicalDownloadDir().absolutePath
      // Already published inside Download/Rism: just trigger media scan idempotently.
      if (src.absolutePath.startsWith(canonicalRoot)) {
        scanMediaFile(ctx, src.absolutePath, mimeType)
        return src.absolutePath
      }
      // First try direct copy into active download dir (if writable)
      val activeRoot = activeDownloadDir(ctx)
      val directDir = if (subFolder == APP_FOLDER) activeRoot else File(activeRoot, cleanCat)
      if (isWritable(directDir)) {
        val dest = uniqueFile(directDir, fileName)
        try {
          src.copyTo(dest, overwrite = false)
          src.delete()
          scanMediaFile(ctx, dest.absolutePath, mimeType)
          return dest.absolutePath
        } catch (t: Throwable) {
          Log.w(TAG_RISM, "Direct copy failed, falling back to MediaStore", t)
        }
      }
      // Scoped storage path: MediaStore.Downloads with RELATIVE_PATH = Download/Rism/<Category>
      // Requires ZERO storage/media permissions on Android 10+ (API 29+).
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        var insertedUri: Uri? = null
        try {
          val resolver = ctx.contentResolver
          val relPath = "${Environment.DIRECTORY_DOWNLOADS}/$subFolder"
          val targetName = resolveMediaStoreName(ctx, relPath, fileName)
          val values = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, targetName)
            put(MediaStore.Downloads.MIME_TYPE, mimeType.ifBlank { "application/octet-stream" })
            put(MediaStore.Downloads.RELATIVE_PATH, relPath)
            put(MediaStore.Downloads.IS_PENDING, 1)
          }
          val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
          insertedUri = uri
          if (uri != null) {
            val outStream = resolver.openOutputStream(uri)
            if (outStream != null) {
              outStream.use { out ->
                FileInputStream(src).use { inp -> inp.copyTo(out, 64 * 1024) }
                out.flush()
              }
              values.clear()
              values.put(MediaStore.Downloads.IS_PENDING, 0)
              resolver.update(uri, values, null, null)
              src.delete()
              return File(canonicalRoot, if (cleanCat.isEmpty() || cleanCat.equals("other", true)) targetName else "$cleanCat/$targetName").absolutePath
            } else {
              resolver.delete(uri, null, null)
            }
          }
        } catch (t: Throwable) {
          recordCrashLog(ctx, TAG_RISM, "MediaStore publish failed for $fileName", t)
          try { insertedUri?.let { ctx.contentResolver.delete(it, null, null) } } catch (_: Throwable) {}
        }
      }
      return stagingPath
    }

    @Suppress("DEPRECATION")
    private fun resolveMediaStoreName(ctx: Context, relPath: String, wanted: String): String {
      val dot = wanted.lastIndexOf('.')
      val stem = if (dot > 0) wanted.substring(0, dot) else wanted
      val ext = if (dot > 0) wanted.substring(dot) else ""
      val existing = HashSet<String>()
      try {
        val proj = arrayOf(MediaStore.Downloads.DISPLAY_NAME)
        val sel = "${MediaStore.Downloads.RELATIVE_PATH} = ?"
        val args = arrayOf("$relPath/")
        ctx.contentResolver.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, proj, sel, args, null)?.use { c ->
          while (c.moveToNext()) {
            c.getString(0)?.let { existing.add(it) }
          }
        }
      } catch (_: Throwable) {}
      if (!existing.contains(wanted)) return wanted
      for (n in 1..9999) {
        val cand = "$stem ($n)$ext"
        if (!existing.contains(cand)) return cand
      }
      return wanted
    }

    private fun uniqueFile(dir: File, wanted: String): File {
      var f = File(dir, wanted)
      if (!f.exists()) return f
      val dot = wanted.lastIndexOf('.')
      val stem = if (dot > 0) wanted.substring(0, dot) else wanted
      val ext = if (dot > 0) wanted.substring(dot) else ""
      for (n in 1..9999) {
        f = File(dir, "$stem ($n)$ext")
        if (!f.exists()) return f
      }
      return File(dir, wanted)
    }

    private fun scanMediaFile(ctx: Context, path: String, mime: String) {
      try {
        MediaScannerConnection.scanFile(ctx.applicationContext, arrayOf(path), arrayOf(mime.ifBlank { null }), null)
      } catch (_: Throwable) {}
    }

    private fun mimeForPath(path: String, explicitMime: String): String {
      if (explicitMime.isNotBlank() && explicitMime != "*/*") return explicitMime
      val ext = path.substringAfterLast('.', "").lowercase()
      return when (ext) {
        "apk" -> "application/vnd.android.package-archive"
        "xapk", "apks" -> "application/octet-stream"
        "pdf" -> "application/pdf"
        "mp4", "m4v" -> "video/mp4"
        "mkv" -> "video/x-matroska"
        "webm" -> "video/webm"
        "mov" -> "video/quicktime"
        "mp3" -> "audio/mpeg"
        "m4a" -> "audio/mp4"
        "flac" -> "audio/flac"
        "wav" -> "audio/wav"
        "ogg", "opus" -> "audio/ogg"
        "jpg", "jpeg" -> "image/jpeg"
        "png" -> "image/png"
        "webp" -> "image/webp"
        "gif" -> "image/gif"
        "txt", "md", "log" -> "text/plain"
        "json" -> "application/json"
        "html", "htm" -> "text/html"
        "zip" -> "application/zip"
        "rar" -> "application/vnd.rar"
        "7z" -> "application/x-7z-compressed"
        "tar" -> "application/x-tar"
        "gz" -> "application/gzip"
        "doc" -> "application/msword"
        "docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        "xls" -> "application/vnd.ms-excel"
        "xlsx" -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        "ppt" -> "application/vnd.ms-powerpoint"
        "pptx" -> "application/vnd.openxmlformats-officedocument.presentationml.presentation"
        "epub" -> "application/epub+zip"
        else -> "*/*"
      }
    }

    /**
     * Resolves a file path (direct File or MediaStore Downloads URI) into a shareable content:// URI.
     */
    private fun resolveContentUri(act: MainActivity, path: String, mime: String): Uri? {
      val file = File(path)
      if (file.isFile) {
        return try {
          FileProvider.getUriForFile(act, "${act.packageName}.fileprovider", file)
        } catch (t: Throwable) {
          Log.e(TAG_RISM, "FileProvider.getUriForFile failed for $path", t)
          null
        }
      }
      // Fallback: look up in MediaStore Downloads by relative path (e.g. Download/Rism/APK/foo.apk)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && path.contains("/$APP_FOLDER/")) {
        try {
          val after = path.substringAfter("/$APP_FOLDER/")
          val relDir = if (after.contains('/')) {
            "${Environment.DIRECTORY_DOWNLOADS}/$APP_FOLDER/${after.substringBeforeLast('/')}/"
          } else {
            "${Environment.DIRECTORY_DOWNLOADS}/$APP_FOLDER/"
          }
          val displayName = after.substringAfterLast('/')
          val resolver = act.contentResolver
          val sel = "${MediaStore.Downloads.RELATIVE_PATH} = ? AND ${MediaStore.Downloads.DISPLAY_NAME} = ?"
          resolver.query(
            MediaStore.Downloads.EXTERNAL_CONTENT_URI,
            arrayOf(MediaStore.Downloads._ID),
            sel,
            arrayOf(relDir, displayName),
            null
          )?.use { c ->
            if (c.moveToFirst()) {
              val id = c.getLong(0)
              return Uri.withAppendedPath(MediaStore.Downloads.EXTERNAL_CONTENT_URI, id.toString())
            }
          }
        } catch (_: Throwable) {}
      }
      return null
    }

    /**
     * Opens a downloaded file cleanly.
     * For APKs: explicitly launches Android Package Installer directly (NO "Open with" chooser).
     * Returns "ok", "needs_install_permission", "not_found", "no_app", or "error".
     */
    @JvmStatic
    fun openFile(path: String, mimeType: String): String {
      val act = activityRef?.get() ?: return "error"
      val fileOnDisk = File(path)
      val isDirectFile = fileOnDisk.isFile
      val mime = mimeForPath(path, mimeType)
      val uri = resolveContentUri(act, path, mime)
      if (uri == null && !isDirectFile) return "not_found"
      val isApk = mime == "application/vnd.android.package-archive" || path.endsWith(".apk", ignoreCase = true)
      if (isApk && !act.packageManager.canRequestPackageInstalls()) {
        return "needs_install_permission"
      }
      val targetUri = uri ?: Uri.fromFile(fileOnDisk)
      if (isApk) {
        return try {
          // Explicit APK install intent -> Package Installer directly, NEVER generic chooser
          val installIntent = Intent(Intent.ACTION_INSTALL_PACKAGE).apply {
            data = targetUri
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          val resolved = act.packageManager.resolveActivity(installIntent, 0)
          if (resolved?.activityInfo != null) {
            installIntent.setPackage(resolved.activityInfo.packageName)
            act.startActivity(installIntent)
            return "ok"
          }
          val viewInstall = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(targetUri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          val resolvedView = act.packageManager.resolveActivity(viewInstall, 0)
          if (resolvedView?.activityInfo != null) {
            viewInstall.setPackage(resolvedView.activityInfo.packageName)
          }
          act.startActivity(viewInstall)
          "ok"
        } catch (t: Throwable) {
          recordCrashLog(act, TAG_RISM, "APK install launch failed for $path", t)
          "error"
        }
      }
      return try {
        val intent = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(targetUri, mime)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        act.startActivity(intent)
        "ok"
      } catch (_: android.content.ActivityNotFoundException) {
        try {
          val fallback = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(targetUri, "*/*")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          act.startActivity(fallback)
          "ok"
        } catch (_: Throwable) {
          "no_app"
        }
      } catch (t: Throwable) {
        recordCrashLog(act, TAG_RISM, "openFile failed for $path", t)
        "error"
      }
    }

    @JvmStatic
    fun openFolder(path: String): String {
      val act = activityRef?.get() ?: return "error"
      val docUri = buildDocumentsUiUri(path)
      val rootUri = Uri.parse("content://com.android.externalstorage.documents/root/primary")
      val candidates = listOf(
        docUri to DOCUMENTS_UI_PKG,
        docUri to DOCUMENTS_UI_GOOGLE_PKG,
        rootUri to DOCUMENTS_UI_PKG,
        rootUri to DOCUMENTS_UI_GOOGLE_PKG,
        docUri to null,
        rootUri to null
      )
      for ((uri, pkg) in candidates) {
        try {
          val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "vnd.android.document/directory")
            if (pkg != null) setPackage(pkg)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          if (intent.resolveActivity(act.packageManager) != null) {
            act.startActivity(intent)
            return "ok"
          }
        } catch (_: Throwable) {
        }
      }
      return "no_app"
    }

    private fun buildDocumentsUiUri(path: String): Uri {
      val norm = path.trimEnd('/', '\\')
      val marker = "/Download/"
      val idx = norm.indexOf(marker)
      val rel = if (idx >= 0) {
        norm.substring(idx + 1).trimStart('/', '\\')
      } else {
        "Download/$APP_FOLDER"
      }
      val docId = if (rel.isEmpty() || rel == "Download") "primary:" else "primary:$rel"
      return try {
        DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", docId)
      } catch (_: Throwable) {
        Uri.parse("content://com.android.externalstorage.documents/document/${Uri.encode(docId)}")
      }
    }

    /**
     * Rism saves to Download/Rism/<Category>/ via scoped storage / MediaStore.Downloads (zero media
     * permissions required on Android 10+). Returns true when default Download/Rism is available
     * (always true on API 29+, or writable on API <= 28) or when a custom SAF folder grant is persisted.
     * NEVER requests photos/videos media permissions or all-files access.
     */
    private fun hasStorageAccess(act: MainActivity): Boolean {
      val prefs = act.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val safUri = prefs.getString(KEY_SAF_TREE_URI, null)
      if (!safUri.isNullOrBlank()) {
        val persisted = act.contentResolver.persistedUriPermissions.any {
          it.uri.toString() == safUri && it.isWritePermission
        }
        if (persisted) return true
      }
      // Default Download/Rism uses scoped storage / MediaStore on Android 10+ (no permission required)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) return true
      // Android 7-9 (API 24-28): either app-scoped MediaStore Downloads or WRITE_EXTERNAL_STORAGE
      return isWritable(canonicalDownloadDir()) ||
        ContextCompat.checkSelfPermission(act, Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
    }

    private fun storageMode(act: MainActivity): String {
      val prefs = act.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val custom = prefs.getString(KEY_CUSTOM_DIR, null)
      return when {
        !custom.isNullOrBlank() -> "saf"
        else -> "scoped"
      }
    }

    /** Returns JSON snapshot of Android runtime/special permission states. */
    @JvmStatic
    fun getPermissionStates(): String {
      val act = activityRef?.get() ?: return "{}"
      val sdk = Build.VERSION.SDK_INT
      val notif = canPostNotifications(act)
      val storage = hasStorageAccess(act)
      val install = if (sdk >= Build.VERSION_CODES.O) act.packageManager.canRequestPackageInstalls() else true
      val dir = resolveDefaultDownloadDir(act)
      return org.json.JSONObject().apply {
        put("sdkInt", sdk)
        put("notifications", notif)
        put("storage", storage)
        put("installPackages", install)
        put("storageMode", storageMode(act))
        put("downloadDir", dir)
      }.toString()
    }

    /**
     * Triggers the real Android system permission dialog/prompt for `perm`:
     * - "notifications": POST_NOTIFICATIONS on API 33+
     * - "storage": NEVER requests photos/videos media permissions; confirms scoped Download/Rism
     *   (or WRITE_EXTERNAL_STORAGE only on Android 7-9 if needed)
     * - "installPackages": ACTION_MANAGE_UNKNOWN_APP_SOURCES for this app
     */
    @JvmStatic
    fun requestPermission(perm: String): Boolean {
      val act = activityRef?.get() ?: return false
      val runAction: () -> Unit = {
        when (perm) {
          "notifications" -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
              pendingPermLatch = CountDownLatch(1)
              ActivityCompat.requestPermissions(act, arrayOf(Manifest.permission.POST_NOTIFICATIONS), PERM_REQ_CODE)
            } else {
              pendingPermResult = true
            }
          }
          "storage" -> {
            // Android 10+ (API 29+) Download/Rism via MediaStore/scoped storage needs NO permission.
            // NEVER request photos/videos media permissions.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
              pendingPermResult = true
            } else {
              val granted = isWritable(canonicalDownloadDir()) ||
                ContextCompat.checkSelfPermission(act, Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
              if (granted) {
                pendingPermResult = true
              } else {
                pendingPermLatch = CountDownLatch(1)
                ActivityCompat.requestPermissions(
                  act,
                  arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE, Manifest.permission.READ_EXTERNAL_STORAGE),
                  PERM_REQ_CODE
                )
              }
            }
          }
          "installPackages" -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !act.packageManager.canRequestPackageInstalls()) {
              try {
                val intent = Intent(
                  Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                  Uri.parse("package:${act.packageName}")
                ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
                act.startActivity(intent)
              } catch (t: Throwable) {
                recordCrashLog(act, TAG_RISM, "Failed to open unknown sources settings", t)
              }
            } else {
              pendingPermResult = true
            }
          }
        }
      }
      if (Looper.myLooper() == Looper.getMainLooper()) runAction()
      else {
        val started = CountDownLatch(1)
        act.runOnUiThread { runAction(); started.countDown() }
        started.await(400, TimeUnit.MILLISECONDS)
      }
      val isRuntimeDialog = (perm == "notifications" && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) ||
        (perm == "storage" && Build.VERSION.SDK_INT < Build.VERSION_CODES.Q)
      if (isRuntimeDialog) {
        pendingPermLatch?.await(15, TimeUnit.SECONDS)
        return pendingPermResult
      }
      return true
    }

    /**
     * Launches Android Storage Access Framework OpenDocumentTree folder picker
     * and persists the URI permission grant for future sessions.
     */
    @JvmStatic
    fun pickDownloadFolder(): String {
      val act = activityRef?.get() ?: return ""
      val latch = CountDownLatch(1)
      pendingFolderLatch = latch
      pendingFolderResult = ""
      act.runOnUiThread {
        try {
          val initialUri = buildDocumentsUiUri(canonicalDownloadDir().absolutePath)
          act.pickFolderLauncher.launch(initialUri)
        } catch (_: Throwable) {
          try {
            act.pickFolderLauncher.launch(null)
          } catch (_: Throwable) {
            latch.countDown()
          }
        }
      }
      latch.await(60, TimeUnit.SECONDS)
      return pendingFolderResult
    }

    private fun resolveTreeUriToPath(treeUri: Uri): String? {
      return try {
        val docId = DocumentsContract.getTreeDocumentId(treeUri) ?: return null
        val parts = docId.split(":", limit = 2)
        if (parts.size != 2) return null
        val volume = parts[0]
        val rel = parts[1].trimStart('/', '\\')
        if (volume.equals("primary", ignoreCase = true)) {
          @Suppress("DEPRECATION")
          val base = Environment.getExternalStorageDirectory().absolutePath
          if (rel.isEmpty()) base else "$base/$rel"
        } else {
          null
        }
      } catch (_: Throwable) {
        null
      }
    }

    @JvmStatic
    fun openAppSettings(): Boolean {
      val act = activityRef?.get() ?: return false
      return try {
        val intent = Intent(
          Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
          Uri.fromParts("package", act.packageName, null)
        ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
        act.startActivity(intent)
        true
      } catch (_: Throwable) {
        false
      }
    }

    @JvmStatic
    fun vibrateHaptic(style: String): Boolean {
      val act = activityRef?.get() ?: return false
      return try {
        val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          val vm = act.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
          vm?.defaultVibrator
        } else {
          @Suppress("DEPRECATION")
          act.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
        if (vibrator == null || !vibrator.hasVibrator()) return false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && style == "light") {
          vibrator.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK))
          return true
        }
        val ms = when (style) {
          "success" -> longArrayOf(14, 42, 22)
          "warning" -> longArrayOf(24, 36, 24)
          "error" -> longArrayOf(36, 45, 50)
          else -> longArrayOf(12)
        }
        val amps = when (style) {
          "success" -> intArrayOf(90, 0, 150)
          "warning" -> intArrayOf(120, 0, 120)
          "error" -> intArrayOf(160, 0, 200)
          else -> intArrayOf(80)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          vibrator.vibrate(VibrationEffect.createWaveform(ms, amps, -1))
        } else {
          @Suppress("DEPRECATION")
          vibrator.vibrate(ms.firstOrNull() ?: 14L)
        }
        true
      } catch (_: Throwable) {
        false
      }
    }

    /**
     * Starts the foreground download service safely using an IMMUTABLE PendingIntent on Android 8+
     * so Android 14+ NEVER throws IllegalArgumentException (mutable PendingIntent) and strict OEMs
     * never crash the process with background-start IllegalStateException.
     */
    @JvmStatic
    fun startDownloadService(payloadJson: String): Boolean {
      val act = activityRef?.get()
      val ctx = act?.applicationContext ?: appContextRef?.get() ?: return false
      return try {
        ensureNotificationChannels(ctx)
        val intent = Intent(ctx, RismDownloadService::class.java).apply {
          action = ACTION_START
          putExtra(EXTRA_PAYLOAD, payloadJson)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          val pi = PendingIntent.getForegroundService(
            ctx,
            9201,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
          )
          try {
            pi.send()
          } catch (t: Throwable) {
            // Fallback to direct startForegroundService only if allowed; catch so process never dies.
            Log.w(TAG_RISM, "PendingIntent.getForegroundService.send failed, trying startForegroundService", t)
            ContextCompat.startForegroundService(ctx, intent)
          }
        } else {
          ctx.startService(intent)
        }
        true
      } catch (t: Throwable) {
        recordCrashLog(ctx, TAG_RISM, "startDownloadService degraded safely", t)
        false
      }
    }

    @JvmStatic
    fun updateDownloadService(payloadJson: String): Boolean {
      val act = activityRef?.get()
      val ctx = act?.applicationContext ?: appContextRef?.get() ?: return false
      return try {
        // Direct update via startService only when safe; never crashes if app is backgrounded.
        val intent = Intent(ctx, RismDownloadService::class.java).apply {
          action = ACTION_UPDATE
          putExtra(EXTRA_PAYLOAD, payloadJson)
        }
        ctx.startService(intent)
        true
      } catch (t: Throwable) {
        // Background service update restriction (Android 8+): never crash the process.
        false
      }
    }

    /**
     * Posts completion/failure notification directly via NotificationManager (NEVER startService).
     * Completely eliminates Android 8+ background IllegalStateException crashes on completion.
     */
    @JvmStatic
    fun notifyDownloadComplete(payloadJson: String): Boolean {
      val act = activityRef?.get()
      val ctx = act?.applicationContext ?: appContextRef?.get() ?: return false
      return try {
        postCompletionNotification(ctx, payloadJson)
        true
      } catch (t: Throwable) {
        recordCrashLog(ctx, TAG_RISM, "notifyDownloadComplete failed safely", t)
        false
      }
    }

    /**
     * Stops RismDownloadService cleanly via stopService() (NEVER startService),
     * eliminating background IllegalStateException crashes when a download stops.
     */
    @JvmStatic
    fun stopDownloadService(): Boolean {
      val act = activityRef?.get()
      val ctx = act?.applicationContext ?: appContextRef?.get() ?: return false
      return try {
        ctx.stopService(Intent(ctx, RismDownloadService::class.java))
        true
      } catch (t: Throwable) {
        recordCrashLog(ctx, TAG_RISM, "stopDownloadService failed safely", t)
        false
      }
    }

    fun dispatchNotificationAction(action: String, itemId: String) {
      val safeId = itemId.replace("'", "\\'")
      val safeAct = action.replace("'", "\\'")
      mainHandler.post {
        webViewRef?.get()?.evaluateJavascript(
          "window.dispatchEvent(new CustomEvent('rism:notification-action', { detail: { action: '$safeAct', itemId: '$safeId' } }))",
          null
        )
      }
    }

    @JvmStatic
    fun readClipboardText(): String {
      val act = activityRef?.get() ?: return ""
      if (Looper.myLooper() == Looper.getMainLooper()) return readClipboardOnMain(act)
      return try {
        val latch = CountDownLatch(1)
        var result = ""
        act.runOnUiThread {
          result = readClipboardOnMain(act)
          latch.countDown()
        }
        latch.await(600, TimeUnit.MILLISECONDS)
        result
      } catch (_: Throwable) {
        ""
      }
    }

    private fun readClipboardOnMain(act: MainActivity): String {
      return try {
        val cm = act.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        val clip = cm?.primaryClip
        if (clip != null && clip.itemCount > 0) {
          clip.getItemAt(0).coerceToText(act)?.toString()?.takeIf { it.isNotBlank() } ?: ""
        } else {
          ""
        }
      } catch (_: Throwable) {
        ""
      }
    }

    @JvmStatic
    fun writeClipboardText(text: String): Boolean {
      val act = activityRef?.get() ?: return false
      if (Looper.myLooper() == Looper.getMainLooper()) return writeClipboardOnMain(act, text)
      return try {
        val latch = CountDownLatch(1)
        var ok = false
        act.runOnUiThread {
          ok = writeClipboardOnMain(act, text)
          latch.countDown()
        }
        latch.await(600, TimeUnit.MILLISECONDS)
        ok
      } catch (_: Throwable) {
        false
      }
    }

    private fun writeClipboardOnMain(act: MainActivity, text: String): Boolean {
      return try {
        val cm = act.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        cm?.setPrimaryClip(ClipData.newPlainText("Rism", text))
        true
      } catch (_: Throwable) {
        false
      }
    }

    @JvmStatic
    fun offerShare(url: String) {
      val clean = url.trim()
      if (clean.isEmpty()) return
      pendingShares.offer(clean)
      mainHandler.post {
        webViewRef?.get()?.evaluateJavascript(
          "window.dispatchEvent(new Event('rism:share-ready'))",
          null
        )
      }
    }

    @JvmStatic
    fun takePendingShare(): String? = pendingShares.poll()

    @JvmStatic
    fun hasPendingShare(): Boolean = pendingShares.isNotEmpty()
  }

  private val pickFolderLauncher = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
    if (uri != null) {
      try {
        val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        contentResolver.takePersistableUriPermission(uri, flags)
      } catch (_: Throwable) {}
      val resolved = resolveTreeUriToPath(uri)
      val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val editor = prefs.edit().putString(KEY_SAF_TREE_URI, uri.toString())
      if (!resolved.isNullOrBlank() && resolved.startsWith("/")) {
        editor.putString(KEY_CUSTOM_DIR, resolved)
        cachedDownloadDir = resolved
        pendingFolderResult = resolved
      } else {
        pendingFolderResult = resolveDefaultDownloadDir(this)
      }
      editor.apply()
    }
    pendingFolderLatch?.countDown()
  }

  private fun applySystemBarAppearance() {
    val nightMode = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    val controller = WindowCompat.getInsetsController(window, window.decorView)
    controller.isAppearanceLightStatusBars = !nightMode
    controller.isAppearanceLightNavigationBars = !nightMode
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      window.isNavigationBarContrastEnforced = false
    }
    applyWebViewAlgorithmicDarkening()
  }

  private fun applyWebViewAlgorithmicDarkening() {
    val wv = webViewRef?.get() ?: return
    if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
      val nightMode = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
      WebSettingsCompat.setAlgorithmicDarkeningAllowed(wv.settings, nightMode)
    }
  }

  private fun syncSafeAreaCssVars(insets: WindowInsetsCompat) {
    val wv = webViewRef?.get() ?: return
    val density = resources.displayMetrics.density.coerceAtLeast(1f)
    val sys = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
    val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
    val topPx = maxOf(sys.top, ime.top)
    val bottomPx = maxOf(sys.bottom, ime.bottom)
    val topDp = (topPx / density).toInt()
    val bottomDp = (bottomPx / density).toInt()
    wv.evaluateJavascript(
      "document.documentElement.style.setProperty('--native-sat','${topDp}px');" +
        "document.documentElement.style.setProperty('--native-sab','${bottomDp}px');",
      null
    )
  }

  private fun dispatchResumeEvent() {
    mainHandler.post {
      webViewRef?.get()?.evaluateJavascript(
        "window.dispatchEvent(new Event('rism:resume'))",
        null
      )
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    // Install crash logger BEFORE super.onCreate so even theme/window inflation errors are captured.
    installCrashLogger()
    try {
      enableEdgeToEdge()
    } catch (t: Throwable) {
      recordCrashLog(this, TAG_CRASH, "enableEdgeToEdge failed safely", t)
    }
    super.onCreate(savedInstanceState)
    activityRef = WeakReference(this)
    appContextRef = WeakReference(applicationContext)
    try {
      applySystemBarAppearance()
    } catch (t: Throwable) {
      recordCrashLog(this, TAG_CRASH, "applySystemBarAppearance failed safely", t)
    }
    try {
      findViewById<View>(android.R.id.content)?.let { content ->
        ViewCompat.setOnApplyWindowInsetsListener(content) { _, insets ->
          try { syncSafeAreaCssVars(insets) } catch (_: Throwable) {}
          insets
        }
      }
    } catch (t: Throwable) {
      recordCrashLog(this, TAG_CRASH, "insets listener setup failed safely", t)
    }
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        val lp = window.attributes
        lp.layoutInDisplayCutoutMode = android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        window.attributes = lp
      }
    } catch (t: Throwable) {
      recordCrashLog(this, TAG_CRASH, "cutout mode setup failed safely", t)
    }
    try {
      handleShareIntent(intent, notifyWebView = false)
    } catch (t: Throwable) {
      recordCrashLog(this, TAG_CRASH, "handleShareIntent failed safely", t)
    }
    // Defer non-essential startup init until after first frame so launch stays fast and crash-proof.
    mainHandler.post {
      try {
        ensureNotificationChannels(applicationContext)
        resolveDefaultDownloadDir(applicationContext)
      } catch (t: Throwable) {
        recordCrashLog(applicationContext, TAG_CRASH, "deferred startup init failed safely", t)
      }
    }
  }

  private fun installCrashLogger() {
    val appCtx = applicationContext
    val prev = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
      recordCrashLog(appCtx, TAG_CRASH, "FATAL uncaught exception on ${thread.name}", throwable)
      prev?.uncaughtException(thread, throwable)
    }
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    try {
      applySystemBarAppearance()
      ViewCompat.requestApplyInsets(window.decorView)
    } catch (t: Throwable) {
      recordCrashLog(this, TAG_CRASH, "onConfigurationChanged failed safely", t)
    }
  }

  override fun onResume() {
    super.onResume()
    try {
      applySystemBarAppearance()
    } catch (t: Throwable) {
      recordCrashLog(this, TAG_CRASH, "onResume appearance sync failed safely", t)
    }
    dispatchResumeEvent()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) {
      dispatchResumeEvent()
    }
  }

  override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    if (requestCode == PERM_REQ_CODE) {
      pendingPermResult = grantResults.isNotEmpty() && grantResults.any { it == PackageManager.PERMISSION_GRANTED }
      pendingPermLatch?.countDown()
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    try {
      webView.setBackgroundColor(Color.TRANSPARENT)
      webView.overScrollMode = View.OVER_SCROLL_NEVER
      webViewRef = WeakReference(webView)
      applyWebViewAlgorithmicDarkening()
      ViewCompat.requestApplyInsets(webView)
    } catch (t: Throwable) {
      recordCrashLog(this, TAG_CRASH, "onWebViewCreate setup failed safely", t)
    }
    if (pendingShares.isNotEmpty()) {
      webView.postDelayed({
        webView.evaluateJavascript(
          "window.dispatchEvent(new Event('rism:share-ready'))",
          null
        )
      }, 650L)
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    val openPath = intent.getStringExtra(EXTRA_OPEN_PATH)
    if (!openPath.isNullOrBlank()) {
      Thread { openFile(openPath, "") }.start()
      return
    }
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