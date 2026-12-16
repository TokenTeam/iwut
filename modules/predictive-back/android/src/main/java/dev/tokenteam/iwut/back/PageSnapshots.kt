package dev.tokenteam.iwut.back

import android.graphics.Bitmap
import android.graphics.Rect
import android.os.Handler
import android.util.LruCache
import android.view.PixelCopy
import androidx.fragment.app.Fragment
import androidx.fragment.app.FragmentActivity
import androidx.fragment.app.FragmentManager
import com.swmansion.rnscreens.Screen
import com.swmansion.rnscreens.ScreenStack
import com.swmansion.rnscreens.ScreenStackFragment
import kotlin.math.roundToInt
import kotlin.math.sqrt

internal class PageSnapshots(private val activity: FragmentActivity) :
  FragmentManager.FragmentLifecycleCallbacks() {
  private class Frame(val width: Int, val height: Int, var bitmap: Bitmap? = null)
  private val frames = LruCache<String, Frame>(2)
  private val handler = Handler(activity.mainLooper)

  init {
    activity.supportFragmentManager.registerFragmentLifecycleCallbacks(this, true)
  }

  override fun onFragmentResumed(fm: FragmentManager, f: Fragment) {
    val key = (f as? ScreenStackFragment)?.screen?.screenId ?: return
    frames.remove(key)
  }

  override fun onFragmentPaused(fm: FragmentManager, f: Fragment) {
    val screen = (f as? ScreenStackFragment)?.screen ?: return
    val key = screen.screenId ?: return
    val stack = screen.container as? ScreenStack ?: return
    if (stack.topScreen === screen || !stack.isShown || !activity.hasWindowFocus()) return
    if ((0 until stack.screenCount).none { stack.getScreenAt(it) === screen }) return
    val width = stack.width
    val height = stack.height
    if (width <= 0 || height <= 0) return

    // Copy the last presented frame before the outgoing fragment loses its view.
    val position = IntArray(2)
    stack.getLocationInWindow(position)
    val rect = Rect(0, 0, width, height).apply { offsetTo(position[0], position[1]) }
    val scale = sqrt(1_400_000.0 / width / height).coerceAtMost(1.0)
    val bitmap = Bitmap.createBitmap(
      (width * scale).roundToInt(), (height * scale).roundToInt(), Bitmap.Config.ARGB_8888
    )
    val frame = Frame(width, height)
    frames.put(key, frame)
    try {
      PixelCopy.request(activity.window, rect, bitmap, { result ->
        if (frames.get(key) !== frame) return@request
        if (result == PixelCopy.SUCCESS) {
          bitmap.prepareToDraw()
          frame.bitmap = bitmap
        } else {
          frames.remove(key)
        }
      }, handler)
    } catch (_: IllegalArgumentException) {
      frames.remove(key)
    }
  }

  fun get(screen: Screen, stack: ScreenStack): Bitmap? {
    val frame = frames.get(screen.screenId ?: return null) ?: return null
    return frame.bitmap?.takeIf { frame.width == stack.width && frame.height == stack.height }
  }

  fun close() {
    activity.supportFragmentManager.unregisterFragmentLifecycleCallbacks(this)
    frames.evictAll()
  }
}
