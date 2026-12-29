package dev.tokenteam.iwut.notification

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationCompat
import io.github.expo.modules.v2.ExpoModule
import io.github.expo.modules.v2.JS
import io.github.expo.modules.v2.Module
import io.github.expo.modules.v2.react.androidContextOrNull
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@ExpoModule("Notification")
class NotificationModule : Module() {
    private val serialIo = Dispatchers.IO.limitedParallelism(1)

    private val notificationManager: NotificationManager?
        get() = androidContextOrNull?.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager

    private val alarmManager: AlarmManager?
        get() = androidContextOrNull?.getSystemService(Context.ALARM_SERVICE) as? AlarmManager

    @JS
    suspend fun getCourseDndStatus(): Map<String, Boolean> = withContext(serialIo) {
        val context = requireNotNull(androidContextOrNull)
        CourseDndScheduler.status(context)
    }

    @JS
    suspend fun updateCourseDnd(enabled: Boolean, intervalsJson: String, name: String): Unit = withContext(serialIo) {
        val context = requireNotNull(androidContextOrNull)
        CourseDndScheduler.update(context, enabled, intervalsJson, name)
    }

    @JS
    suspend fun openCourseDndSettings(exactAlarm: Boolean): Unit = withContext(Dispatchers.Main.immediate) {
        val context = requireNotNull(androidContextOrNull)
        val intent = if (exactAlarm && Build.VERSION.SDK_INT >= 31) {
            Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${context.packageName}"))
        } else {
            Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)
        }
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    @JS
    suspend fun createChannel(id: String, name: String, description: String): Unit = withContext(serialIo) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = requireNotNull(notificationManager)
            val channel = NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH).apply {
                this.description = description
            }
            manager.createNotificationChannel(channel)
        }
    }

    @JS
    suspend fun showCountdown(
        id: Int,
        channelId: String,
        title: String,
        body: String,
        targetTimeMs: Double,
        ongoing: Boolean,
        autoDismiss: Boolean,
    ): Unit = withContext(serialIo) {
        val context = requireNotNull(androidContextOrNull)
        val target = targetTimeMs.toLong()

        postCountdown(context, requireNotNull(notificationManager), id, channelId, title, body, target, ongoing, autoDismiss)
    }

    @JS
    suspend fun scheduleCountdown(
        id: Int,
        channelId: String,
        title: String,
        body: String,
        triggerAtMs: Double,
        targetTimeMs: Double,
        ongoing: Boolean,
        autoDismiss: Boolean,
    ): Unit = withContext(serialIo) {
        val context = requireNotNull(androidContextOrNull)
        val target = targetTimeMs.toLong()
        val trigger = triggerAtMs.toLong()
        val now = System.currentTimeMillis()
        if (target <= now || trigger >= target) return@withContext
        if (trigger <= now) {
            postCountdown(context, requireNotNull(notificationManager), id, channelId, title, body, target, ongoing, autoDismiss)
            return@withContext
        }

        val intent = Intent(context, CountdownReceiver::class.java).apply {
            action = CountdownReceiver.ACTION_SHOW_COUNTDOWN
            putExtra("id", id)
            putExtra("channelId", channelId)
            putExtra("title", title)
            putExtra("body", body)
            putExtra("targetTimeMs", target)
            putExtra("triggerAtMs", trigger)
            putExtra("ongoing", ongoing)
            putExtra("autoDismiss", autoDismiss)
        }

        val pendingIntent = PendingIntent.getBroadcast(
            context, id, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        requireNotNull(alarmManager).setExactAndAllowWhileIdle(
            AlarmManager.RTC_WAKEUP, trigger, pendingIntent
        )

        trackScheduledId(context, id)
    }

    @JS
    suspend fun scheduleNotification(
        id: Int,
        channelId: String,
        title: String,
        body: String,
        triggerAtMs: Double,
    ): Unit = withContext(serialIo) {
        val context = requireNotNull(androidContextOrNull)
        val trigger = triggerAtMs.toLong()

        val intent = Intent(context, CountdownReceiver::class.java).apply {
            action = CountdownReceiver.ACTION_SHOW_COUNTDOWN
            putExtra("id", id)
            putExtra("channelId", channelId)
            putExtra("title", title)
            putExtra("body", body)
            putExtra("plain", true)
        }

        val pendingIntent = PendingIntent.getBroadcast(
            context, id, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        requireNotNull(alarmManager).setExactAndAllowWhileIdle(
            AlarmManager.RTC_WAKEUP, trigger, pendingIntent
        )

        trackScheduledId(context, id)
    }

    @JS
    suspend fun cancel(id: Int): Unit = withContext(serialIo) {
        val context = androidContextOrNull ?: return@withContext
        notificationManager?.cancel(id)
        cancelScheduledAlarm(context, id)
        removeTrackedId(context, id)
    }

    @JS
    suspend fun cancelStaleCountdowns(
        channelId: String,
        cutoffMs: Double,
        courseIds: List<Int>,
    ): Unit = withContext(serialIo) {
        val context = requireNotNull(androidContextOrNull)
        val manager = requireNotNull(notificationManager)
        val validIds = courseIds.toHashSet()
        val now = System.currentTimeMillis()
        for (active in manager.activeNotifications) {
            val notification = active.notification
            if (active.tag != null || notification.category != NotificationCompat.CATEGORY_EVENT) continue
            if (!notification.extras.getBoolean(Notification.EXTRA_SHOW_CHRONOMETER)) continue
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && notification.channelId != channelId) continue
            val target = notification.`when`
            if (active.id in validIds && target > now && target <= cutoffMs.toLong()) continue
            manager.cancel(active.id)
            cancelScheduledAlarm(context, active.id, CountdownReceiver.ACTION_DISMISS)
        }
    }

    @JS
    suspend fun cancelScheduled(): Unit = withContext(serialIo) {
        val context = requireNotNull(androidContextOrNull)
        cancelAllScheduledAlarms(context)
    }

    @JS
    suspend fun cancelAll(): Unit = withContext(serialIo) {
        val context = androidContextOrNull ?: return@withContext
        notificationManager?.cancelAll()
        cancelAllScheduledAlarms(context)
    }

    private fun cancelScheduledAlarm(
        context: Context,
        id: Int,
        alarmAction: String = CountdownReceiver.ACTION_SHOW_COUNTDOWN,
    ) {
        val intent = Intent(context, CountdownReceiver::class.java).apply {
            action = alarmAction
        }
        val pendingIntent = PendingIntent.getBroadcast(
            context, id, intent,
            PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
        )
        pendingIntent?.let {
            requireNotNull(alarmManager).cancel(it)
            it.cancel()
        }
    }

    private fun cancelAllScheduledAlarms(context: Context) {
        val ids = getTrackedIds(context)
        for (id in ids) {
            cancelScheduledAlarm(context, id)
        }
        clearTrackedIds(context)
    }

    companion object {
        private const val PREFS_NAME = "notification_ids"
        private const val KEY_IDS = "scheduled_ids"

        @Synchronized
        fun trackScheduledId(context: Context, id: Int) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val ids = prefs.getStringSet(KEY_IDS, mutableSetOf()) ?: mutableSetOf()
            val updated = ids.toMutableSet()
            updated.add(id.toString())
            prefs.edit().putStringSet(KEY_IDS, updated).apply()
        }

        fun getTrackedIds(context: Context): Set<Int> {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val ids = prefs.getStringSet(KEY_IDS, emptySet()) ?: emptySet()
            return ids.mapNotNull { it.toIntOrNull() }.toSet()
        }

        @Synchronized
        fun removeTrackedId(context: Context, id: Int) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val ids = prefs.getStringSet(KEY_IDS, mutableSetOf()) ?: mutableSetOf()
            val updated = ids.toMutableSet()
            updated.remove(id.toString())
            prefs.edit().putStringSet(KEY_IDS, updated).apply()
        }

        @Synchronized
        fun clearTrackedIds(context: Context) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().remove(KEY_IDS).apply()
        }
    }
}
