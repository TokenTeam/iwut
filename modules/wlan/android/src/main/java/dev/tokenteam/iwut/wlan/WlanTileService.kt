package dev.tokenteam.iwut.wlan

import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

class WlanTileService : TileService() {
    override fun onStartListening() {
        super.onStartListening()
        WlanLoginRunner.onChange = ::refreshTile
        refreshTile()
    }

    override fun onStopListening() {
        WlanLoginRunner.onChange = null
        super.onStopListening()
    }

    override fun onClick() {
        super.onClick()
        val app = applicationContext
        if (isLocked) {
            unlockAndRun { WlanLoginRunner.connect(app) }
        } else {
            WlanLoginRunner.connect(app)
        }
    }

    private fun refreshTile() {
        val tile = qsTile ?: return
        val title = getString(R.string.wlan_tile_label)
        val state = WlanLoginRunner.state
        val status = getString(state.subtitle)
        tile.state = Tile.STATE_INACTIVE
        tile.contentDescription = "$title, $status"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            tile.label = title
            tile.subtitle = status
        } else {
            tile.label = if (state == WlanShortcutState.READY) title else status
        }
        tile.updateTile()
    }
}
