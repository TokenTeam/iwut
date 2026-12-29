package dev.tokenteam.iwut.notification

import android.app.AlarmManager
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat

internal fun notificationLaunchIntent(context: Context): PendingIntent? {
    val intent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    return PendingIntent.getActivity(
        context, 0, intent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
}

class CountdownReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            ACTION_SHOW_COUNTDOWN -> handleShowCountdown(context, intent)
            ACTION_DISMISS -> handleDismiss(context, intent)
        }
    }

    private fun handleShowCountdown(context: Context, intent: Intent) {
        val id = intent.getIntExtra("id", 0)
        val channelId = intent.getStringExtra("channelId") ?: return
        val title = intent.getStringExtra("title") ?: return
        val body = intent.getStringExtra("body") ?: ""
        val plain = intent.getBooleanExtra("plain", false)

        if (plain) {
            showPlainNotification(context, id, channelId, title, body)
        } else {
            val targetTimeMs = intent.getLongExtra("targetTimeMs", 0L)
            val triggerAtMs = intent.getLongExtra("triggerAtMs", 0L)
            val now = System.currentTimeMillis()
            if (triggerAtMs > 0 && now - triggerAtMs >= 60_000L) {
                Log.w("CourseReminder", "Alarm late by ${now - triggerAtMs} ms, expired=${now >= targetTimeMs}")
            }
            val ongoing = intent.getBooleanExtra("ongoing", true)
            val autoDismiss = intent.getBooleanExtra("autoDismiss", true)
            val manager = context.getSystemService(NotificationManager::class.java) ?: return
            postCountdown(context, manager, id, channelId, title, body, targetTimeMs, ongoing, autoDismiss)
        }

        NotificationModule.removeTrackedId(context, id)
    }

    private fun showPlainNotification(
        context: Context, id: Int, channelId: String,
        title: String, body: String,
    ) {
        val notification = NotificationCompat.Builder(context, channelId)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setSmallIcon(R.drawable.ic_notification)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(notificationLaunchIntent(context))
            .setAutoCancel(true)
            .build()

        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(id, notification)
    }

    private fun handleDismiss(context: Context, intent: Intent) {
        val id = intent.getIntExtra("id", 0)
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val target = intent.getLongExtra("targetTimeMs", 0L)
        val active = manager.activeNotifications.firstOrNull { it.id == id && it.tag == null }
        if (active?.notification?.`when` != target) return
        manager.cancel(id)
    }

    companion object {
        const val ACTION_SHOW_COUNTDOWN = "dev.tokenteam.iwut.notification.SHOW_COUNTDOWN"
        const val ACTION_DISMISS = "dev.tokenteam.iwut.notification.DISMISS"
    }
}

internal fun postCountdown(
    context: Context, manager: NotificationManager, id: Int, channelId: String,
    title: String, body: String, targetTimeMs: Long,
    ongoing: Boolean, autoDismiss: Boolean,
) {
    if (targetTimeMs <= System.currentTimeMillis()) return

    val builder = NotificationCompat.Builder(context, channelId)
        .setContentTitle(title)
        .setContentText(body)
        .setSmallIcon(R.drawable.ic_notification)
        .setWhen(targetTimeMs)
        .setUsesChronometer(true)
        .setChronometerCountDown(true)
        .setOngoing(ongoing)
        .setCategory(NotificationCompat.CATEGORY_EVENT)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setContentIntent(notificationLaunchIntent(context))
        .setAutoCancel(!ongoing)
        .setOnlyAlertOnce(true)

    if (Build.VERSION.SDK_INT >= 36) {
        builder.setRequestPromotedOngoing(true)
        builder.setShortCriticalText(body)
    }

    val remaining = targetTimeMs - System.currentTimeMillis()
    if (remaining <= 0) return
    if (autoDismiss) builder.setTimeoutAfter(remaining)
    manager.notify(id, builder.build())
    if (!autoDismiss) return

    // 系统超时撤销可能滞后
    val alarms = context.getSystemService(AlarmManager::class.java) ?: return
    val dismiss = Intent(context, CountdownReceiver::class.java).apply {
        action = CountdownReceiver.ACTION_DISMISS
        putExtra("id", id)
        putExtra("targetTimeMs", targetTimeMs)
    }
    val operation = PendingIntent.getBroadcast(
        context, id, dismiss, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    try {
        alarms.setExact(AlarmManager.RTC, targetTimeMs, operation)
    } catch (_: SecurityException) {
        alarms.set(AlarmManager.RTC, targetTimeMs, operation)
    }
}
