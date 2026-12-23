package dev.tokenteam.iwut.networkreporter

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import io.github.expo.modules.v2.ExpoModule
import io.github.expo.modules.v2.JS
import io.github.expo.modules.v2.Module
import io.github.expo.modules.v2.react.androidContextOrNull
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

object NetworkReporter {
    fun reportWifiConnectivity(context: Context, hasConnectivity: Boolean): Boolean {
        val connectivityManager = context.getSystemService(Context.CONNECTIVITY_SERVICE)
            as? ConnectivityManager ?: return false
        val wifiNetwork = connectivityManager.allNetworks.firstOrNull { network ->
            connectivityManager.getNetworkCapabilities(network)?.let { capabilities ->
                capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
                    !capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
            } == true
        } ?: return false

        return reportConnectivity(context, wifiNetwork, hasConnectivity)
    }

    fun reportConnectivity(context: Context, network: Network, hasConnectivity: Boolean): Boolean {
        val connectivityManager = context.getSystemService(Context.CONNECTIVITY_SERVICE)
            as? ConnectivityManager ?: return false

        @Suppress("DEPRECATION")
        return runCatching {
            connectivityManager.reportNetworkConnectivity(network, hasConnectivity)
        }.isSuccess
    }
}

@ExpoModule("NetworkReporter")
class NetworkReporterModule : Module() {
    @JS
    suspend fun reportWifiConnectivity(hasConnectivity: Boolean): Boolean = withContext(Dispatchers.IO) {
        val context = androidContextOrNull ?: return@withContext false
        NetworkReporter.reportWifiConnectivity(context, hasConnectivity)
    }
}
