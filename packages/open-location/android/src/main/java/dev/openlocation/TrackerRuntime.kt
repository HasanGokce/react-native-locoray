package dev.openlocation

import android.Manifest
import android.app.*
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import org.json.JSONObject
import java.util.UUID

/** Process-wide owner. No React context is retained by the location service. */
internal class TrackerRuntime private constructor(val context: Context) {
  companion object {
    @Volatile private var instance: TrackerRuntime? = null
    fun get(context: Context): TrackerRuntime = instance ?: synchronized(this) {
      instance ?: TrackerRuntime(context.applicationContext).also { instance = it }
    }
    const val SERVICE_ID = 41001
    const val SERVICE_CHANNEL = "open-location-tracking-v1"
    const val EVENTS_CHANNEL = "open-location-events-v1"
    val events = listOf("configured", "permission-requested", "permission-changed", "starting", "started", "stopped", "blocked", "error")
  }
  val prefs = context.getSharedPreferences("open-location", Context.MODE_PRIVATE)
  val store = LocationStore(context)
  var sink: ((String, Map<String, Any?>) -> Unit)? = null
  var serviceRunning = false
  var desiredTracking = false
  var stopService: (() -> Unit)? = null
  val config: JSONObject? get() = prefs.getString("config", null)?.let { JSONObject(it) }
  init {
    val manager = context.getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(NotificationChannel(SERVICE_CHANNEL, "Konum takibi", NotificationManager.IMPORTANCE_LOW))
    manager.createNotificationChannel(NotificationChannel(EVENTS_CHANNEL, "Konum takip durumları", NotificationManager.IMPORTANCE_DEFAULT))
    if (prefs.getString("status", "unconfigured") in listOf("tracking", "starting")) {
      event("blocked", "blocked", "PROCESS_RESTART_REQUIRES_START")
    }
  }
  @Synchronized fun state(): Map<String, Any> = mapOf(
    "status" to (prefs.getString("status", "unconfigured") ?: "unconfigured"),
    "updatedAt" to prefs.getLong("updatedAt", 0).toDouble()
  )
  @Synchronized fun event(type: String, status: String = state()["status"] as String, code: String = "OK") {
    val timestamp = System.currentTimeMillis()
    prefs.edit().putString("status", status).putLong("updatedAt", timestamp).commit()
    val value = mapOf("id" to UUID.randomUUID().toString(), "type" to type, "status" to status, "timestamp" to timestamp.toDouble(), "code" to code)
    store.append("history", JSONObject(value), 200)
    // Native delivery happens independently of whether the JS event sink exists.
    val notices = config?.optJSONObject("notifications")
    val selected = notices?.optJSONArray("events")
    if (selected != null && (0 until selected.length()).any { selected.getString(it) == type }) {
      val message = notices.getJSONObject("messages").getJSONObject(type)
      if (Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
        try {
          context.getSystemService(NotificationManager::class.java).notify(42000 + events.indexOf(type), notification(message, false))
        } catch (error: SecurityException) { android.util.Log.w("OpenLocation", "NOTIFICATION_DELIVERY_DENIED") }
      }
    }
    sink?.invoke("onLifecycle", value)
  }
  fun notification(message: JSONObject, ongoing: Boolean): Notification {
    val builder = Notification.Builder(context, if (ongoing) SERVICE_CHANNEL else EVENTS_CHANNEL)
      .setSmallIcon(context.applicationInfo.icon.takeIf { it != 0 } ?: android.R.drawable.ic_menu_mylocation)
      .setContentTitle(message.getString("title")).setContentText(message.getString("body"))
      .setVisibility(Notification.VISIBILITY_PRIVATE).setOngoing(ongoing).setAutoCancel(!ongoing)
      .setCategory(if (ongoing) Notification.CATEGORY_SERVICE else Notification.CATEGORY_STATUS)
    context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
      builder.setContentIntent(PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    }
    if (ongoing) {
      val stop = Intent(context, TrackingService::class.java).setAction("dev.openlocation.STOP")
      builder.addAction(Notification.Action.Builder(null, "Durdur", PendingIntent.getService(context, 1, stop, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)).build())
    }
    return builder.build()
  }
  fun hasLocation(): Boolean = context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED || context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
}
