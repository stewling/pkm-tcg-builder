package com.pkmtcgbuilder.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.view.MotionEvent
import android.view.View
import android.widget.Button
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
    private lateinit var guideFrame: View
    private lateinit var txtStatus: TextView
    private lateinit var txtModeTitle: TextView
    private lateinit var btnModeToggle: Button
    private lateinit var btnTorch: Button
    private lateinit var btnCaptureScan: Button
    private lateinit var matchOverlay: LinearLayout
    private lateinit var txtMatchBadge: TextView
    private lateinit var txtMatchName: TextView
    private lateinit var txtMatchMeta: TextView
    private lateinit var btnAddMatched: Button
    private lateinit var btnNextCandidate: Button

    private var serverUrl: String = ""
    private var cookieHeader: String = ""
    private var scanMode: String = "single" // "single" | "binder"
    private var torchEnabled = false
    private var busy = false
    private var addedCount = 0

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
                Toast.makeText(this, "Camera permission is required to scan cards.", Toast.LENGTH_LONG).show()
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
        guideFrame = findViewById(R.id.guideFrame)
        txtStatus = findViewById(R.id.txtStatus)
        txtModeTitle = findViewById(R.id.txtModeTitle)
        btnModeToggle = findViewById(R.id.btnModeToggle)
        btnTorch = findViewById(R.id.btnTorch)
        btnCaptureScan = findViewById(R.id.btnCaptureScan)
        matchOverlay = findViewById(R.id.matchOverlay)
        txtMatchBadge = findViewById(R.id.txtMatchBadge)
        txtMatchName = findViewById(R.id.txtMatchName)
        txtMatchMeta = findViewById(R.id.txtMatchMeta)
        btnAddMatched = findViewById(R.id.btnAddMatched)
        btnNextCandidate = findViewById(R.id.btnNextCandidate)

        cameraExecutor = Executors.newSingleThreadExecutor()

        findViewById<Button>(R.id.btnClose).setOnClickListener { finishWithResult() }
        findViewById<Button>(R.id.btnDismissMatch).setOnClickListener {
            matchOverlay.visibility = View.GONE
        }

        btnModeToggle.setOnClickListener {
            scanMode = if (scanMode == "single") "binder" else "single"
            matchOverlay.visibility = View.GONE
            applyModeUi()
            setHardwareZoom(if (scanMode == "binder") 1.5f else 2.0f)
        }

        btnTorch.setOnClickListener {
            torchEnabled = !torchEnabled
            camera?.cameraControl?.enableTorch(torchEnabled)
            btnTorch.text = if (torchEnabled) "Flash ON" else "Flash"
        }

        findViewById<Button>(R.id.btnZoom1).setOnClickListener { setHardwareZoom(1.0f) }
        findViewById<Button>(R.id.btnZoom15).setOnClickListener { setHardwareZoom(1.5f) }
        findViewById<Button>(R.id.btnZoom2).setOnClickListener { setHardwareZoom(2.0f) }
        findViewById<Button>(R.id.btnZoom3).setOnClickListener { setHardwareZoom(3.0f) }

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

        // True native hardware tap-to-focus metering on any spot in the viewfinder
        previewView.setOnTouchListener { _, event ->
            if (event.action == MotionEvent.ACTION_UP) {
                val point = previewView.meteringPointFactory.createPoint(event.x, event.y)
                val action = FocusMeteringAction.Builder(point, FocusMeteringAction.FLAG_AF or FocusMeteringAction.FLAG_AE)
                    .setAutoCancelDuration(3, TimeUnit.SECONDS)
                    .build()
                camera?.cameraControl?.startFocusAndMetering(action)
                txtStatus.text = "Refocusing..."
            }
            true
        }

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
        if (scanMode == "binder") {
            txtModeTitle.text = "9-Pocket Binder (CameraX)"
            btnModeToggle.text = "Single Card"
            btnCaptureScan.text = "Scan 9-Pocket Page (HD)"
            txtStatus.text = "Align 9-pocket binder page inside frame · Try 1.5x-2x zoom"
        } else {
            txtModeTitle.text = "Single Card (ML Kit + ZNCC)"
            btnModeToggle.text = "9-Pocket"
            btnCaptureScan.text = "Scan Card (CameraX + ML Kit)"
            txtStatus.text = "Hold card inside frame · Tap anywhere to focus"
        }
    }

    private fun setHardwareZoom(ratio: Float) {
        val state = camera?.cameraInfo?.zoomState?.value ?: return
        val clamped = ratio.coerceIn(state.minZoomRatio, state.maxZoomRatio)
        camera?.cameraControl?.setZoomRatio(clamped)
        txtStatus.text = "Zoom ${String.format("%.1f", clamped)}x · Tap screen to refocus"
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

            // Default to 2.0x in Single mode (razor-sharp on Xiaomi 14) or 1.5x in Binder mode
            previewView.post {
                setHardwareZoom(if (scanMode == "binder") 1.5f else 2.0f)
            }
        }, ContextCompat.getMainExecutor(this))
    }

    private fun captureAndScan() {
        val capture = imageCapture ?: return
        busy = true
        btnCaptureScan.isEnabled = false
        txtStatus.text = if (scanMode == "binder") "Capturing HD binder page..." else "Capturing & running ML Kit OCR..."

        capture.takePicture(
            cameraExecutor,
            object : ImageCapture.OnImageCapturedCallback() {
                override fun onCaptureSuccess(image: ImageProxy) {
                    try {
                        val cropped = cropImageProxyToGuide(image)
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

    private fun cropImageProxyToGuide(image: ImageProxy): Bitmap? {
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

        // Because ImageCapture shares previewView.viewPort, coordinates map 1:1 directly!
        val pvW = previewView.width.toFloat().coerceAtLeast(1f)
        val pvH = previewView.height.toFloat().coerceAtLeast(1f)
        val leftFrac = (guideFrame.left / pvW).coerceIn(0f, 0.9f)
        val topFrac = (guideFrame.top / pvH).coerceIn(0f, 0.9f)
        val widthFrac = (guideFrame.width / pvW).coerceIn(0.1f, 1f - leftFrac)
        val heightFrac = (guideFrame.height / pvH).coerceIn(0.1f, 1f - topFrac)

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
                    resetBusy("Server returned ${resp.code} — make sure you are logged in.")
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
                            confidence = obj.optInt("confidence", 0),
                            matchReason = obj.optString("matchReason", "Local Match"),
                            avgGbp = if (obj.isNull("avgGbp")) null else obj.optDouble("avgGbp")
                        )
                    )
                }

                runOnUiThread {
                    busy = false
                    btnCaptureScan.isEnabled = true
                    if (parsed.isEmpty()) {
                        txtStatus.text = "No strong match — try 2.0x zoom & tap card to focus"
                    } else {
                        vibrateLight()
                        activeCandidates = parsed
                        activeCandidateIdx = 0
                        renderCandidateOverlay()
                        txtStatus.text = "Matched via ML Kit + Server ZNCC!"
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
    }

    private fun addSingleCandidateToCollection(cand: NativeCandidate) {
        btnAddMatched.isEnabled = false
        cameraExecutor.execute {
            try {
                val payload = JSONObject().apply {
                    put("cardId", cand.cardId)
                    put("variant", "normal")
                    put("condition", "NM")
                    put("quantity", 1)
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
                            addedCount += 1
                            vibrateLight()
                            matchOverlay.visibility = View.GONE
                            txtStatus.text = "Added ${cand.name}! ($addedCount added this session)"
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
                            confidence = top.optInt("confidence", 0),
                            matchReason = top.optString("matchReason", ""),
                            avgGbp = if (top.isNull("avgGbp")) null else top.optDouble("avgGbp")
                        )
                    )
                }

                runOnUiThread {
                    busy = false
                    btnCaptureScan.isEnabled = true
                    if (matched.isEmpty()) {
                        txtStatus.text = "No pockets matched — try 1.5x zoom & flat lighting"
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
                            vibrateLight()
                            txtStatus.text = "Added ${cards.size} binder cards! ($addedCount total)"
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
