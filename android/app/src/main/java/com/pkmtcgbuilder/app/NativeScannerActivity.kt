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
import android.view.Gravity
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.View
import android.widget.Button
import android.widget.CheckBox
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.FocusMeteringAction
import androidx.camera.core.ImageAnalysis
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
import java.util.concurrent.atomic.AtomicBoolean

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
    private lateinit var shutterFlashView: View
    private lateinit var txtStatus: TextView
    private lateinit var tabSingle: TextView
    private lateinit var tabBinder: TextView
    private lateinit var btnTorch: TextView
    private lateinit var btnCaptureScan: View
    private lateinit var shutterInner: View
    private lateinit var txtSessionCounter: TextView
    private lateinit var btnAutoToggle: TextView

    private lateinit var capturedPreviewOverlay: View
    private lateinit var imgFrozenPreview: ImageView
    private lateinit var txtCapturedTitle: TextView
    private lateinit var txtCapturedSub: TextView
    private lateinit var btnCancelScan: TextView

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

    private lateinit var binderReviewOverlay: LinearLayout
    private lateinit var txtBinderReviewTitle: TextView
    private lateinit var binderReviewList: LinearLayout
    private lateinit var btnAddSelectedBinder: Button

    private var serverUrl: String = ""
    private var cookieHeader: String = ""
    private var scanMode: String = "single" // "single" | "binder"
    private var torchEnabled = false
    private var autoScanMode = 1 // 0 = Manual, 1 = Auto (confirm), 2 = Hands-Free Auto-Add (>=90%)
    private var busy = false
    private var scanGeneration = 0
    private var addedCount = 0
    private var selectedVariant = "normal"
    private var selectedQty = 1
    private var activeZoom = 2.0f

    // Continuous ML Kit Auto-Scan (Barcode-Style) stability & cooldown state
    private val analyzingFrame = AtomicBoolean(false)
    private var lastAutoAnalyzeMs = 0L
    private var lastAutoSignature = ""
    private var pendingStableSig = ""
    private var stableFrameCount = 0
    private var lastAutoTriggerMs = 0L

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
    private var binderReviewItems: MutableList<Pair<NativeCandidate, Boolean>> = mutableListOf()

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
        shutterFlashView = findViewById(R.id.shutterFlashView)
        txtStatus = findViewById(R.id.txtStatus)
        tabSingle = findViewById(R.id.tabSingle)
        tabBinder = findViewById(R.id.tabBinder)
        btnTorch = findViewById(R.id.btnTorch)
        btnCaptureScan = findViewById(R.id.btnCaptureScan)
        shutterInner = findViewById(R.id.shutterInner)
        txtSessionCounter = findViewById(R.id.txtSessionCounter)
        btnAutoToggle = findViewById(R.id.btnAutoToggle)

        capturedPreviewOverlay = findViewById(R.id.capturedPreviewOverlay)
        imgFrozenPreview = findViewById(R.id.imgFrozenPreview)
        txtCapturedTitle = findViewById(R.id.txtCapturedTitle)
        txtCapturedSub = findViewById(R.id.txtCapturedSub)
        btnCancelScan = findViewById(R.id.btnCancelScan)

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

        binderReviewOverlay = findViewById(R.id.binderReviewOverlay)
        txtBinderReviewTitle = findViewById(R.id.txtBinderReviewTitle)
        binderReviewList = findViewById(R.id.binderReviewList)
        btnAddSelectedBinder = findViewById(R.id.btnAddSelectedBinder)

        cameraExecutor = Executors.newSingleThreadExecutor()

        findViewById<TextView>(R.id.btnClose).setOnClickListener { finishWithResult() }
        btnCancelScan.setOnClickListener {
            scanGeneration += 1
            capturedPreviewOverlay.visibility = View.GONE
            imgFrozenPreview.setImageDrawable(null)
            busy = false
            btnCaptureScan.isEnabled = true
            shutterInner.alpha = 1f
            scanOverlay.frameState = ScanOverlayView.FrameState.IDLE
            lastAutoTriggerMs = System.currentTimeMillis()
            txtStatus.text = "Scan cancelled — ready to retake"
        }
        findViewById<TextView>(R.id.btnDismissMatch).setOnClickListener {
            matchOverlay.visibility = View.GONE
            scanOverlay.frameState = ScanOverlayView.FrameState.IDLE
            lastAutoTriggerMs = System.currentTimeMillis()
        }
        findViewById<TextView>(R.id.btnCloseBinderReview).setOnClickListener {
            binderReviewOverlay.visibility = View.GONE
        }
        btnAddSelectedBinder.setOnClickListener {
            val picked = binderReviewItems.filter { it.second }.map { it.first }
            if (picked.isNotEmpty()) {
                binderReviewOverlay.visibility = View.GONE
                bulkAddBinderCards(picked)
            }
        }

        tabSingle.setOnClickListener {
            if (scanMode != "single") {
                scanMode = "single"
                matchOverlay.visibility = View.GONE
                binderReviewOverlay.visibility = View.GONE
                applyModeUi()
                setHardwareZoom(2.0f)
            }
        }
        tabBinder.setOnClickListener {
            if (scanMode != "binder") {
                scanMode = "binder"
                matchOverlay.visibility = View.GONE
                binderReviewOverlay.visibility = View.GONE
                applyModeUi()
                setHardwareZoom(1.5f)
            }
        }

        btnAutoToggle.setOnClickListener {
            autoScanMode = (autoScanMode + 1) % 3
            stableFrameCount = 0
            pendingStableSig = ""
            applyAutoToggleUi()
            applyModeUi()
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

        // Smooth native Pinch-to-Zoom + Tap-to-Focus metering
        val scaleDetector = ScaleGestureDetector(
            this,
            object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
                override fun onScale(detector: ScaleGestureDetector): Boolean {
                    val state = camera?.cameraInfo?.zoomState?.value ?: return false
                    val nextZoom = (state.zoomRatio * detector.scaleFactor)
                        .coerceIn(state.minZoomRatio, state.maxZoomRatio.coerceAtMost(4.5f))
                    setHardwareZoom(nextZoom)
                    return true
                }
            }
        )

        previewView.setOnTouchListener { _, event ->
            scaleDetector.onTouchEvent(event)
            if (event.action == MotionEvent.ACTION_UP && !scaleDetector.isInProgress) {
                scanOverlay.showFocusRing(event.x, event.y)
                val point = previewView.meteringPointFactory.createPoint(event.x, event.y)
                val action = FocusMeteringAction.Builder(
                    point,
                    FocusMeteringAction.FLAG_AF or FocusMeteringAction.FLAG_AE
                )
                    .setAutoCancelDuration(3, TimeUnit.SECONDS)
                    .build()
                camera?.cameraControl?.startFocusAndMetering(action)
                txtStatus.text = "Focused (${String.format("%.1f", activeZoom)}×)"
            }
            true
        }

        setVariant("normal")
        updateQtyUi()
        applyAutoToggleUi()
        applyModeUi()

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            startCameraX()
        } else {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    private fun applyAutoToggleUi() {
        val showAuto = scanMode == "single"
        btnAutoToggle.visibility = if (showAuto) View.VISIBLE else View.INVISIBLE
        when (autoScanMode) {
            2 -> {
                btnAutoToggle.text = "⚡ Auto-Add"
                btnAutoToggle.setBackgroundResource(R.drawable.bg_pill_active)
                btnAutoToggle.setTextColor(Color.parseColor("#10B981"))
            }
            1 -> {
                btnAutoToggle.text = "⚡ Auto ON"
                btnAutoToggle.setBackgroundResource(R.drawable.bg_pill_active)
                btnAutoToggle.setTextColor(Color.parseColor("#38BDF8"))
            }
            else -> {
                btnAutoToggle.text = "Manual"
                btnAutoToggle.setBackgroundResource(R.drawable.bg_glass_pill)
                btnAutoToggle.setTextColor(Color.parseColor("#94A3B8"))
            }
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
        applyAutoToggleUi()

        txtStatus.text = when {
            isBinder -> "Align 9-pocket sheet inside grid · Tap shutter to scan"
            autoScanMode == 2 -> "Hands-Free Auto-Add ON · Hold card steady (≥90% auto-saves)"
            autoScanMode == 1 -> "Auto-Scan ON · Hold card steady in frame"
            else -> "Manual mode · Align card & tap shutter"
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
            activeZoom = clamped
            camera?.cameraControl?.setZoomRatio(clamped)
        }
        val activeColor = Color.parseColor("#38BDF8")
        val mutedColor = Color.parseColor("#CBD5E1")
        btnZoom1.setTextColor(if (activeZoom < 1.25f) activeColor else mutedColor)
        btnZoom15.setTextColor(if (activeZoom in 1.25f..1.75f) activeColor else mutedColor)
        btnZoom2.setTextColor(if (activeZoom in 1.76f..2.5f) activeColor else mutedColor)
        btnZoom3.setTextColor(if (activeZoom > 2.5f) activeColor else mutedColor)
    }

    @androidx.annotation.OptIn(ExperimentalGetImage::class)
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

            // Lightweight live ML Kit trigger for Continuous Auto-Scan in Single Card mode
            val imageAnalysis = ImageAnalysis.Builder()
                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                .build()
                .also { analysis ->
                    analysis.setAnalyzer(cameraExecutor) { proxy ->
                        processLiveAutoFrame(proxy)
                    }
                }

            val viewPort = previewView.viewPort
            provider.unbindAll()

            camera = if (viewPort != null) {
                val group = UseCaseGroup.Builder()
                    .addUseCase(preview)
                    .addUseCase(imageCapture!!)
                    .addUseCase(imageAnalysis)
                    .setViewPort(viewPort)
                    .build()
                provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, group)
            } else {
                provider.bindToLifecycle(
                    this,
                    CameraSelector.DEFAULT_BACK_CAMERA,
                    preview,
                    imageCapture!!,
                    imageAnalysis
                )
            }

            previewView.post {
                setHardwareZoom(if (scanMode == "binder") 1.5f else 2.0f)
            }
        }, ContextCompat.getMainExecutor(this))
    }

    @ExperimentalGetImage
    private fun processLiveAutoFrame(imageProxy: ImageProxy) {
        val now = System.currentTimeMillis()
        if (
            scanMode != "single" ||
            autoScanMode == 0 ||
            busy ||
            capturedPreviewOverlay.visibility == View.VISIBLE ||
            matchOverlay.visibility == View.VISIBLE ||
            binderReviewOverlay.visibility == View.VISIBLE ||
            now - lastAutoAnalyzeMs < 480L ||
            now - lastAutoTriggerMs < 1800L ||
            !analyzingFrame.compareAndSet(false, true)
        ) {
            imageProxy.close()
            return
        }

        lastAutoAnalyzeMs = now
        val mediaImage = imageProxy.image
        if (mediaImage == null) {
            analyzingFrame.set(false)
            imageProxy.close()
            return
        }

        val rot = imageProxy.imageInfo.rotationDegrees
        val uprightW = (if (rot == 90 || rot == 270) imageProxy.height else imageProxy.width)
            .toFloat().coerceAtLeast(1f)
        val uprightH = (if (rot == 90 || rot == 270) imageProxy.width else imageProxy.height)
            .toFloat().coerceAtLeast(1f)

        val inputImage = InputImage.fromMediaImage(mediaImage, rot)
        textRecognizer.process(inputImage)
            .addOnSuccessListener { visionText ->
                // Inspect ONLY text lines inside the central card cutout so neighboring binder cards don't trigger!
                val centerText = StringBuilder()
                for (block in visionText.textBlocks) {
                    for (line in block.lines) {
                        val box = line.boundingBox ?: continue
                        val cxFrac = box.exactCenterX() / uprightW
                        val cyFrac = box.exactCenterY() / uprightH
                        if (cxFrac in 0.14f..0.86f && cyFrac in 0.12f..0.86f) {
                            centerText.append(line.text).append(" ")
                        }
                    }
                }
                val raw = centerText.toString().trim()

                // Trigger automatic HD scan when ML Kit cleanly sees Pokemon card markers inside the cutout
                val looksLikeCard = Regex(
                    """(\bHP\s*\d{2,3}\b|\b\d{2,3}\s*HP\b|\b\d{1,3}\s*/\s*\d{2,3}\b|\b(?:MEP|SVP|SWSH|SM|XY|BW)\s*(?:EN\s*)?\d{1,3}\b|\b(?:BASIC|STAGE\s*[12]|TRAINER|SUPPORTER|ITEM|STADIUM|ENERGY)\b)""",
                    RegexOption.IGNORE_CASE
                ).containsMatchIn(raw)

                val sig = raw.lowercase().replace(Regex("[^a-z0-9]"), "").take(24)

                if (!looksLikeCard || sig.length < 6) {
                    // Card left the frame — reset so scanning a 2nd copy of the same card works immediately!
                    stableFrameCount = 0
                    pendingStableSig = ""
                    lastAutoSignature = ""
                    return@addOnSuccessListener
                }

                // Skip re-scanning the exact same card while it hasn't moved away yet
                if (sig == lastAutoSignature) {
                    return@addOnSuccessListener
                }

                // Wait for 2 consecutive sharp frames (~480ms apart) so we never snap blurry mid-motion!
                val sharesPrefix = pendingStableSig.length >= 4 &&
                    (sig.startsWith(pendingStableSig.take(4)) || pendingStableSig.startsWith(sig.take(4)))
                if (sharesPrefix) {
                    stableFrameCount += 1
                } else {
                    pendingStableSig = sig
                    stableFrameCount = 1
                    runOnUiThread {
                        if (!busy && matchOverlay.visibility != View.VISIBLE) {
                            txtStatus.text = "Card detected — hold steady..."
                        }
                    }
                }

                if (stableFrameCount >= 2 && !busy) {
                    lastAutoSignature = sig
                    stableFrameCount = 0
                    pendingStableSig = ""
                    lastAutoTriggerMs = System.currentTimeMillis()
                    runOnUiThread {
                        if (!busy && matchOverlay.visibility != View.VISIBLE) {
                            captureAndScan(isAutoTrigger = true)
                        }
                    }
                }
            }
            .addOnCompleteListener {
                analyzingFrame.set(false)
                imageProxy.close()
            }
    }

    private fun triggerShutterFlash() {
        shutterFlashView.animate().cancel()
        shutterFlashView.alpha = 0.78f
        shutterFlashView.visibility = View.VISIBLE
        shutterFlashView.animate()
            .alpha(0f)
            .setDuration(180L)
            .withEndAction { shutterFlashView.visibility = View.GONE }
            .start()
    }

    private fun captureAndScan(isAutoTrigger: Boolean = false) {
        val capture = imageCapture ?: return
        val gen = ++scanGeneration
        val modeAtCapture = scanMode
        busy = true
        btnCaptureScan.isEnabled = false
        shutterInner.alpha = 0.45f
        scanOverlay.frameState = ScanOverlayView.FrameState.SCANNING
        txtStatus.text = when {
            modeAtCapture == "binder" -> "Snapping HD 9-pocket binder photo..."
            isAutoTrigger -> "⚡ Card locked — matching..."
            else -> "Snapping & matching card..."
        }

        capture.takePicture(
            cameraExecutor,
            object : ImageCapture.OnImageCapturedCallback() {
                override fun onCaptureSuccess(image: ImageProxy) {
                    try {
                        val cropped = cropImageProxyToCutout(image)
                        image.close()
                        if (gen != scanGeneration) return
                        if (cropped == null) {
                            resetBusy("Capture failed — please try again.", gen)
                            return
                        }

                        runOnUiThread {
                            if (gen != scanGeneration) return@runOnUiThread
                            if (modeAtCapture == "binder") {
                                // In 9-Pocket Binder mode, freeze the captured photo full-screen with
                                // an unmistakable "You can lower your phone" progress card!
                                triggerShutterFlash()
                                vibrateLight()
                                imgFrozenPreview.setImageBitmap(cropped)
                                txtCapturedTitle.text = "Binder Photo Captured!"
                                txtCapturedSub.text = "Step 1/2 · Reading card text across 9 pockets..."
                                capturedPreviewOverlay.visibility = View.VISIBLE
                            } else {
                                // In Single Card mode (barcode-style), keep the live viewfinder snappy
                                // with a subtle shutter flash and glowing status pill!
                                if (!isAutoTrigger) triggerShutterFlash()
                                txtStatus.text = if (isAutoTrigger) {
                                    "⚡ Matching card..."
                                } else {
                                    "Matching card..."
                                }
                            }
                        }

                        if (modeAtCapture == "binder") {
                            runMlKitThenUploadBinder(cropped, gen)
                        } else {
                            runMlKitThenUploadSingle(cropped, gen, isAutoTrigger)
                        }
                    } catch (e: Exception) {
                        image.close()
                        resetBusy("Error: ${e.message}", gen)
                    }
                }

                override fun onError(exception: ImageCaptureException) {
                    resetBusy("Camera error: ${exception.message}", gen)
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

    private fun runMlKitThenUploadSingle(bitmap: Bitmap, gen: Int, isAutoTrigger: Boolean) {
        val inputImage = InputImage.fromBitmap(bitmap, 0)
        textRecognizer.process(inputImage)
            .addOnSuccessListener { visionText ->
                if (gen != scanGeneration) return@addOnSuccessListener
                val h = bitmap.height.toFloat().coerceAtLeast(1f)
                val headerBuf = StringBuilder()
                val bodyBuf = StringBuilder()
                val footerBuf = StringBuilder()

                for (block in visionText.textBlocks) {
                    for (line in block.lines) {
                        val box = line.boundingBox ?: block.boundingBox
                        val centerYFrac = if (box != null) (box.exactCenterY() / h) else 0.5f
                        when {
                            centerYFrac <= 0.23f -> headerBuf.append(line.text).append(" ")
                            centerYFrac >= 0.74f -> footerBuf.append(line.text).append(" ")
                            else -> bodyBuf.append(line.text).append(" ")
                        }
                    }
                }

                cameraExecutor.execute {
                    uploadSingleCard(
                        bitmap,
                        headerBuf.toString().trim(),
                        footerBuf.toString().trim(),
                        bodyBuf.toString().trim(),
                        gen,
                        isAutoTrigger
                    )
                }
            }
            .addOnFailureListener {
                if (gen != scanGeneration) return@addOnFailureListener
                cameraExecutor.execute {
                    uploadSingleCard(bitmap, "", "", "", gen, isAutoTrigger)
                }
            }
    }

    private fun runMlKitThenUploadBinder(bitmap: Bitmap, gen: Int) {
        val inputImage = InputImage.fromBitmap(bitmap, 0)
        textRecognizer.process(inputImage)
            .addOnSuccessListener { visionText ->
                if (gen != scanGeneration) return@addOnSuccessListener
                val w = bitmap.width.toFloat().coerceAtLeast(1f)
                val h = bitmap.height.toFloat().coerceAtLeast(1f)
                val cellH = h / 3f

                val headers = Array(9) { StringBuilder() }
                val bodies = Array(9) { StringBuilder() }
                val footers = Array(9) { StringBuilder() }

                // Bucket individual ML Kit lines (not merged blocks) into their exact 3x3 pocket
                // so adjacent cards' names/HP never bleed across pocket seams!
                for (block in visionText.textBlocks) {
                    for (line in block.lines) {
                        val box = line.boundingBox ?: continue
                        val cx = box.exactCenterX()
                        val cy = box.exactCenterY()
                        val col = ((cx / w) * 3f).toInt().coerceIn(0, 2)
                        val row = ((cy / h) * 3f).toInt().coerceIn(0, 2)
                        val slotIdx = row * 3 + col
                        val localYFrac = ((cy - row * cellH) / cellH).coerceIn(0f, 1f)
                        when {
                            localYFrac <= 0.25f -> headers[slotIdx].append(line.text).append(" ")
                            localYFrac >= 0.72f -> footers[slotIdx].append(line.text).append(" ")
                            else -> bodies[slotIdx].append(line.text).append(" ")
                        }
                    }
                }

                val pocketsJson = JSONArray()
                for (i in 0 until 9) {
                    pocketsJson.put(
                        JSONObject().apply {
                            put("headerText", headers[i].toString().trim())
                            put("bodyText", bodies[i].toString().trim())
                            put("footerText", footers[i].toString().trim())
                        }
                    )
                }

                runOnUiThread {
                    if (gen == scanGeneration) {
                        txtCapturedSub.text = "Step 2/2 · Matching 9 pockets against UK database..."
                    }
                }

                cameraExecutor.execute {
                    uploadBinderPage(bitmap, pocketsJson.toString(), gen)
                }
            }
            .addOnFailureListener {
                if (gen != scanGeneration) return@addOnFailureListener
                runOnUiThread {
                    if (gen == scanGeneration) {
                        txtCapturedSub.text = "Step 2/2 · Matching 9 pockets against UK database..."
                    }
                }
                cameraExecutor.execute {
                    uploadBinderPage(bitmap, "", gen)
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
        bodyText: String,
        gen: Int,
        isAutoTrigger: Boolean
    ) {
        try {
            if (gen != scanGeneration) return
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
                if (gen != scanGeneration) return
                val bodyStr = resp.body?.string() ?: ""
                if (!resp.isSuccessful) {
                    resetBusy("Server returned ${resp.code} — make sure you're logged in.", gen)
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
                    if (gen != scanGeneration) return@runOnUiThread
                    capturedPreviewOverlay.visibility = View.GONE
                    imgFrozenPreview.setImageDrawable(null)
                    busy = false
                    btnCaptureScan.isEnabled = true
                    shutterInner.alpha = 1f
                    if (parsed.isEmpty()) {
                        scanOverlay.frameState = ScanOverlayView.FrameState.IDLE
                        lastAutoSignature = ""
                        txtStatus.text = if (isAutoTrigger) {
                            "Auto-Scan ON · Adjust lighting or tap card to focus"
                        } else {
                            "No match — adjust lighting & tap card to focus"
                        }
                    } else {
                        val top = parsed[0]
                        // Hands-Free Auto-Add (Barcode Mode): immediately add high-certainty (>=90%) matches!
                        if (isAutoTrigger && autoScanMode == 2 && top.confidence >= 90) {
                            vibrateLight()
                            scanOverlay.frameState = ScanOverlayView.FrameState.MATCHED
                            txtStatus.text = "✓ Auto-Adding ${top.name} (#${top.localId})..."
                            selectedQty = 1
                            addSingleCandidateToCollection(top, isHandsFreeAuto = true)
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
            }
        } catch (e: Exception) {
            resetBusy("Upload failed: ${e.message}", gen)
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
        loadThumbInto(imgMatchThumb, cand.thumbUrl)
    }

    private fun loadThumbInto(target: ImageView, rawUrl: String) {
        target.setImageDrawable(null)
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
                        target.setImageBitmap(bmp)
                    }
                }
            } catch (_: Exception) {
                // Non-fatal
            }
        }
    }

    private fun addSingleCandidateToCollection(
        cand: NativeCandidate,
        isHandsFreeAuto: Boolean = false
    ) {
        btnAddMatched.isEnabled = false
        val qtyToAdd = if (isHandsFreeAuto) 1 else selectedQty
        val variantToAdd = if (isHandsFreeAuto) "normal" else selectedVariant
        cameraExecutor.execute {
            try {
                val payload = JSONObject().apply {
                    put("cardId", cand.cardId)
                    put("variant", variantToAdd)
                    put("condition", "NM")
                    put("quantity", qtyToAdd)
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
                            addedCount += qtyToAdd
                            txtSessionCounter.text = "$addedCount added"
                            vibrateLight()
                            matchOverlay.visibility = View.GONE
                            lastAutoTriggerMs = System.currentTimeMillis()
                            if (isHandsFreeAuto) {
                                txtStatus.text = "✓ Auto-Added ${cand.name} #${cand.localId} · Slide next card!"
                                previewView.postDelayed({
                                    if (!busy && matchOverlay.visibility != View.VISIBLE) {
                                        scanOverlay.frameState = ScanOverlayView.FrameState.IDLE
                                    }
                                }, 900L)
                            } else {
                                scanOverlay.frameState = ScanOverlayView.FrameState.IDLE
                                txtStatus.text = "Added ${qtyToAdd}× ${cand.name}! Slide next card..."
                            }
                        } else {
                            scanOverlay.frameState = ScanOverlayView.FrameState.IDLE
                            Toast.makeText(this, "Failed to add card (${resp.code})", Toast.LENGTH_SHORT).show()
                        }
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    btnAddMatched.isEnabled = true
                    scanOverlay.frameState = ScanOverlayView.FrameState.IDLE
                    Toast.makeText(this, "Error: ${e.message}", Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    private fun uploadBinderPage(bitmap: Bitmap, clientPocketOcrJson: String, gen: Int) {
        try {
            if (gen != scanGeneration) return
            val jpegBytes = bitmapToJpeg(bitmap, 92)
            val bodyBuilder = MultipartBody.Builder()
                .setType(MultipartBody.FORM)
                .addFormDataPart(
                    "image",
                    "native-binder.jpg",
                    jpegBytes.toRequestBody("image/jpeg".toMediaType())
                )
                .addFormDataPart("layout", "3x3")
            if (clientPocketOcrJson.isNotBlank()) {
                bodyBuilder.addFormDataPart("clientPocketOcrJson", clientPocketOcrJson)
            }
            val reqBody = bodyBuilder.build()

            val request = Request.Builder()
                .url("$serverUrl/api/scan/binder")
                .header("Origin", serverUrl)
                .apply {
                    if (cookieHeader.isNotBlank()) header("Cookie", cookieHeader)
                }
                .post(reqBody)
                .build()

            httpClient.newCall(request).execute().use { resp ->
                if (gen != scanGeneration) return
                val bodyStr = resp.body?.string() ?: ""
                if (!resp.isSuccessful) {
                    resetBusy("Binder scan error (${resp.code})", gen)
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
                    if (gen != scanGeneration) return@runOnUiThread
                    capturedPreviewOverlay.visibility = View.GONE
                    imgFrozenPreview.setImageDrawable(null)
                    busy = false
                    btnCaptureScan.isEnabled = true
                    shutterInner.alpha = 1f
                    scanOverlay.frameState = ScanOverlayView.FrameState.IDLE
                    if (matched.isEmpty()) {
                        txtStatus.text = "No pockets matched — hold flat in even lighting"
                        return@runOnUiThread
                    }
                    vibrateLight()
                    showBinderReviewSheet(matched)
                }
            }
        } catch (e: Exception) {
            resetBusy("Binder upload failed: ${e.message}", gen)
        }
    }

    private fun showBinderReviewSheet(matched: List<Pair<Int, NativeCandidate>>) {
        binderReviewItems = matched.map { (_, c) -> c to (c.confidence >= 55) }.toMutableList()
        txtBinderReviewTitle.text = "9-Pocket Matches (${matched.size}/9)"
        binderReviewList.removeAllViews()

        val dp = resources.displayMetrics.density
        matched.forEachIndexed { idx, (pocketNum, cand) ->
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setBackgroundResource(R.drawable.bg_card_dark)
                setPadding((10 * dp).toInt(), (10 * dp).toInt(), (12 * dp).toInt(), (10 * dp).toInt())
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = (8 * dp).toInt() }
            }

            val cb = CheckBox(this).apply {
                isChecked = binderReviewItems[idx].second
                setOnCheckedChangeListener { _, isChecked ->
                    binderReviewItems[idx] = cand to isChecked
                    updateBinderAddButtonLabel()
                }
            }
            val thumb = ImageView(this).apply {
                layoutParams = LinearLayout.LayoutParams((44 * dp).toInt(), (62 * dp).toInt()).apply {
                    marginStart = (4 * dp).toInt()
                    marginEnd = (10 * dp).toInt()
                }
                scaleType = ImageView.ScaleType.CENTER_CROP
                setBackgroundColor(Color.parseColor("#1E293B"))
            }
            loadThumbInto(thumb, cand.thumbUrl)

            val infoCol = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            }
            val titleTv = TextView(this).apply {
                text = "#$pocketNum · ${cand.name}"
                setTextColor(Color.WHITE)
                textSize = 14f
                setTypeface(null, android.graphics.Typeface.BOLD)
            }
            val priceStr = cand.avgGbp?.let { " · £${String.format("%.2f", it)}" } ?: ""
            val metaTv = TextView(this).apply {
                text = "${cand.setName} #${cand.localId}$priceStr"
                setTextColor(Color.parseColor("#94A3B8"))
                textSize = 11f
            }
            val confTv = TextView(this).apply {
                text = "${cand.confidence}% confidence"
                setTextColor(
                    if (cand.confidence >= 70) Color.parseColor("#10B981")
                    else Color.parseColor("#F59E0B")
                )
                textSize = 11f
                setTypeface(null, android.graphics.Typeface.BOLD)
            }

            infoCol.addView(titleTv)
            infoCol.addView(metaTv)
            infoCol.addView(confTv)

            row.addView(cb)
            row.addView(thumb)
            row.addView(infoCol)
            row.setOnClickListener { cb.isChecked = !cb.isChecked }
            binderReviewList.addView(row)
        }

        updateBinderAddButtonLabel()
        binderReviewOverlay.visibility = View.VISIBLE
    }

    private fun updateBinderAddButtonLabel() {
        val count = binderReviewItems.count { it.second }
        btnAddSelectedBinder.isEnabled = count > 0
        btnAddSelectedBinder.text = "Add $count Selected Pocket${if (count == 1) "" else "s"} to Binder"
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

    private fun resetBusy(message: String, gen: Int = scanGeneration) {
        runOnUiThread {
            if (gen != scanGeneration) return@runOnUiThread
            capturedPreviewOverlay.visibility = View.GONE
            imgFrozenPreview.setImageDrawable(null)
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
