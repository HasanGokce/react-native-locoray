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
  private val runtime get() = TrackerRuntime.get(requireNotNull(appContext.reactContext))
  override fun definition() = ModuleDefinition {
    Name("OpenLocation")
    Events("onLifecycle", "onLocation")
    OnCreate { runtime.sink = { name, payload -> sendEvent(name, payload) } }
    OnDestroy { runtime.sink = null } // Never stop tracking because a React bridge was destroyed.
    AsyncFunction("configure") { config: Map<String, Any?> ->
      check(!runtime.serviceRunning && !runtime.desiredTracking) { "STOP_BEFORE_CONFIGURE" }
      val json = JSONObject(config)
      require(json.getInt("contractVersion") == 1) { "UNSUPPORTED_CONTRACT" }
      require(json.getInt("maxLocations") in 1..100000)
      require(json.getLong("intervalMs") in 1000L..86400000L)
      require(json.getDouble("distanceFilter") in 0.0..10000.0)
      require(json.getString("accuracy") in listOf("balanced", "high"))
      json.getJSONObject("notifications").getJSONObject("foreground").getString("title")
      runtime.prefs.edit().putString("config", json.toString()).commit()
      runtime.event("configured", "stopped")
      runtime.state()
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("requestPermission") { kind: String, promise: Promise ->
      check(runtime.config != null) { "NOT_CONFIGURED" }
      check(appContext.currentActivity?.hasWindowFocus() == true) { "FOREGROUND_REQUIRED" }
      require(kind in listOf("location", "backgroundLocation", "notifications"))
      runtime.event("permission-requested", code = kind)
      runtime.prefs.edit().putBoolean("asked.$kind", true).commit()
      val permissions = when (kind) {
        "location" -> arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        "backgroundLocation" -> {
          check(runtime.hasLocation()) { "REQUEST_LOCATION_FIRST" }
          if (Build.VERSION.SDK_INT >= 29) arrayOf(Manifest.permission.ACCESS_BACKGROUND_LOCATION) else emptyArray()
        }
        else -> if (Build.VERSION.SDK_INT >= 33) arrayOf(Manifest.permission.POST_NOTIFICATIONS) else emptyArray()
      }
      // The native result is persisted and notified before resolving the request.
      if (permissions.isEmpty()) {
        runtime.event("permission-changed", code = "NOT_REQUIRED")
        promise.resolve(null)
      } else {
        val manager = requireNotNull(appContext.permissions)
        manager.askForPermissions({ results ->
          Handler(Looper.getMainLooper()).post {
            runtime.event("permission-changed", code = if (results.values.all { it.status.toString().equals("GRANTED", true) }) "GRANTED" else "DENIED")
            promise.resolve(null)
          }
        }, *permissions)
      }
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("start") {
      check(runtime.config != null) { "NOT_CONFIGURED" }
      if (!runtime.serviceRunning && !runtime.desiredTracking) {
        check(appContext.currentActivity?.hasWindowFocus() == true) { "FOREGROUND_REQUIRED" }
        if (!runtime.hasLocation()) {
          runtime.event("blocked", "blocked", "LOCATION_PERMISSION_REQUIRED")
        } else {
          runtime.desiredTracking = true
          runtime.event("starting", "starting")
          try { runtime.context.startForegroundService(Intent(runtime.context, TrackingService::class.java)) }
          catch (error: Exception) { runtime.desiredTracking = false; runtime.event("blocked", "blocked", "SERVICE_START_RESTRICTED") }
        }
      }
      runtime.state()
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("stop") {
      check(runtime.config != null) { "NOT_CONFIGURED" }
      runtime.desiredTracking = false
      if (runtime.serviceRunning) {
        runtime.stopService?.invoke()
      } else if (runtime.state()["status"] != "stopped") runtime.event("stopped", "stopped", "USER_STOPPED")
      runtime.state()
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("getPermissions") {
      fun granted(permission: String) = runtime.context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED
      fun status(granted: Boolean, kind: String) = if (granted) "granted" else if (runtime.prefs.getBoolean("asked.$kind", false)) "denied" else "notDetermined"
      mapOf(
        "location" to status(runtime.hasLocation(), "location"),
        "backgroundLocation" to status(if (Build.VERSION.SDK_INT >= 29) granted(Manifest.permission.ACCESS_BACKGROUND_LOCATION) else runtime.hasLocation(), "backgroundLocation"),
        "notifications" to status(runtime.context.getSystemService(NotificationManager::class.java).areNotificationsEnabled(), "notifications"),
        "precise" to granted(Manifest.permission.ACCESS_FINE_LOCATION)
      )
    }
    AsyncFunction("getState") { runtime.state() }
    AsyncFunction("getLocations") { limit: Int -> runtime.store.read("locations", limit) }
    AsyncFunction("clearLocations") { runtime.store.clear() }
    AsyncFunction("getHistory") { limit: Int -> runtime.store.read("history", limit) }
  }
}
