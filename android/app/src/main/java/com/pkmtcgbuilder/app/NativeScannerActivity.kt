package com.pkmtcgbuilder.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.view.MotionEvent
import android.view.View
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.FocusMeteringAction
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.UseCaseGroup
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

data class NativeCandidate(
    val cardId: String,
    val name: String,
    val localId: String,
    val setName: String,
    val thumbUrl: String,
    val confidence: Int,
    val matchReason: String,
    val avgGbp: Double?
)

class NativeScannerActivity : AppCompatActivity() {

    companion object {
        const val EXTRA_SERVER_URL = "server_url"
        const val EXTRA_COOKIE = "cookie"
        const val EXTRA_MODE = "mode"
    }

    private lateinit var previewView: PreviewView
    private lateinit var scanOverlay: ScanOverlayView
    private lateinit var txtStatus: TextView
    private lateinit var tabSingle: TextView
    private lateinit var tabBinder: TextView
    private lateinit var btnTorch: TextView
    private lateinit var btnCaptureScan: View
    private lateinit var shutterInner: View
    private lateinit var txtSessionCounter: TextView

    private lateinit var btnZoom1: TextView
    private lateinit var btnZoom15: TextView
    private lateinit var btnZoom2: TextView
    private lateinit var btnZoom3: TextView

    private lateinit var matchOverlay: LinearLayout
    private lateinit var imgMatchThumb: ImageView
    private lateinit var txtMatchBadge: TextView
    private lateinit var txtMatchName: TextView
    private lateinit var txtMatchMeta: TextView
    private lateinit var btnVarNormal: TextView
    private lateinit var btnVarReverse: TextView
    private lateinit var btnVarHolo: TextView
    private lateinit var txtQtyVal: TextView
    private lateinit var btnAddMatched: Button
    private lateinit var btnNextCandidate: Button

    private var serverUrl: String = ""
    private var cookieHeader: String = ""
    private var scanMode: String = "single" // "single" | "binder"
    private var torchEnabled = false
    private var busy = false
    private var addedCount = 0
    private var selectedVariant = "normal"
    private var selectedQty = 1
    private var activeZoom = 2.0f

    private var camera: Camera? = null
    private var imageCapture: ImageCapture? = null
    private lateinit var cameraExecutor: ExecutorService

    private val textRecognizer by lazy {
        TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    }

    private val httpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(45, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .build()
    }

    private var activeCandidates: List<NativeCandidate> = emptyList()
    private var activeCandidateIdx = 0

    private val cameraPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) {
                startCameraX()
            } else {
                Toast.makeText(
                    this,
                    "Camera permission is required to scan cards.",
                    Toast.LENGTH_LONG
                ).show()
                finish()
            }
        }

    @SuppressLint("ClickableViewAccessibility")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_native_scanner)

        serverUrl = intent.getStringExtra(EXTRA_SERVER_URL)?.trimEnd('/') ?: ""
        cookieHeader = intent.getStringExtra(EXTRA_COOKIE) ?: ""
        scanMode = intent.getStringExtra(EXTRA_MODE) ?: "single"

        previewView = findViewById(R.id.previewView)
        scanOverlay = findViewById(R.id.scanOverlay)
        txtStatus = findViewById(R.id.txtStatus)
        tabSingle = findViewById(R.id.tabSingle)
        tabBinder = findViewById(R.id.tabBinder)
        btnTorch = findViewById(R.id.btnTorch)
        btnCaptureScan = findViewById(R.id.btnCaptureScan)
        shutterInner = findViewById(R.id.shutterInner)
        txtSessionCounter = findViewById(R.id.txtSessionCounter)

        btnZoom1 = findViewById(R.id.btnZoom1)
        btnZoom15 = findViewById(R.id.btnZoom15)
        btnZoom2 = findViewById(R.id.btnZoom2)
        btnZoom3 = findViewById(R.id.btnZoom3)

        matchOverlay = findViewById(R.id.matchOverlay)
        imgMatchThumb = findViewById(R.id.imgMatchThumb)
        txtMatchBadge = findViewById(R.id.txtMatchBadge)
        txtMatchName = findViewById(R.id.txtMatchName)
        txtMatchMeta = findViewById(R.id.txtMatchMeta)
        btnVarNormal = findViewById(R.id.btnVarNormal)
        btnVarReverse = findViewById(R.id.btnVarReverse)
        btnVarHolo = findViewById(R.id.btnVarHolo)
        txtQtyVal = findViewById(R.id.txtQtyVal)
        btnAddMatched = findViewById(R.id.btnAddMatched)
        btnNextCandidate = findViewById(R.id.btnNextCandidate)

        cameraExecutor = Executors.newSingleThreadExecutor()

        findViewById<TextView>(R.id.btnClose).setOnClickListener { finishWithResult() }
        findViewById<TextView>(R.id.btnDismissMatch).setOnClickListener {
            matchOverlay.visibility = View.GONE
            scanOverlay.frameState = ScanOverlayView.FrameState.IDLE
        }

        tabSingle.setOnClickListener {
            if (scanMode != "single") {
                scanMode = "single"
                matchOverlay.visibility = View.GONE
                applyModeUi()
                setHardwareZoom(2.0f)
            }
        }
        tabBinder.setOnClickListener {
            if (scanMode != "binder") {
                scanMode = "binder"
                matchOverlay.visibility = View.GONE
                applyModeUi()
                setHardwareZoom(1.5f)
            }
        }

        btnTorch.setOnClickListener {
            torchEnabled = !torchEnabled
            camera?.cameraControl?.enableTorch(torchEnabled)
            btnTorch.text = if (torchEnabled) "Flash ON" else "Flash"
            btnTorch.setTextColor(
                if (torchEnabled) Color.parseColor("#10B981") else Color.parseColor("#FACC15")
            )
        }

        btnZoom1.setOnClickListener { setHardwareZoom(1.0f) }
        btnZoom15.setOnClickListener { setHardwareZoom(1.5f) }
        btnZoom2.setOnClickListener { setHardwareZoom(2.0f) }
        btnZoom3.setOnClickListener { setHardwareZoom(3.0f) }

        btnVarNormal.setOnClickListener { setVariant("normal") }
        btnVarReverse.setOnClickListener { setVariant("reverse") }
        btnVarHolo.setOnClickListener { setVariant("holo") }

        findViewById<TextView>(R.id.btnQtyMinus).setOnClickListener {
            if (selectedQty > 1) {
                selectedQty -= 1
                updateQtyUi()
            }
        }
        findViewById<TextView>(R.id.btnQtyPlus).setOnClickListener {
            if (selectedQty < 99) {
                selectedQty += 1
                updateQtyUi()
            }
        }

        btnCaptureScan.setOnClickListener {
            if (!busy) captureAndScan()
        }

        btnNextCandidate.setOnClickListener {
            if (activeCandidates.isNotEmpty()) {
                activeCandidateIdx = (activeCandidateIdx + 1) % activeCandidates.size
                renderCandidateOverlay()
            }
        }

        btnAddMatched.setOnClickListener {
            val cand = activeCandidates.getOrNull(activeCandidateIdx) ?: return@setOnClickListener
            addSingleCandidateToCollection(cand)
        }

        // True native hardware tap-to-focus metering + animated yellow ring
        previewView.setOnTouchListener { _, event ->
            if (event.action == MotionEvent.ACTION_UP) {
                scanOverlay.showFocusRing(event.x, event.y)
                val point = previewView.meteringPointFactory.createPoint(event.x, event.y)
                val action = FocusMeteringAction.Builder(
                    point,
                    FocusMeteringAction.FLAG_AF or FocusMeteringAction.FLAG_AE
                )
                    .setAutoCancelDuration(3, TimeUnit.SECONDS)
                    .build()
                camera?.cameraControl?.startFocusAndMetering(action)
                txtStatus.text = "Focused · Tap shutter to scan"
            }
            true
        }

        setVariant("normal")
        updateQtyUi()
        applyModeUi()

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            startCameraX()
        } else {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    private fun applyModeUi() {
        val isBinder = scanMode == "binder"
        scanOverlay.isBinderMode = isBinder
        scanOverlay.frameState = ScanOverlayView.FrameState.IDLE

        tabSingle.setBackgroundResource(if (!isBinder) R.drawable.bg_glass_pill else 0)
        tabSingle.setTextColor(if (!isBinder) Color.WHITE else Color.parseColor("#94A3B8"))
        tabBinder.setBackgroundResource(if (isBinder) R.drawable.bg_glass_pill else 0)
        tabBinder.setTextColor(if (isBinder) Color.WHITE else Color.parseColor("#94A3B8"))

        txtStatus.text = if (isBinder) {
            "Align 9-pocket sheet inside grid · Try 1.5×–2× zoom"
        } else {
            "Align card inside brackets · Tap anywhere to focus"
        }
    }

    private fun setVariant(v: String) {
        selectedVariant = v
        val activeColor = Color.parseColor("#38BDF8")
        val mutedColor = Color.parseColor("#94A3B8")
        btnVarNormal.setTextColor(if (v == "normal") activeColor else mutedColor)
        btnVarReverse.setTextColor(if (v == "reverse") activeColor else mutedColor)
        btnVarHolo.setTextColor(if (v == "holo") activeColor else mutedColor)
    }

    private fun updateQtyUi() {
        txtQtyVal.text = selectedQty.toString()
        btnAddMatched.text = "Add ${selectedQty}× & Scan Next"
    }

    private fun setHardwareZoom(ratio: Float) {
        activeZoom = ratio
        val state = camera?.cameraInfo?.zoomState?.value
        if (state != null) {
            val clamped = ratio.coerceIn(state.minZoomRatio, state.maxZoomRatio)
            camera?.cameraControl?.setZoomRatio(clamped)
        }
        val activeColor = Color.parseColor("#38BDF8")
        val mutedColor = Color.parseColor("#CBD5E1")
        btnZoom1.setTextColor(if (ratio < 1.25f) activeColor else mutedColor)
        btnZoom15.setTextColor(if (ratio in 1.25f..1.75f) activeColor else mutedColor)
        btnZoom2.setTextColor(if (ratio in 1.76f..2.5f) activeColor else mutedColor)
        btnZoom3.setTextColor(if (ratio > 2.5f) activeColor else mutedColor)
    }

    private fun startCameraX() {
        val providerFuture = ProcessCameraProvider.getInstance(this)
        providerFuture.addListener({
            val provider = providerFuture.get()
            val preview = Preview.Builder().build().also {
                it.setSurfaceProvider(previewView.surfaceProvider)
            }
            imageCapture = ImageCapture.Builder()
                .setCaptureMode(ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY)
                .build()

            val viewPort = previewView.viewPort
            provider.unbindAll()

            camera = if (viewPort != null) {
                val group = UseCaseGroup.Builder()
                    .addUseCase(preview)
                    .addUseCase(imageCapture!!)
                    .setViewPort(viewPort)
                    .build()
                provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, group)
            } else {
                provider.bindToLifecycle(
                    this,
                    CameraSelector.DEFAULT_BACK_CAMERA,
                    preview,
                    imageCapture!!
                )
            }

            previewView.post {
                setHardwareZoom(if (scanMode == "binder") 1.5f else 2.0f)
            }
        }, ContextCompat.getMainExecutor(this))
    }

    private fun captureAndScan() {
        val capture = imageCapture ?: return
        busy = true
        btnCaptureScan.isEnabled = false
        shutterInner.alpha = 0.45f
        scanOverlay.frameState = ScanOverlayView.FrameState.SCANNING
        txtStatus.text = if (scanMode == "binder") {
            "Capturing HD 9-pocket binder page..."
        } else {
            "Reading card with ML Kit + ZNCC..."
        }

        capture.takePicture(
            cameraExecutor,
            object : ImageCapture.OnImageCapturedCallback() {
                override fun onCaptureSuccess(image: ImageProxy) {
                    try {
                        val cropped = cropImageProxyToCutout(image)
                        image.close()
                        if (cropped == null) {
                            resetBusy("Capture failed — please try again.")
                            return
                        }
                        if (scanMode == "binder") {
                            uploadBinderPage(cropped)
                        } else {
                            runMlKitThenUploadSingle(cropped)
                        }
                    } catch (e: Exception) {
                        image.close()
                        resetBusy("Error: ${e.message}")
                    }
                }

                override fun onError(exception: ImageCaptureException) {
                    resetBusy("Camera error: ${exception.message}")
                }
            }
        )
    }

    private fun cropImageProxyToCutout(image: ImageProxy): Bitmap? {
        val buffer = image.planes[0].buffer
        val bytes = ByteArray(buffer.remaining())
        buffer.get(bytes)
        val rawBitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return null

        val rot = image.imageInfo.rotationDegrees
        val rotated = if (rot != 0) {
            val m = Matrix().apply { postRotate(rot.toFloat()) }
            Bitmap.createBitmap(rawBitmap, 0, 0, rawBitmap.width, rawBitmap.height, m, true)
        } else {
            rawBitmap
        }

        // Exact 1:1 coordinate mapping from ScanOverlayView cutout onto ViewPort-aligned capture
        val pvW = previewView.width.toFloat().coerceAtLeast(1f)
        val pvH = previewView.height.toFloat().coerceAtLeast(1f)
        val cutout = scanOverlay.getCutoutRect()

        val leftFrac = (cutout.left / pvW).coerceIn(0f, 0.9f)
        val topFrac = (cutout.top / pvH).coerceIn(0f, 0.9f)
        val widthFrac = (cutout.width() / pvW).coerceIn(0.1f, 1f - leftFrac)
        val heightFrac = (cutout.height() / pvH).coerceIn(0.1f, 1f - topFrac)

        val x = (rotated.width * leftFrac).toInt().coerceIn(0, rotated.width - 2)
        val y = (rotated.height * topFrac).toInt().coerceIn(0, rotated.height - 2)
        val w = (rotated.width * widthFrac).toInt().coerceIn(2, rotated.width - x)
        val h = (rotated.height * heightFrac).toInt().coerceIn(2, rotated.height - y)

        val cropped = Bitmap.createBitmap(rotated, x, y, w, h)
        val maxTargetW = if (scanMode == "binder") 1800 else 900
        return if (cropped.width > maxTargetW) {
            val scale = maxTargetW.toFloat() / cropped.width.toFloat()
            Bitmap.createScaledBitmap(
                cropped,
                maxTargetW,
                (cropped.height * scale).toInt().coerceAtLeast(100),
                true
            )
        } else {
            cropped
        }
    }

    private fun runMlKitThenUploadSingle(bitmap: Bitmap) {
        val inputImage = InputImage.fromBitmap(bitmap, 0)
        textRecognizer.process(inputImage)
            .addOnSuccessListener { visionText ->
                val h = bitmap.height.toFloat().coerceAtLeast(1f)
                val headerBuf = StringBuilder()
                val bodyBuf = StringBuilder()
                val footerBuf = StringBuilder()

                for (block in visionText.textBlocks) {
                    val box = block.boundingBox
                    val centerYFrac = if (box != null) (box.exactCenterY() / h) else 0.5f
                    when {
                        centerYFrac <= 0.23f -> headerBuf.append(block.text).append(" ")
                        centerYFrac >= 0.74f -> footerBuf.append(block.text).append(" ")
                        else -> bodyBuf.append(block.text).append(" ")
                    }
                }

                cameraExecutor.execute {
                    uploadSingleCard(
                        bitmap,
                        headerBuf.toString().trim(),
                        footerBuf.toString().trim(),
                        bodyBuf.toString().trim()
                    )
                }
            }
            .addOnFailureListener {
                cameraExecutor.execute {
                    uploadSingleCard(bitmap, "", "", "")
                }
            }
    }

    private fun bitmapToJpeg(bitmap: Bitmap, quality: Int = 90): ByteArray {
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, quality, out)
        return out.toByteArray()
    }

    private fun uploadSingleCard(
        bitmap: Bitmap,
        headerText: String,
        footerText: String,
        bodyText: String
    ) {
        try {
            val jpegBytes = bitmapToJpeg(bitmap, 90)
            val reqBody = MultipartBody.Builder()
                .setType(MultipartBody.FORM)
                .addFormDataPart(
                    "image",
                    "native-scan.jpg",
                    jpegBytes.toRequestBody("image/jpeg".toMediaType())
                )
                .addFormDataPart("useAiFallback", "false")
                .addFormDataPart("skipAutoCrop", "true")
                .addFormDataPart("clientOcrHeader", headerText)
                .addFormDataPart("clientOcrFooter", footerText)
                .addFormDataPart("clientOcrBody", bodyText)
                .build()

            val request = Request.Builder()
                .url("$serverUrl/api/scan")
                .header("Origin", serverUrl)
                .apply {
                    if (cookieHeader.isNotBlank()) header("Cookie", cookieHeader)
                }
                .post(reqBody)
                .build()

            httpClient.newCall(request).execute().use { resp ->
                val bodyStr = resp.body?.string() ?: ""
                if (!resp.isSuccessful) {
                    resetBusy("Server returned ${resp.code} — make sure you're logged in.")
                    return
                }
                val json = JSONObject(bodyStr)
                val arr = json.optJSONArray("candidates") ?: JSONArray()
                val parsed = mutableListOf<NativeCandidate>()
                for (i in 0 until arr.length()) {
                    val obj = arr.getJSONObject(i)
                    parsed.add(
                        NativeCandidate(
                            cardId = obj.getString("cardId"),
                            name = obj.getString("name"),
                            localId = obj.getString("localId"),
                            setName = obj.getString("setName"),
                            thumbUrl = obj.optString("thumbUrl", ""),
                            confidence = obj.optInt("confidence", 0),
                            matchReason = obj.optString("matchReason", "Local Match"),
                            avgGbp = if (obj.isNull("avgGbp")) null else obj.optDouble("avgGbp")
                        )
                    )
                }

                runOnUiThread {
                    busy = false
                    btnCaptureScan.isEnabled = true
                    shutterInner.alpha = 1f
                    if (parsed.isEmpty()) {
                        scanOverlay.frameState = ScanOverlayView.FrameState.IDLE
                        txtStatus.text = "No match — try 2× zoom & tap card to focus"
                    } else {
                        vibrateLight()
                        scanOverlay.frameState = ScanOverlayView.FrameState.MATCHED
                        activeCandidates = parsed
                        activeCandidateIdx = 0
                        selectedQty = 1
                        updateQtyUi()
                        renderCandidateOverlay()
                        txtStatus.text = "Matched! Confirm or tap Next"
                    }
                }
            }
        } catch (e: Exception) {
            resetBusy("Upload failed: ${e.message}")
        }
    }

    private fun renderCandidateOverlay() {
        val cand = activeCandidates.getOrNull(activeCandidateIdx) ?: return
        txtMatchBadge.text = "${cand.confidence}% · ${cand.matchReason}"
        txtMatchName.text = cand.name
        val pricePart = cand.avgGbp?.let { " · £${String.format("%.2f", it)}" } ?: ""
        txtMatchMeta.text = "${cand.setName} · #${cand.localId}$pricePart"
        btnNextCandidate.visibility = if (activeCandidates.size > 1) View.VISIBLE else View.GONE
        btnNextCandidate.text = "Next (${activeCandidateIdx + 1}/${activeCandidates.size})"
        matchOverlay.visibility = View.VISIBLE
        loadThumbAsync(cand.thumbUrl)
    }

    private fun loadThumbAsync(rawUrl: String) {
        imgMatchThumb.setImageDrawable(null)
        if (rawUrl.isBlank()) return
        val fullUrl = if (rawUrl.startsWith("http")) rawUrl else "$serverUrl$rawUrl"
        cameraExecutor.execute {
            try {
                val req = Request.Builder()
                    .url(fullUrl)
                    .apply {
                        if (cookieHeader.isNotBlank()) header("Cookie", cookieHeader)
                    }
                    .get()
                    .build()
                httpClient.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) return@use
                    val bytes = resp.body?.bytes() ?: return@use
                    val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return@use
                    runOnUiThread {
                        imgMatchThumb.setImageBitmap(bmp)
                    }
                }
            } catch (_: Exception) {
                // Non-fatal
            }
        }
    }

    private fun addSingleCandidateToCollection(cand: NativeCandidate) {
        btnAddMatched.isEnabled = false
        cameraExecutor.execute {
            try {
                val payload = JSONObject().apply {
                    put("cardId", cand.cardId)
                    put("variant", selectedVariant)
                    put("condition", "NM")
                    put("quantity", selectedQty)
                }
                val request = Request.Builder()
                    .url("$serverUrl/api/collection")
                    .header("Origin", serverUrl)
                    .apply {
                        if (cookieHeader.isNotBlank()) header("Cookie", cookieHeader)
                    }
                    .post(payload.toString().toRequestBody("application/json".toMediaType()))
                    .build()

                httpClient.newCall(request).execute().use { resp ->
                    runOnUiThread {
                        btnAddMatched.isEnabled = true
                        if (resp.isSuccessful) {
                            addedCount += selectedQty
                            txtSessionCounter.text = "$addedCount added"
                            vibrateLight()
                            matchOverlay.visibility = View.GONE
                            scanOverlay.frameState = ScanOverlayView.FrameState.IDLE
                            txtStatus.text = "Added ${selectedQty}× ${cand.name}!"
                        } else {
                            Toast.makeText(this, "Failed to add card (${resp.code})", Toast.LENGTH_SHORT).show()
                        }
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    btnAddMatched.isEnabled = true
                    Toast.makeText(this, "Error: ${e.message}", Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    private fun uploadBinderPage(bitmap: Bitmap) {
        try {
            val jpegBytes = bitmapToJpeg(bitmap, 92)
            val reqBody = MultipartBody.Builder()
                .setType(MultipartBody.FORM)
                .addFormDataPart(
                    "image",
                    "native-binder.jpg",
                    jpegBytes.toRequestBody("image/jpeg".toMediaType())
                )
                .addFormDataPart("layout", "3x3")
                .build()

            val request = Request.Builder()
                .url("$serverUrl/api/scan/binder")
                .header("Origin", serverUrl)
                .apply {
                    if (cookieHeader.isNotBlank()) header("Cookie", cookieHeader)
                }
                .post(reqBody)
                .build()

            httpClient.newCall(request).execute().use { resp ->
                val bodyStr = resp.body?.string() ?: ""
                if (!resp.isSuccessful) {
                    resetBusy("Binder scan error (${resp.code})")
                    return
                }
                val json = JSONObject(bodyStr)
                val slots = json.optJSONArray("slots") ?: JSONArray()
                val matched = mutableListOf<Pair<Int, NativeCandidate>>()
                for (i in 0 until slots.length()) {
                    val slot = slots.getJSONObject(i)
                    if (slot.optBoolean("isEmpty", false)) continue
                    val cands = slot.optJSONArray("candidates") ?: continue
                    if (cands.length() == 0) continue
                    val top = cands.getJSONObject(0)
                    matched.add(
                        (i + 1) to NativeCandidate(
                            cardId = top.getString("cardId"),
                            name = top.getString("name"),
                            localId = top.getString("localId"),
                            setName = top.getString("setName"),
                            thumbUrl = top.optString("thumbUrl", ""),
                            confidence = top.optInt("confidence", 0),
                            matchReason = top.optString("matchReason", ""),
                            avgGbp = if (top.isNull("avgGbp")) null else top.optDouble("avgGbp")
                        )
                    )
                }

                runOnUiThread {
                    busy = false
                    btnCaptureScan.isEnabled = true
                    shutterInner.alpha = 1f
                    scanOverlay.frameState = ScanOverlayView.FrameState.IDLE
                    if (matched.isEmpty()) {
                        txtStatus.text = "No pockets matched — try 1.5× zoom & flat lighting"
                        return@runOnUiThread
                    }
                    vibrateLight()
                    val labels = matched.map { (pocketNum, c) ->
                        "#$pocketNum: ${c.name} (${c.setName} #${c.localId} · ${c.confidence}%)"
                    }.toTypedArray()
                    val checked = BooleanArray(matched.size) { idx ->
                        matched[idx].second.confidence >= 55
                    }

                    AlertDialog.Builder(this)
                        .setTitle("9-Pocket Matches (${matched.size}/9)")
                        .setMultiChoiceItems(labels, checked) { _, which, isChecked ->
                            checked[which] = isChecked
                        }
                        .setPositiveButton("Add Selected") { _, _ ->
                            val picked = matched.filterIndexed { idx, _ -> checked[idx] }
                                .map { it.second }
                            if (picked.isNotEmpty()) bulkAddBinderCards(picked)
                        }
                        .setNegativeButton("Retake", null)
                        .show()
                }
            }
        } catch (e: Exception) {
            resetBusy("Binder upload failed: ${e.message}")
        }
    }

    private fun bulkAddBinderCards(cards: List<NativeCandidate>) {
        cameraExecutor.execute {
            try {
                val items = JSONArray()
                for (c in cards) {
                    items.put(
                        JSONObject().apply {
                            put("cardId", c.cardId)
                            put("variant", "normal")
                            put("condition", "NM")
                            put("isGraded", false)
                            put("quantity", 1)
                        }
                    )
                }
                val payload = JSONObject().put("items", items)
                val request = Request.Builder()
                    .url("$serverUrl/api/collection/bulk")
                    .header("Origin", serverUrl)
                    .apply {
                        if (cookieHeader.isNotBlank()) header("Cookie", cookieHeader)
                    }
                    .post(payload.toString().toRequestBody("application/json".toMediaType()))
                    .build()

                httpClient.newCall(request).execute().use { resp ->
                    runOnUiThread {
                        if (resp.isSuccessful) {
                            addedCount += cards.size
                            txtSessionCounter.text = "$addedCount added"
                            vibrateLight()
                            txtStatus.text = "Added ${cards.size} binder cards!"
                        } else {
                            Toast.makeText(this, "Bulk save failed (${resp.code})", Toast.LENGTH_SHORT).show()
                        }
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    Toast.makeText(this, "Error: ${e.message}", Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    private fun resetBusy(message: String) {
        runOnUiThread {
            busy = false
            btnCaptureScan.isEnabled = true
            shutterInner.alpha = 1f
            scanOverlay.frameState = ScanOverlayView.FrameState.IDLE
            txtStatus.text = message
        }
    }

    @Suppress("DEPRECATION")
    private fun vibrateLight() {
        try {
            val v = getSystemService(VIBRATOR_SERVICE) as? Vibrator ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                v.vibrate(VibrationEffect.createOneShot(35, VibrationEffect.DEFAULT_AMPLITUDE))
            } else {
                v.vibrate(35)
            }
        } catch (_: Exception) {
            // Non-fatal
        }
    }

    private fun finishWithResult() {
        setResult(if (addedCount > 0) RESULT_OK else RESULT_CANCELED)
        finish()
    }

    override fun onDestroy() {
        super.onDestroy()
        cameraExecutor.shutdown()
        textRecognizer.close()
    }
}
