package dev.tokenteam.iwut.back

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RenderNode
import android.graphics.drawable.Drawable
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.animation.DecelerateInterpolator
import android.window.BackEvent
import android.window.OnBackAnimationCallback
import androidx.annotation.RequiresApi
import com.swmansion.rnscreens.Screen
import com.swmansion.rnscreens.ScreenStack

@RequiresApi(34)
internal class PageBackCallback(
  private val activity: Activity,
  private val snapshots: PageSnapshots?,
) : OnBackAnimationCallback {
  private var preview: PagePreview? = null
  private var skipGesture = false

  override fun onBackStarted(event: BackEvent) {
    dispose()
    startPreview(event)
  }

  private fun startPreview(event: BackEvent) {
    val stack = activity.window.decorView.findStack() ?: return
    val top = stack.topScreen ?: return
    val index = (0 until stack.screenCount).indexOfFirst { stack.getScreenAt(it) === top }
    if (index < 1 || top.stackPresentation != Screen.StackPresentation.PUSH) return
    val current = top.parent as? View ?: return
    val target = (index - 1 downTo 0).asSequence()
      .map { stack.getScreenAt(it) }
      .firstOrNull { it.activityState != Screen.ActivityState.INACTIVE } ?: return
    if (!stack.isHardwareAccelerated) return
    if (current.parent !== stack || !current.isLaidOut || stack.width == 0 || stack.height == 0) return
    val snapshot = snapshots?.get(target, stack)
    val previous = target.parent as? View
    if (snapshot == null && (previous == null || previous.width != stack.width || previous.height != stack.height)) return

    val direction = if (event.swipeEdge == BackEvent.EDGE_RIGHT) -1f else 1f
    preview = try {
      PagePreview(stack, top, snapshot, previous, current, direction).also {
        it.setBounds(0, 0, stack.width, stack.height)
        stack.overlay.add(it)
        it.update(event.progress)
        stack.invalidate()
      }
    } catch (error: RuntimeException) {
      skipGesture = true
      Log.w("PredictiveBack", "Unable to record page preview", error)
      null
    }
  }

  override fun onBackProgressed(event: BackEvent) {
    if (!skipGesture) preview?.update(event.progress) ?: startPreview(event)
  }

  override fun onBackCancelled() {
    preview?.settle(false) { dispose() }
  }

  override fun onBackInvoked() {
    val page = preview ?: return activity.onBackPressed()
    page.settle(true) {
      if (page.preparePop()) {
        preview = null
        activity.onBackPressed()
      } else {
        dispose()
      }
    }
  }

  fun dispose() {
    skipGesture = false
    preview?.remove()
    preview = null
  }

  private fun View.findStack(): ScreenStack? {
    if (!isShown || this !is ViewGroup) return null
    if (this is ScreenStack) return this
    for (i in childCount - 1 downTo 0) {
      getChildAt(i).findStack()?.let { return it }
    }
    return null
  }
}

@RequiresApi(34)
private class PagePreview(
  private val stack: ScreenStack,
  private val screen: Screen,
  private val snapshot: Bitmap?,
  previous: View?,
  private val outgoing: View,
  private val direction: Float,
) : Drawable(), ViewTreeObserver.OnPreDrawListener {
  private val underneath = if (snapshot == null) record(requireNotNull(previous)) else null
  private val paint = Paint(Paint.FILTER_BITMAP_FLAG)
  private val frontPage = record(outgoing)
  private val outlinePath = Path()
  private val originalAnimation = screen.stackAnimation
  private var animator: ValueAnimator? = null
  private var progress = 0f
  private var exit = 0f
  private var popping = false
  private val finishPop = Runnable { if (popping) remove() }

  private fun record(page: View): RenderNode {
    val node = RenderNode("BackPreview")
    node.setPosition(0, 0, page.width, page.height)
    val canvas = node.beginRecording()
    try {
      page.draw(canvas)
    } finally {
      node.endRecording()
    }
    return node
  }

  fun update(value: Float) {
    progress = value.coerceIn(0f, 1f)
    invalidateSelf()
  }

  override fun setAlpha(alpha: Int) = Unit
  override fun setColorFilter(colorFilter: ColorFilter?) = Unit
  override fun getOpacity() = PixelFormat.OPAQUE

  override fun draw(canvas: Canvas) {
    if (!canvas.isHardwareAccelerated) return
    val width = bounds.width()
    val height = bounds.height()
    val resources = stack.resources
    val reveal = progress + (1f - progress) * exit
    if (snapshot != null) {
      canvas.drawBitmap(snapshot, null, bounds, paint)
    } else {
      canvas.drawColor(if (resources.configuration.isNightModeActive) Color.BLACK else Color.WHITE)
      underneath?.let { canvas.drawRenderNode(it) }
    }
    canvas.drawColor(Color.argb((48 * (1 - reveal)).toInt(), 0, 0, 0))

    val scale = 1f - 0.09f * progress
    val offset = 0.15f * progress
    val radius = 30f * resources.displayMetrics.density * progress
    canvas.save()
    canvas.translate(direction * width * (offset + (1 - offset) * exit), 0f)
    canvas.scale(scale, scale, width / 2f, height / 2f)
    outlinePath.rewind()
    outlinePath.addRoundRect(0f, 0f, width.toFloat(), height.toFloat(), radius, radius, Path.Direction.CW)
    canvas.clipPath(outlinePath)
    canvas.drawRenderNode(frontPage)
    canvas.restore()
  }

  fun settle(commit: Boolean, done: () -> Unit) {
    if (animator != null) return
    val initialProgress = progress
    animator = ValueAnimator.ofFloat(0f, 1f).apply {
      duration = if (commit) 160L else 120L
      interpolator = DecelerateInterpolator()
      addUpdateListener {
        val fraction = it.animatedValue as Float
        if (commit) exit = fraction else progress = initialProgress * (1 - fraction)
        invalidateSelf()
      }
      addListener(object : AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: Animator) = done()
      })
    }
    animator?.start()
  }

  fun preparePop(): Boolean {
    if (stack.topScreen !== screen || !stack.isAttachedToWindow) return false
    popping = true
    screen.stackAnimation = Screen.StackAnimation.NONE
    stack.viewTreeObserver.addOnPreDrawListener(this)
    stack.postDelayed(finishPop, 600)
    return true
  }

  override fun onPreDraw(): Boolean {
    if (!popping || outgoing.isAttachedToWindow || stack.topScreen === screen) return true
    val incoming = stack.topScreen?.parent as? View ?: return true
    if (!incoming.isShown || !incoming.isLaidOut || incoming.isLayoutRequested) return true
    // RNScreens keeps the outgoing view for a 20 ms transition even with StackAnimation.NONE.
    stack.viewTreeObserver.removeOnPreDrawListener(this)
    stack.viewTreeObserver.registerFrameCommitCallback(finishPop)
    return true
  }

  fun remove() {
    animator?.removeAllListeners()
    animator?.cancel()
    if (popping) screen.stackAnimation = originalAnimation
    popping = false
    stack.removeCallbacks(finishPop)
    val observer = stack.viewTreeObserver
    if (observer.isAlive) {
      observer.removeOnPreDrawListener(this)
      observer.unregisterFrameCommitCallback(finishPop)
    }
    stack.overlay.remove(this)
    stack.invalidate()
    underneath?.discardDisplayList()
    frontPage.discardDisplayList()
  }
}
