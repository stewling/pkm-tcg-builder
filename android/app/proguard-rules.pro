# Keep JS Bridge methods intact
-keepclassmembers class com.pkmtcgbuilder.app.MainActivity$NativeScannerBridge {
    @android.webkit.JavascriptInterface <methods>;
}
