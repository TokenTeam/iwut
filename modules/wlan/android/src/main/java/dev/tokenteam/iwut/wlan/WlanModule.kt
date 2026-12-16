package dev.tokenteam.iwut.wlan

import android.app.StatusBarManager
import android.content.ComponentName
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class WlanModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("Wlan")

        AsyncFunction("saveCredentials") { username: String, password: String ->
            val context = appContext.reactContext ?: return@AsyncFunction null
            WlanCredentialStore(context).save(username, password)
            null
        }

        AsyncFunction("clearCredentials") {
            val context = appContext.reactContext ?: return@AsyncFunction null
            WlanCredentialStore(context).clear()
            null
        }

        AsyncFunction("hasCredentials") {
            val context = appContext.reactContext ?: return@AsyncFunction false
            WlanCredentialStore(context).load() != null
        }

        AsyncFunction("getSavedUsername") {
            val context = appContext.reactContext ?: return@AsyncFunction null
            WlanCredentialStore(context).load()?.username
        }

        AsyncFunction("login") {
            val context = appContext.reactContext
                ?: return@AsyncFunction mapOf("status" to WlanAuthenticator.STATUS_NETWORK_UNAVAILABLE)
            val credentials = WlanCredentialStore(context).load()
                ?: return@AsyncFunction mapOf("status" to "no-credentials")
            WlanAuthenticator(context).login(credentials).toMap()
        }

        AsyncFunction("requestAddTile") { promise: Promise ->
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                promise.resolve("unsupported")
                return@AsyncFunction
            }
            val activity = appContext.currentActivity
            val manager = activity?.getSystemService(StatusBarManager::class.java)
            if (activity == null || manager == null) {
                promise.resolve("unsupported")
                return@AsyncFunction
            }
            try {
                manager.requestAddTileService(
                    ComponentName(activity, WlanTileService::class.java),
                    activity.getString(R.string.wlan_tile_label),
                    Icon.createWithResource(activity, R.drawable.ic_wlan_tile),
                    activity.mainExecutor
                ) { result ->
                    promise.resolve(when (result) {
                        StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED -> "added"
                        StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED -> "already-added"
                        StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_NOT_ADDED -> "not-added"
                        else -> "error"
                    })
                }
            } catch (_: RuntimeException) {
                promise.resolve("error")
            }
        }

        AsyncFunction("requestPinnedShortcut") {
            val context = appContext.reactContext ?: return@AsyncFunction false
            if (!ShortcutManagerCompat.isRequestPinShortcutSupported(context)) {
                return@AsyncFunction false
            }

            val intent = Intent(context, WlanShortcutActivity::class.java)
                .setAction(Intent.ACTION_VIEW)
                .addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION)
            val shortcut = ShortcutInfoCompat.Builder(context, "wlan_login")
                .setShortLabel(context.getString(R.string.wlan_shortcut_label))
                .setIcon(IconCompat.createWithResource(context, R.drawable.ic_wlan_shortcut))
                .setIntent(intent)
                .build()

            ShortcutManagerCompat.requestPinShortcut(context, shortcut, null)
        }
    }
}
