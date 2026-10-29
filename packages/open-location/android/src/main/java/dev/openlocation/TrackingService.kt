package dev.openlocation

import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.IBinder
import android.os.Looper
import org.json.JSONObject
import java.util.UUID

class TrackingService : Service(), LocationListener {
  private lateinit var runtime: TrackerRuntime
  private lateinit var manager: LocationManager
  override fun onCreate() {
    super.onCreate()
    runtime = TrackerRuntime.get(this)
    manager = getSystemService(LocationManager::class.java)
    runtime.stopService = { shutdown() }
  }
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == "dev.openlocation.STOP") { shutdown(); return START_NOT_STICKY }
    if (runtime.serviceRunning) return START_NOT_STICKY
    try {
      val config = runtime.config ?: error("NOT_CONFIGURED")
      val notice = runtime.notification(config.getJSONObject("notifications").getJSONObject("foreground"), true)
      if (Build.VERSION.SDK_INT >= 29) startForeground(TrackerRuntime.SERVICE_ID, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
      else startForeground(TrackerRuntime.SERVICE_ID, notice)
      if (!runtime.desiredTracking) { stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); return START_NOT_STICKY }
      check(runtime.hasLocation()) { "LOCATION_PERMISSION_REQUIRED" }
      val provider = if (config.getString("accuracy") == "high") LocationManager.GPS_PROVIDER else LocationManager.NETWORK_PROVIDER
      val available = listOf(provider, LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER).distinct().firstOrNull { manager.isProviderEnabled(it) }
        ?: error("LOCATION_SERVICES_DISABLED")
      manager.requestLocationUpdates(available, config.getLong("intervalMs"), config.getDouble("distanceFilter").toFloat(), this, Looper.getMainLooper())
      runtime.serviceRunning = true
      runtime.event("started", "tracking")
    } catch (error: Exception) {
      manager.removeUpdates(this)
      runtime.serviceRunning = false
      runtime.desiredTracking = false
      runtime.event("blocked", "blocked", when (error) { is SecurityException -> "LOCATION_PERMISSION_REQUIRED"; else -> "SERVICE_START_FAILED" })
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf()
    }
    return START_NOT_STICKY
  }
  override fun onLocationChanged(location: Location) {
    if (!runtime.serviceRunning || !runtime.desiredTracking) return
    try {
      if (!location.hasAccuracy() || location.accuracy < 0) return
      val record = mapOf("id" to UUID.randomUUID().toString(), "latitude" to location.latitude, "longitude" to location.longitude, "accuracy" to location.accuracy.toDouble(), "timestamp" to location.time.toDouble())
      runtime.store.append("locations", JSONObject(record), runtime.config!!.getInt("maxLocations"))
      runtime.sink?.invoke("onLocation", record)
    } catch (error: Exception) { runtime.event("error", code = "LOCATION_PERSISTENCE_FAILED") }
  }
  override fun onProviderDisabled(provider: String) {
    runtime.event("blocked", "blocked", "LOCATION_SERVICES_DISABLED")
  }
  override fun onProviderEnabled(provider: String) {
    if (runtime.serviceRunning) runtime.event("started", "tracking", "LOCATION_SERVICES_RESTORED")
  }
  private fun shutdown() {
    runtime.desiredTracking = false
    manager.removeUpdates(this)
    runtime.serviceRunning = false
    if (runtime.state()["status"] != "stopped") runtime.event("stopped", "stopped", "USER_STOPPED")
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }
  override fun onDestroy() {
    runtime.stopService = null
    manager.removeUpdates(this)
    if (runtime.serviceRunning) {
      runtime.serviceRunning = false
      runtime.desiredTracking = false
      runtime.event("blocked", "blocked", "SERVICE_DESTROYED")
    }
    super.onDestroy()
  }
  override fun onBind(intent: Intent?): IBinder? = null
}
