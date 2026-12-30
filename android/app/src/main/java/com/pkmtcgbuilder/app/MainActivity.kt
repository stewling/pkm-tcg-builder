package com.pkmtcgbuilder.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.inputmethod.EditorInfo
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.google.android.material.button.MaterialButton
import com.google.android.material.textfield.TextInputEditText
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class MainActivity : AppCompatActivity() {

    private lateinit var rootContainer: View
    private lateinit var webView: WebView
    private lateinit var topProgressBar: ProgressBar
    private lateinit var splashOverlay: View
    private lateinit var serverSetupOverlay: View
    private lateinit var offlineOverlay: View
    private lateinit var editServerUrl: TextInputEditText
    private lateinit var txtSetupError: TextView
    private lateinit var btnConnectServer: MaterialButton
    private lateinit var btnCancelSetup: MaterialButton
    private lateinit var txtOfflineDetail: TextView

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var pendingNativeScanMode: String? = null
    private var initialLoadDone = false

    private val bgExecutor = Executors.newSingleThreadExecutor()
    private val healthClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(8, TimeUnit.SECONDS)
            .build()
    }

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

        rootContainer = findViewById(R.id.rootContainer)
        webView = findViewById(R.id.webView)
        topProgressBar = findViewById(R.id.topProgressBar)
        splashOverlay = findViewById(R.id.splashOverlay)
        serverSetupOverlay = findViewById(R.id.serverSetupOverlay)
        offlineOverlay = findViewById(R.id.offlineOverlay)
        editServerUrl = findViewById(R.id.editServerUrl)
        txtSetupError = findViewById(R.id.txtSetupError)
        btnConnectServer = findViewById(R.id.btnConnectServer)
        btnCancelSetup = findViewById(R.id.btnCancelSetup)
        txtOfflineDetail = findViewById(R.id.txtOfflineDetail)

        // Respect status bar & gesture navigation bar insets cleanly on Xiaomi / Android 14+
        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { v, insets ->
            val sysBars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.setPadding(sysBars.left, sysBars.top, sysBars.right, sysBars.bottom)
            insets
        }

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
            userAgentString = "$userAgentString PkmTcgAndroid/1.2"
        }

        webView.addJavascriptInterface(NativeScannerBridge(), "PkmNativeScanner")

        webView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                initialLoadDone = true
                splashOverlay.visibility = View.GONE
                topProgressBar.visibility = View.GONE
                persistSessionCookies()
            }

            override fun doUpdateVisitedHistory(
                view: WebView?,
                url: String?,
                isReload: Boolean
            ) {
                super.doUpdateVisitedHistory(view, url, isReload)
                persistSessionCookies()
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    splashOverlay.visibility = View.GONE
                    topProgressBar.visibility = View.GONE
                    txtOfflineDetail.text =
                        "Could not reach ${getSavedServerUrl()}.\nCheck your connection or verify the server URL."
                    offlineOverlay.visibility = View.VISIBLE
                }
            }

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
            override fun getDefaultVideoPoster(): Bitmap {
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
            }

            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                super.onProgressChanged(view, newProgress)
                if (initialLoadDone) {
                    if (newProgress in 1..99) {
                        topProgressBar.visibility = View.VISIBLE
                        topProgressBar.progress = newProgress
                    } else {
                        topProgressBar.visibility = View.GONE
                    }
                }
            }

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

        // Modern Connect-to-Server Screen Handlers
        btnConnectServer.setOnClickListener { verifyAndConnectServer() }
        editServerUrl.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_DONE) {
                verifyAndConnectServer()
                true
            } else {
                false
            }
        }
        btnCancelSetup.setOnClickListener {
            serverSetupOverlay.visibility = View.GONE
        }

        // Offline Screen Handlers
        findViewById<MaterialButton>(R.id.btnOfflineRetry).setOnClickListener {
            offlineOverlay.visibility = View.GONE
            splashOverlay.visibility = View.VISIBLE
            val url = getSavedServerUrl()
            if (url.isNotBlank()) {
                restoreSessionCookieIfMissing(url)
                webView.loadUrl(url)
            }
        }
        findViewById<MaterialButton>(R.id.btnOfflineChangeUrl).setOnClickListener {
            offlineOverlay.visibility = View.GONE
            showServerSetupScreen(canCancel = false)
        }

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (serverSetupOverlay.visibility == View.VISIBLE && btnCancelSetup.visibility == View.VISIBLE) {
                        serverSetupOverlay.visibility = View.GONE
                    } else if (webView.canGoBack()) {
                        webView.goBack()
                    } else {
                        finish()
                    }
                }
            }
        )

        val savedUrl = getSavedServerUrl()
        if (savedUrl.isBlank()) {
            showServerSetupScreen(canCancel = false)
        } else {
            splashOverlay.visibility = View.VISIBLE
            restoreSessionCookieIfMissing(savedUrl)
            webView.loadUrl(savedUrl)
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) !=
                PackageManager.PERMISSION_GRANTED
            ) {
                cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
            }
        }
    }

    private fun showServerSetupScreen(canCancel: Boolean) {
        val current = getSavedServerUrl()
        editServerUrl.setText(current.ifBlank { "https://" })
        editServerUrl.setSelection(editServerUrl.text?.length ?: 0)
        txtSetupError.visibility = View.GONE
        btnConnectServer.isEnabled = true
        btnConnectServer.text = "Connect to Server"
        btnCancelSetup.visibility = if (canCancel) View.VISIBLE else View.GONE
        serverSetupOverlay.visibility = View.VISIBLE
    }

    private fun verifyAndConnectServer() {
        val raw = editServerUrl.text?.toString()?.trim()?.trimEnd('/') ?: ""
        if (raw.length < 4 || raw == "https://" || raw == "http://") {
            txtSetupError.text = "Please enter your PKM TCG Builder server URL."
            txtSetupError.visibility = View.VISIBLE
            return
        }
        val normalized = if (raw.startsWith("http://") || raw.startsWith("https://")) {
            raw
        } else {
            "https://$raw"
        }

        txtSetupError.visibility = View.GONE
        btnConnectServer.isEnabled = false
        btnConnectServer.text = "Checking server..."

        bgExecutor.execute {
            var ok = false
            var errMsg = "Unable to connect. Check the URL and ensure your server is online."
            try {
                val req = Request.Builder().url("$normalized/api/health").get().build()
                healthClient.newCall(req).execute().use { resp ->
                    ok = resp.isSuccessful || resp.code in 200..499
                }
            } catch (e: Exception) {
                errMsg = "Could not reach $normalized (${e.javaClass.simpleName})."
            }

            runOnUiThread {
                btnConnectServer.isEnabled = true
                btnConnectServer.text = "Connect to Server"
                if (!ok) {
                    txtSetupError.text = errMsg
                    txtSetupError.visibility = View.VISIBLE
                    return@runOnUiThread
                }

                val prevUrl = getSavedServerUrl()
                val editor = prefs.edit().putString("server_url", normalized)
                if (prevUrl != normalized) {
                    editor.remove("saved_session_token")
                }
                editor.apply()

                serverSetupOverlay.visibility = View.GONE
                offlineOverlay.visibility = View.GONE
                splashOverlay.visibility = View.VISIBLE
                restoreSessionCookieIfMissing(normalized)
                webView.loadUrl(normalized)

                if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) !=
                    PackageManager.PERMISSION_GRANTED
                ) {
                    cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                }
            }
        }
    }

    override fun onPause() {
        super.onPause()
        persistSessionCookies()
    }

    override fun onStop() {
        super.onStop()
        persistSessionCookies()
    }

    override fun onDestroy() {
        super.onDestroy()
        bgExecutor.shutdown()
    }

    private fun persistSessionCookies() {
        val baseUrl = getSavedServerUrl()
        if (baseUrl.isBlank()) return
        try {
            val cm = CookieManager.getInstance()
            cm.flush()
            val rawCookies = cm.getCookie(baseUrl) ?: ""
            val sessionPair = rawCookies.split(";")
                .map { it.trim() }
                .firstOrNull { it.startsWith("pkm_tcg_session=") }
            if (!sessionPair.isNullOrBlank()) {
                val token = sessionPair.substringAfter("pkm_tcg_session=").trim()
                if (token.isNotEmpty()) {
                    prefs.edit().putString("saved_session_token", token).apply()
                } else {
                    prefs.edit().remove("saved_session_token").apply()
                }
            } else if (webView.url?.contains("/login") == true) {
                prefs.edit().remove("saved_session_token").apply()
            }
        } catch (_: Exception) {
            // Non-fatal
        }
    }

    private fun restoreSessionCookieIfMissing(baseUrl: String) {
        try {
            val cm = CookieManager.getInstance()
            val existing = cm.getCookie(baseUrl) ?: ""
            if (existing.contains("pkm_tcg_session=")) return
            val savedToken = prefs.getString("saved_session_token", "")?.trim() ?: ""
            if (savedToken.isEmpty()) return
            val secureAttr = if (baseUrl.startsWith("https://")) "; Secure" else ""
            val cookieStr =
                "pkm_tcg_session=$savedToken; Path=/; Max-Age=2592000; SameSite=Lax$secureAttr"
            cm.setCookie(baseUrl, cookieStr)
            cm.flush()
        } catch (_: Exception) {
            // Non-fatal
        }
    }

    private fun getSavedServerUrl(): String {
        return prefs.getString("server_url", "")?.trim()?.trimEnd('/') ?: ""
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
            showServerSetupScreen(canCancel = false)
            return
        }
        persistSessionCookies()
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
                showServerSetupScreen(canCancel = getSavedServerUrl().isNotBlank())
            }
        }
    }
}
