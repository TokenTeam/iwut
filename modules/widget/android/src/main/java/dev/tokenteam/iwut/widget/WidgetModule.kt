package dev.tokenteam.iwut.widget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import io.github.expo.modules.v2.ExpoModule
import io.github.expo.modules.v2.JS
import io.github.expo.modules.v2.Module
import io.github.expo.modules.v2.react.androidContextOrNull
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@ExpoModule("Widget")
class WidgetModule : Module() {
    private val serialIo = Dispatchers.IO.limitedParallelism(1)

    @JS
    suspend fun setWidgetData(key: String, json: String): Unit = withContext(serialIo) {
        val context = androidContextOrNull ?: return@withContext
        context
            .getSharedPreferences("widget_data", Context.MODE_PRIVATE)
            .edit()
            .putString(key, json)
            .apply()
    }

    @JS
    suspend fun reloadWidgets(): Unit = withContext(serialIo) {
        val context = androidContextOrNull ?: return@withContext
        val manager = AppWidgetManager.getInstance(context)
        for (provider in listOf(ScheduleWidget::class.java, ScheduleSmallWidget::class.java)) {
            val widget = ComponentName(context, provider)
            val ids = manager.getAppWidgetIds(widget)
            if (ids.isNotEmpty()) {
                val intent = Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE)
                intent.component = widget
                intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
                context.sendBroadcast(intent)
            }
        }
        ScheduleWidget.publishGeneratedPreview(context)
        ScheduleSmallWidget.publishGeneratedPreview(context)
        ScheduleWidget.scheduleNextAlarm(context)
    }
}
