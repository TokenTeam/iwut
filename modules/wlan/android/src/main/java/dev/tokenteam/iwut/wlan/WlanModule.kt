package dev.tokenteam.iwut.wlan

import android.app.StatusBarManager
import android.content.ComponentName
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import io.github.expo.modules.v2.ExpoModule
import io.github.expo.modules.v2.JS
import io.github.expo.modules.v2.Module
import io.github.expo.modules.v2.react.androidContextOrNull
import io.github.expo.modules.v2.react.currentActivity
import kotlin.coroutines.resume
import kotlin.coroutines.suspendCoroutine
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@ExpoModule("Wlan")
class WlanModule : Module() {
    @JS
    suspend fun saveCredentials(username: String, password: String): Unit = withContext(Dispatchers.IO) {
        val context = androidContextOrNull ?: return@withContext
        WlanCredentialStore(context).save(username, password)
    }

    @JS
    suspend fun clearCredentials(): Unit = withContext(Dispatchers.IO) {
        val context = androidContextOrNull ?: return@withContext
        WlanCredentialStore(context).clear()
    }

    @JS
    suspend fun hasCredentials(): Boolean = withContext(Dispatchers.IO) {
        val context = androidContextOrNull ?: return@withContext false
        WlanCredentialStore(context).load() != null
    }

    @JS
    suspend fun getSavedUsername(): String? = withContext(Dispatchers.IO) {
        val context = androidContextOrNull ?: return@withContext null
        WlanCredentialStore(context).load()?.username
    }

    @JS
    suspend fun login(): Map<String, String> = withContext(Dispatchers.IO) {
        val context = androidContextOrNull
            ?: return@withContext mapOf("status" to WlanAuthenticator.STATUS_NETWORK_UNAVAILABLE)
        val credentials = WlanCredentialStore(context).load()
            ?: return@withContext mapOf("status" to "no-credentials")
        WlanAuthenticator(context).login(credentials).toMap()
    }

    @JS
    suspend fun requestAddTile(): String = withContext(Dispatchers.Main.immediate) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return@withContext "unsupported"
        }
        val activity = currentActivity
        val manager = activity?.getSystemService(StatusBarManager::class.java)
        if (activity == null || manager == null) {
            return@withContext "unsupported"
        }
        suspendCoroutine { continuation ->
            try {
                manager.requestAddTileService(
                    ComponentName(activity, WlanTileService::class.java),
                    activity.getString(R.string.wlan_tile_label),
                    Icon.createWithResource(activity, R.drawable.ic_wlan_tile),
                    activity.mainExecutor
                ) { result ->
                    continuation.resume(when (result) {
                        StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED -> "added"
                        StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED -> "already-added"
                        StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_NOT_ADDED -> "not-added"
                        else -> "error"
                    })
                }
            } catch (_: RuntimeException) {
                continuation.resume("error")
            }
        }
    }

    @JS
    suspend fun requestPinnedShortcut(): Boolean = withContext(Dispatchers.IO) {
        val context = androidContextOrNull ?: return@withContext false
        if (!ShortcutManagerCompat.isRequestPinShortcutSupported(context)) {
            return@withContext false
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
