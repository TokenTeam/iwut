package dev.tokenteam.iwut.wlan

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import androidx.annotation.MainThread
import java.util.concurrent.Executors

internal enum class WlanShortcutState(val subtitle: Int, val message: Int? = null) {
    READY(R.string.wlan_tile_ready),
    CONNECTING(R.string.wlan_tile_connecting),
    CONNECTED(R.string.wlan_tile_connected, R.string.wlan_connected),
    ONLINE(R.string.wlan_tile_online, R.string.wlan_already_online),
    NO_CREDENTIALS(R.string.wlan_tile_failed, R.string.wlan_no_credentials),
    NOT_ON_WIFI(R.string.wlan_tile_failed, R.string.wlan_not_on_wifi),
    AUTH_FAILED(R.string.wlan_tile_failed, R.string.wlan_authentication_failed),
    UNAVAILABLE(R.string.wlan_tile_failed, R.string.wlan_network_unavailable)
}

internal object WlanLoginRunner {
    private val executor = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private val reset = Runnable { state = WlanShortcutState.READY }

    var onChange: (() -> Unit)? = null
    var state = WlanShortcutState.READY
        private set(value) {
            field = value
            onChange?.invoke()
        }

    @MainThread
    fun connect(context: Context) {
        if (state == WlanShortcutState.CONNECTING) return
        main.removeCallbacks(reset)
        state = WlanShortcutState.CONNECTING
        val app = context.applicationContext
        executor.execute {
            val result = try {
                login(app)
            } catch (_: Exception) {
                WlanShortcutState.UNAVAILABLE
            }
            main.post {
                state = result
                main.postDelayed(reset, 3000L)
                result.message?.let { Toast.makeText(app, it, Toast.LENGTH_LONG).show() }
            }
        }
    }

    private fun login(context: Context): WlanShortcutState {
        val credentials = WlanCredentialStore(context).load()
            ?: return WlanShortcutState.NO_CREDENTIALS
        return when (WlanAuthenticator(context).login(credentials).status) {
            WlanAuthenticator.STATUS_CONNECTED -> WlanShortcutState.CONNECTED
            WlanAuthenticator.STATUS_ALREADY_ONLINE -> WlanShortcutState.ONLINE
            WlanAuthenticator.STATUS_NOT_ON_WIFI -> WlanShortcutState.NOT_ON_WIFI
            WlanAuthenticator.STATUS_AUTHENTICATION_FAILED -> WlanShortcutState.AUTH_FAILED
            else -> WlanShortcutState.UNAVAILABLE
        }
    }
}
