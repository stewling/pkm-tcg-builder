package com.pkmtcgbuilder.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var pendingNativeScanMode: String? = null

    private val prefs by lazy {
        getSharedPreferences("pkm_tcg_prefs", Context.MODE_PRIVATE)
    }

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = filePathCallback ?: return@registerForActivityResult
            filePathCallback = null
            val uris = WebChromeClient.FileChooserParams.parseResult(
                result.resultCode,
                result.data
            )
            callback.onReceiveValue(uris)
        }

    private val cameraPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            val webReq = pendingWebPermissionRequest
            pendingWebPermissionRequest = null
            if (webReq != null) {
                if (granted) {
                    webReq.grant(webReq.resources)
                } else {
                    webReq.deny()
                    Toast.makeText(
                        this,
                        "Camera permission denied — allow Camera to scan cards.",
                        Toast.LENGTH_LONG
                    ).show()
                }
            }

            val scanMode = pendingNativeScanMode
            pendingNativeScanMode = null
            if (scanMode != null) {
                if (granted) {
                    openNativeScannerInternal(scanMode)
                } else {
                    Toast.makeText(
                        this,
                        "Camera permission is required for the native scanner.",
                        Toast.LENGTH_LONG
                    ).show()
                }
            }
        }

    private val nativeScannerLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode == RESULT_OK) {
                webView.reload()
            }
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webView)

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        with(webView.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = true
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            userAgentString = "$userAgentString PkmTcgAndroid/1.1"
        }

        webView.addJavascriptInterface(NativeScannerBridge(), "PkmNativeScanner")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val url = request?.url?.toString() ?: return false
                val base = getSavedServerUrl()
                if (base.isNotEmpty() && url.startsWith(base)) {
                    return false
                }
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                    true
                } catch (_: Exception) {
                    false
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            // Prevents Android WebView from showing an ugly giant grey Play button over <video> elements!
            override fun getDefaultVideoPoster(): Bitmap {
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
            }

            // Automatically pops up Android's native Camera permission prompt whenever the web page requests camera access
            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                val wantsCamera = request.resources.any {
                    it == PermissionRequest.RESOURCE_VIDEO_CAPTURE
                }
                if (!wantsCamera) {
                    request.deny()
                    return
                }
                runOnUiThread {
                    if (ContextCompat.checkSelfPermission(
                            this@MainActivity,
                            Manifest.permission.CAMERA
                        ) == PackageManager.PERMISSION_GRANTED
                    ) {
                        request.grant(request.resources)
                    } else {
                        pendingWebPermissionRequest?.deny()
                        pendingWebPermissionRequest = request
                        cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                    }
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback
                val intent = fileChooserParams?.createIntent() ?: return false
                return try {
                    fileChooserLauncher.launch(intent)
                    true
                } catch (_: Exception) {
                    this@MainActivity.filePathCallback = null
                    false
                }
            }
        }

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (webView.canGoBack()) {
                        webView.goBack()
                    } else {
                        finish()
                    }
                }
            }
        )

        val savedUrl = getSavedServerUrl()
        if (savedUrl.isBlank()) {
            promptForServerUrl(isInitial = true)
        } else {
            webView.loadUrl(savedUrl)
            // Proactively request Camera permission nicely on first launch if not granted yet
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) !=
                PackageManager.PERMISSION_GRANTED
            ) {
                cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
            }
        }
    }

    private fun getSavedServerUrl(): String {
        return prefs.getString("server_url", "")?.trim()?.trimEnd('/') ?: ""
    }

    private fun promptForServerUrl(isInitial: Boolean) {
        val input = EditText(this).apply {
            inputType = InputType.TYPE_TEXT_VARIATION_URI
            hint = "https://pkm.your-domain.com"
            setText(getSavedServerUrl().ifBlank { "https://" })
            setSelection(text.length)
            setPadding(48, 32, 48, 32)
        }

        val dialog = AlertDialog.Builder(this)
            .setTitle("PKM TCG Builder Server URL")
            .setMessage("Enter the URL of your self-hosted PKM TCG Builder server:")
            .setView(input)
            .setCancelable(!isInitial)
            .setPositiveButton("Connect") { _, _ ->
                val raw = input.text.toString().trim().trimEnd('/')
                val normalized = if (raw.startsWith("http://") || raw.startsWith("https://")) {
                    raw
                } else {
                    "https://$raw"
                }
                prefs.edit().putString("server_url", normalized).apply()
                webView.loadUrl(normalized)
                if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) !=
                    PackageManager.PERMISSION_GRANTED
                ) {
                    cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                }
            }

        if (!isInitial) {
            dialog.setNegativeButton("Cancel", null)
        }
        dialog.show()
    }

    private fun launchNativeScanner(mode: String) {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            openNativeScannerInternal(mode)
        } else {
            pendingNativeScanMode = mode
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    private fun openNativeScannerInternal(mode: String) {
        val serverUrl = getSavedServerUrl()
        if (serverUrl.isBlank()) {
            Toast.makeText(this, "Set your server URL first", Toast.LENGTH_SHORT).show()
            promptForServerUrl(isInitial = false)
            return
        }
        val cookies = CookieManager.getInstance().getCookie(serverUrl) ?: ""
        val intent = Intent(this, NativeScannerActivity::class.java).apply {
            putExtra(NativeScannerActivity.EXTRA_SERVER_URL, serverUrl)
            putExtra(NativeScannerActivity.EXTRA_COOKIE, cookies)
            putExtra(NativeScannerActivity.EXTRA_MODE, mode)
        }
        nativeScannerLauncher.launch(intent)
    }

    inner class NativeScannerBridge {
        @JavascriptInterface
        fun isAvailable(): Boolean = true

        @JavascriptInterface
        fun openScanner(mode: String) {
            runOnUiThread {
                val safeMode = if (mode == "binder") "binder" else "single"
                launchNativeScanner(safeMode)
            }
        }

        @JavascriptInterface
        fun openServerSettings() {
            runOnUiThread {
                promptForServerUrl(isInitial = false)
            }
        }
    }
}
