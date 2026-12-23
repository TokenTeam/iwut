package dev.tokenteam.iwut.back

import android.os.Build
import android.os.Handler
import android.os.Looper
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import androidx.activity.ComponentActivity
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.common.LifecycleState
import io.github.expo.modules.v2.ExpoModule
import io.github.expo.modules.v2.JS
import io.github.expo.modules.v2.Module
import io.github.expo.modules.v2.react.currentActivity
import io.github.expo.modules.v2.react.reactContextOrNull
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@ExpoModule("PredictiveBack")
class PredictiveBackModule : Module(), LifecycleEventListener {
  private var host: ReactApplicationContext? = null
  private var useSystemBack = false
  private var preview = false
  private var unregister: (() -> Unit)? = null
  private var snapshots: PageSnapshots? = null

  @JS
  suspend fun setRootEnabled(enabled: Boolean?): Unit = withContext(Dispatchers.Main.immediate) {
    useSystemBack = enabled == true
    preview = false
    applyConfiguration()
  }

  @JS
  suspend fun configure(systemBack: Boolean, previewBack: Boolean): Unit = withContext(Dispatchers.Main.immediate) {
    useSystemBack = systemBack
    preview = previewBack
    applyConfiguration()
  }

  private fun applyConfiguration() {
    if (host == null) {
      host = reactContextOrNull ?: return
      // 已恢复的宿主会在注册时补发 onHostResume
      host?.addLifecycleEventListener(this)
      return
    }
    if (host?.lifecycleState == LifecycleState.RESUMED) syncBackHandler()
  }

  override fun onHostResume() {
    if (host?.lifecycleState == LifecycleState.RESUMED) syncBackHandler()
  }

  override fun onHostPause() {
    unregister?.invoke()
    unregister = null
    clearSnapshots()
  }

  override fun onHostDestroy() = onHostPause()

  override fun onDestroy() {
    fun detach() {
      host?.removeLifecycleEventListener(this)
      host = null
      onHostPause()
    }
    if (Looper.myLooper() == Looper.getMainLooper()) detach()
    else Handler(Looper.getMainLooper()).post { detach() }
  }

  private fun clearSnapshots() {
    snapshots?.close()
    snapshots = null
  }

  private fun syncBackHandler() {
    if (Build.VERSION.SDK_INT < 33) return
    val activity = currentActivity as? ComponentActivity ?: return

    unregister?.invoke()
    unregister = null
    if (Build.VERSION.SDK_INT >= 34 && activity is FragmentActivity && (useSystemBack || preview)) {
      if (snapshots == null) snapshots = PageSnapshots(activity)
    } else {
      clearSnapshots()
    }
    val hasReactHandler = Build.VERSION.SDK_INT >= 36 && activity.applicationInfo.targetSdkVersion >= 36
    if (useSystemBack) {
      if (hasReactHandler && activity.navigationEventDispatcher.isEnabled) {
        activity.navigationEventDispatcher.isEnabled = false
        unregister = { activity.navigationEventDispatcher.isEnabled = true }
      }
      return
    }

    val dispatcher = activity.onBackInvokedDispatcher
    if (preview && Build.VERSION.SDK_INT >= 34) {
      val callback = PageBackCallback(activity, snapshots)
      dispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback)
      unregister = {
        dispatcher.unregisterOnBackInvokedCallback(callback)
        callback.dispose()
      }
    } else if (!hasReactHandler) {
      val callback = OnBackInvokedCallback { activity.onBackPressed() }
      dispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback)
      unregister = { dispatcher.unregisterOnBackInvokedCallback(callback) }
    }
  }
}
