package com.pkmtcgbuilder.app

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.RectF
import android.util.AttributeSet
import android.view.View

/**
 * Draws a sleek PulseTCG / Collectr-style camera viewfinder mask:
 * - Translucent dark scrim around the 63:88 card/binder cutout
 * - Crisp glowing corner brackets (emerald when matched, amber while scanning, cyan/white idle)
 * - Clean 3x3 numbered grid lines in 9-Pocket Binder mode
 * - Subtle tap-to-focus reticle where the user tapped
 */
class ScanOverlayView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    enum class FrameState { IDLE, SCANNING, MATCHED }

    var isBinderMode: Boolean = false
        set(value) {
            field = value
            invalidate()
        }

    var frameState: FrameState = FrameState.IDLE
        set(value) {
            field = value
            invalidate()
        }

    private var focusX: Float = -1f
    private var focusY: Float = -1f
    private var focusUntilMs: Long = 0L

    private val cutoutRect = RectF()
    private val scrimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(148, 8, 10, 16)
        style = Paint.Style.FILL
    }
    private val clearPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        xfermode = PorterDuffXfermode(PorterDuff.Mode.CLEAR)
    }
    private val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 2.5f
        color = Color.argb(120, 255, 255, 255)
    }
    private val cornerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 8f
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        color = Color.parseColor("#38BDF8")
    }
    private val gridPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 2.5f
        color = Color.argb(150, 255, 255, 255)
    }
    private val slotBadgePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(160, 15, 23, 42)
        style = Paint.Style.FILL
    }
    private val slotTextPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        textSize = 30f
        textAlign = Paint.Align.CENTER
        isFakeBoldText = true
    }
    private val focusRingPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 4.5f
        color = Color.parseColor("#FACC15")
    }

    init {
        setLayerType(LAYER_TYPE_HARDWARE, null)
    }

    fun showFocusRing(x: Float, y: Float) {
        focusX = x
        focusY = y
        focusUntilMs = System.currentTimeMillis() + 900L
        invalidate()
        postDelayed({ invalidate() }, 920L)
    }

    /** Returns the active 63:88 cutout rect in this view's coordinates for 1:1 cropping. */
    fun getCutoutRect(): RectF {
        computeCutoutRect()
        return RectF(cutoutRect)
    }

    private fun computeCutoutRect() {
        val w = width.toFloat().coerceAtLeast(1f)
        val h = height.toFloat().coerceAtLeast(1f)
        val aspect = 63f / 88f

        val topSafe = h * 0.14f
        val bottomSafe = h * 0.24f
        val availH = (h - topSafe - bottomSafe).coerceAtLeast(100f)
        val maxW = w * (if (isBinderMode) 0.90f else 0.80f)

        var boxW = maxW
        var boxH = boxW / aspect
        if (boxH > availH) {
            boxH = availH
            boxW = boxH * aspect
        }

        val left = (w - boxW) / 2f
        val top = topSafe + (availH - boxH) / 2f
        cutoutRect.set(left, top, left + boxW, top + boxH)
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        computeCutoutRect()

        val radius = if (isBinderMode) 22f else 36f

        // 1. Dark scrim with clean transparent card cutout
        canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), scrimPaint)
        canvas.drawRoundRect(cutoutRect, radius, radius, clearPaint)

        // 2. Subtle inner border
        canvas.drawRoundRect(cutoutRect, radius, radius, borderPaint)

        // 3. 3x3 binder pocket grid + subtle pocket numbers
        if (isBinderMode) {
            val cellW = cutoutRect.width() / 3f
            val cellH = cutoutRect.height() / 3f
            for (i in 1..2) {
                val gx = cutoutRect.left + cellW * i
                canvas.drawLine(gx, cutoutRect.top, gx, cutoutRect.bottom, gridPaint)
                val gy = cutoutRect.top + cellH * i
                canvas.drawLine(cutoutRect.left, gy, cutoutRect.right, gy, gridPaint)
            }
            var num = 1
            for (r in 0..2) {
                for (c in 0..2) {
                    val cx = cutoutRect.left + cellW * (c + 0.5f)
                    val cy = cutoutRect.top + cellH * (r + 0.5f)
                    canvas.drawCircle(cx, cy, 22f, slotBadgePaint)
                    canvas.drawText(num.toString(), cx, cy + 10f, slotTextPaint)
                    num++
                }
            }
        }

        // 4. Glowing rounded corner brackets
        cornerPaint.color = when (frameState) {
            FrameState.MATCHED -> Color.parseColor("#10B981")
            FrameState.SCANNING -> Color.parseColor("#FACC15")
            FrameState.IDLE -> if (isBinderMode) Color.parseColor("#A855F7") else Color.parseColor("#38BDF8")
        }
        val arm = cutoutRect.width() * 0.11f
        val l = cutoutRect.left
        val t = cutoutRect.top
        val r = cutoutRect.right
        val b = cutoutRect.bottom

        val path = Path().apply {
            // Top-left
            moveTo(l, t + arm)
            lineTo(l, t + radius)
            quadTo(l, t, l + radius, t)
            lineTo(l + arm, t)
            // Top-right
            moveTo(r - arm, t)
            lineTo(r - radius, t)
            quadTo(r, t, r, t + radius)
            lineTo(r, t + arm)
            // Bottom-left
            moveTo(l, b - arm)
            lineTo(l, b - radius)
            quadTo(l, b, l + radius, b)
            lineTo(l + arm, b)
            // Bottom-right
            moveTo(r - arm, b)
            lineTo(r - radius, b)
            quadTo(r, b, r, b - radius)
            lineTo(r, b - arm)
        }
        canvas.drawPath(path, cornerPaint)

        // 5. Tap-to-focus yellow ring
        if (System.currentTimeMillis() < focusUntilMs && focusX >= 0f && focusY >= 0f) {
            canvas.drawCircle(focusX, focusY, 54f, focusRingPaint)
        }
    }
}
