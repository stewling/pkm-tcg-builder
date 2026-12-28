package com.pkmtcgbuilder.app

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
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
import com.google.android.material.floatingactionbutton.FloatingActionButton

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var filePathCallback: ValueCallback<Array<Uri>>? = null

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

    private val nativeScannerLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode == RESULT_OK) {
                // Reload current page if cards were added during the native scan session
                webView.reload()
            }
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webView)
        val fabScan: FloatingActionButton = findViewById(R.id.btnNativeScanQuick)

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
            userAgentString = "$userAgentString PkmTcgAndroid/1.0"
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
                // Open external UK retailer links (Cardmarket, Chaos Cards, etc.) in external browser
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                    true
                } catch (_: Exception) {
                    false
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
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

        fabScan.setOnClickListener {
            launchNativeScanner("single")
        }
        fabScan.setOnLongClickListener {
            promptForServerUrl(isInitial = false)
            true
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
            .setMessage("Enter the URL of your self-hosted PKM TCG Builder server (long-press the camera button anytime to change it):")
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
            }

        if (!isInitial) {
            dialog.setNegativeButton("Cancel", null)
        }
        dialog.show()
    }

    private fun launchNativeScanner(mode: String) {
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
    }
}
