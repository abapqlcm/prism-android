# Prism Android Release ProGuard / R8 rules
# Keep all Wry, Tauri, and MainActivity classes/methods invoked from Rust via JNI
# or WebView JavaScript interfaces.

-keep class dev.prism.manager.** { *; }
-keep class * extends android.app.Activity { *; }
-keep class * extends androidx.appcompat.app.AppCompatActivity { *; }
-keep class * extends androidx.core.content.FileProvider { *; }

-keepclassmembers class * {
  native <methods>;
  @android.webkit.JavascriptInterface <methods>;
}

-keep class * extends android.webkit.WebViewClient { *; }
-keep class * extends android.webkit.WebChromeClient { *; }
-keep class * extends android.webkit.WebView { *; }

# Keep Tauri plugin classes invoked via JNI / reflection
-keep class app.tauri.** { *; }
-keep class com.tauri.** { *; }

# Strip verbose debug logs in release
-assumenosideeffects class android.util.Log {
  public static int d(...);
  public static int v(...);
}
