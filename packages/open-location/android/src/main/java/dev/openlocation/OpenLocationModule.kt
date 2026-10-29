package dev.openlocation

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.app.NotificationManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject

class OpenLocationModule : Module() {
  private val tracker get() = TrackerRuntime.get(requireNotNull(appContext.reactContext))
  override fun definition() = ModuleDefinition {
    Name("OpenLocation")
    Events("onLifecycle", "onLocation")
    OnCreate { tracker.sink = { name, payload -> sendEvent(name, payload) } }
    OnDestroy { tracker.sink = null } // Never stop tracking because a React bridge was destroyed.
    AsyncFunction("configure") { config: Map<String, Any?> ->
      check(!tracker.serviceRunning && !tracker.desiredTracking) { "STOP_BEFORE_CONFIGURE" }
      val json = JSONObject(config)
      require(json.getInt("contractVersion") == 1) { "UNSUPPORTED_CONTRACT" }
      require(json.getInt("maxLocations") in 1..100000)
      require(json.getLong("intervalMs") in 1000L..86400000L)
      require(json.getDouble("distanceFilter") in 0.0..10000.0)
      require(json.getString("accuracy") in listOf("balanced", "high"))
      json.getJSONObject("notifications").getJSONObject("foreground").getString("title")
      tracker.prefs.edit().putString("config", json.toString()).commit()
      tracker.event("configured", "stopped")
      tracker.state()
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("requestPermission") { kind: String, promise: Promise ->
      check(tracker.config != null) { "NOT_CONFIGURED" }
      check(appContext.currentActivity?.hasWindowFocus() == true) { "FOREGROUND_REQUIRED" }
      require(kind in listOf("location", "backgroundLocation", "notifications"))
      tracker.event("permission-requested", code = kind)
      tracker.prefs.edit().putBoolean("asked.$kind", true).commit()
      val permissions = when (kind) {
        "location" -> arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        "backgroundLocation" -> {
          check(tracker.hasLocation()) { "REQUEST_LOCATION_FIRST" }
          if (Build.VERSION.SDK_INT >= 29) arrayOf(Manifest.permission.ACCESS_BACKGROUND_LOCATION) else emptyArray()
        }
        else -> if (Build.VERSION.SDK_INT >= 33) arrayOf(Manifest.permission.POST_NOTIFICATIONS) else emptyArray()
      }
      // The native result is persisted and notified before resolving the request.
      if (permissions.isEmpty()) {
        tracker.event("permission-changed", code = "NOT_REQUIRED")
        promise.resolve(null)
      } else {
        val manager = requireNotNull(appContext.permissions)
        manager.askForPermissions({ results ->
          Handler(Looper.getMainLooper()).post {
            tracker.event("permission-changed", code = if (results.values.all { it.status.toString().equals("GRANTED", true) }) "GRANTED" else "DENIED")
            promise.resolve(null)
          }
        }, *permissions)
      }
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("start") {
      check(tracker.config != null) { "NOT_CONFIGURED" }
      if (!tracker.serviceRunning && !tracker.desiredTracking) {
        check(appContext.currentActivity?.hasWindowFocus() == true) { "FOREGROUND_REQUIRED" }
        if (!tracker.hasLocation()) {
          tracker.event("blocked", "blocked", "LOCATION_PERMISSION_REQUIRED")
        } else {
          tracker.desiredTracking = true
          tracker.event("starting", "starting")
          try { tracker.context.startForegroundService(Intent(tracker.context, TrackingService::class.java)) }
          catch (error: Exception) { tracker.desiredTracking = false; tracker.event("blocked", "blocked", "SERVICE_START_RESTRICTED") }
        }
      }
      tracker.state()
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("stop") {
      check(tracker.config != null) { "NOT_CONFIGURED" }
      tracker.desiredTracking = false
      if (tracker.serviceRunning) {
        tracker.stopService?.invoke()
      } else if (tracker.state()["status"] != "stopped") tracker.event("stopped", "stopped", "USER_STOPPED")
      tracker.state()
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("getPermissions") {
      fun granted(permission: String) = tracker.context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED
      fun status(granted: Boolean, kind: String) = if (granted) "granted" else if (tracker.prefs.getBoolean("asked.$kind", false)) "denied" else "notDetermined"
      mapOf(
        "location" to status(tracker.hasLocation(), "location"),
        "backgroundLocation" to status(if (Build.VERSION.SDK_INT >= 29) granted(Manifest.permission.ACCESS_BACKGROUND_LOCATION) else tracker.hasLocation(), "backgroundLocation"),
        "notifications" to status(tracker.context.getSystemService(NotificationManager::class.java).areNotificationsEnabled(), "notifications"),
        "precise" to granted(Manifest.permission.ACCESS_FINE_LOCATION)
      )
    }
    AsyncFunction("getState") { tracker.state() }
    AsyncFunction("getLocations") { limit: Int -> tracker.store.read("locations", limit) }
    AsyncFunction("clearLocations") { tracker.store.clear() }
    AsyncFunction("getHistory") { limit: Int -> tracker.store.read("history", limit) }
  }
}
