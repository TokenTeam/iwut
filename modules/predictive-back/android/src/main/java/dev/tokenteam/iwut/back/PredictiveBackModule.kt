package dev.tokenteam.iwut.back

import android.os.Build
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import androidx.activity.ComponentActivity
import androidx.fragment.app.FragmentActivity
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class PredictiveBackModule : Module() {
  private var useSystemBack = false
  private var preview = false
  private var unregister: (() -> Unit)? = null
  private var snapshots: PageSnapshots? = null

  override fun definition() = ModuleDefinition {
    Name("PredictiveBack")

    AsyncFunction("setRootEnabled") { enabled: Boolean? ->
      useSystemBack = enabled == true
      preview = false
      syncBackHandler()
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("configure") { systemBack: Boolean, previewBack: Boolean ->
      useSystemBack = systemBack
      preview = previewBack
      syncBackHandler()
    }.runOnQueue(Queues.MAIN)

    OnActivityEntersForeground { syncBackHandler() }
    OnActivityEntersBackground {
      unregister?.invoke()
      unregister = null
      clearSnapshots()
    }
    OnActivityDestroys {
      unregister = null
      clearSnapshots()
    }
  }

  private fun clearSnapshots() {
    snapshots?.close()
    snapshots = null
  }

  private fun syncBackHandler() {
    if (Build.VERSION.SDK_INT < 33) return
    val activity = appContext.currentActivity as? ComponentActivity ?: return

    unregister?.invoke()
    unregister = null
    if (Build.VERSION.SDK_INT >= 34 && activity is FragmentActivity && (useSystemBack || preview)) {
      if (snapshots == null) snapshots = PageSnapshots(activity)
    } else {
      clearSnapshots()
    }
    val hasReactHandler = Build.VERSION.SDK_INT >= 36 && activity.applicationInfo.targetSdkVersion >= 36
    if (hasReactHandler) {
      activity.navigationEventDispatcher.isEnabled = !useSystemBack
    }
    if (useSystemBack) return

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
