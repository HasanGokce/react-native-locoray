import Foundation
import CoreLocation
import UserNotifications
import UIKit

final class TrackerEngine: NSObject, CLLocationManagerDelegate {
  static let shared = TrackerEngine()
  private let manager = CLLocationManager()
  private let defaults = UserDefaults.standard
  private var storage: LocationStore?
  private var storageError: Error?
  var sink: ((String, [String: Any]) -> Void)?
  private(set) var active = false
  private var config: [String: Any]? {
    guard let data = defaults.data(forKey: "open-location.config") else { return nil }
    return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
  }
  private override init() {
    super.init()
    do { storage = try LocationStore() } catch { storageError = error }
    manager.delegate = self
    NotificationPresenter.shared.install()
    if ["tracking", "starting"].contains(state()["status"] as? String ?? "") {
      event("blocked", status: "blocked", code: "PROCESS_RESTART_REQUIRES_START")
    }
  }
  func store() throws -> LocationStore {
    if let storageError { throw storageError }
    guard let storage else { throw failure("LOCAL_STORAGE_FAILED") }
    return storage
  }
  private func failure(_ code: String) -> NSError { NSError(domain: "OpenLocation", code: 1, userInfo: [NSLocalizedDescriptionKey: code]) }
  func state() -> [String: Any] {
    ["status": defaults.string(forKey: "open-location.status") ?? "unconfigured", "updatedAt": defaults.double(forKey: "open-location.updatedAt")]
  }
  func event(_ type: String, status: String? = nil, code: String = "OK") {
    let next = status ?? (state()["status"] as! String)
    let timestamp = Date().timeIntervalSince1970 * 1000
    defaults.set(next, forKey: "open-location.status")
    defaults.set(timestamp, forKey: "open-location.updatedAt")
    let record: [String: Any] = ["id": UUID().uuidString, "type": type, "status": next, "timestamp": timestamp, "code": code]
    do { try store().append("history", record, max: 200) }
    catch { NSLog("[OpenLocation] HISTORY_PERSISTENCE_FAILED") }
    if let notifications = config?["notifications"] as? [String: Any],
       let events = notifications["events"] as? [String], events.contains(type),
       let messages = notifications["messages"] as? [String: [String: Any]], let message = messages[type] {
      NotificationPresenter.shared.send(type: type, message: message)
    }
    sink?("onLifecycle", record)
  }
  func configure(_ value: [String: Any]) throws -> [String: Any] {
    _ = try store()
    guard !active else { throw failure("STOP_BEFORE_CONFIGURE") }
    guard value["contractVersion"] as? Int == 1,
      let distance = value["distanceFilter"] as? Double, (0...10000).contains(distance),
      let capacity = value["maxLocations"] as? Int, (1...100000).contains(capacity),
      let interval = value["intervalMs"] as? Int, (1000...86400000).contains(interval),
      let accuracy = value["accuracy"] as? String, ["balanced", "high"].contains(accuracy),
      value["notifications"] is [String: Any] else { throw failure("INVALID_CONFIGURATION") }
    defaults.set(try JSONSerialization.data(withJSONObject: value), forKey: "open-location.config")
    NotificationPresenter.shared.install()
    event("configured", status: "stopped")
    return state()
  }
  func requestPermission(_ kind: String, completion: @escaping (Error?) -> Void) throws {
    guard config != nil else { throw failure("NOT_CONFIGURED") }
    guard UIApplication.shared.applicationState == .active else { throw failure("FOREGROUND_REQUIRED") }
    guard ["location", "backgroundLocation", "notifications"].contains(kind) else { throw failure("UNKNOWN_PERMISSION_KIND") }
    if kind == "backgroundLocation" && manager.authorizationStatus == .notDetermined { throw failure("REQUEST_LOCATION_FIRST") }
    event("permission-requested", code: kind)
    switch kind {
    case "location":
      if manager.authorizationStatus == .notDetermined { manager.requestWhenInUseAuthorization() }
      else { event("permission-changed", code: permissionCode()) }
      completion(nil)
    case "backgroundLocation":
      if manager.authorizationStatus == .authorizedWhenInUse { manager.requestAlwaysAuthorization() }
      else { event("permission-changed", code: permissionCode()) }
      completion(nil)
    default:
      UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { granted, error in
        DispatchQueue.main.async {
          self.event("permission-changed", code: granted ? "GRANTED" : "DENIED")
          completion(error)
        }
      }
    }
  }
  func permissions(completion: @escaping ([String: Any]) -> Void) {
    let auth = manager.authorizationStatus
    let location = auth == .notDetermined ? "notDetermined" : ([CLAuthorizationStatus.authorizedAlways, .authorizedWhenInUse].contains(auth) ? "granted" : "denied")
    let background = auth == .notDetermined ? "notDetermined" : (auth == .authorizedAlways ? "granted" : "denied")
    let precise = manager.accuracyAuthorization == .fullAccuracy
    UNUserNotificationCenter.current().getNotificationSettings { settings in
      let notices = settings.authorizationStatus == .notDetermined ? "notDetermined" : (settings.authorizationStatus == .denied ? "denied" : "granted")
      completion(["location": location, "backgroundLocation": background, "notifications": notices, "precise": precise])
    }
  }
  func start() throws -> [String: Any] {
    _ = try store()
    guard let config else { throw failure("NOT_CONFIGURED") }
    if active { return state() }
    guard UIApplication.shared.applicationState == .active else { throw failure("FOREGROUND_REQUIRED") }
    guard manager.authorizationStatus == .authorizedAlways || manager.authorizationStatus == .authorizedWhenInUse else {
      event("blocked", status: "blocked", code: "LOCATION_PERMISSION_REQUIRED"); return state()
    }
    guard CLLocationManager.locationServicesEnabled() else {
      event("blocked", status: "blocked", code: "LOCATION_SERVICES_DISABLED"); return state()
    }
    guard (Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String])?.contains("location") == true else { throw failure("MISSING_BACKGROUND_LOCATION_MODE") }
    event("starting", status: "starting")
    manager.desiredAccuracy = config["accuracy"] as? String == "high" ? kCLLocationAccuracyBest : kCLLocationAccuracyHundredMeters
    manager.distanceFilter = config["distanceFilter"] as? Double ?? 25
    manager.allowsBackgroundLocationUpdates = true
    manager.showsBackgroundLocationIndicator = true
    manager.pausesLocationUpdatesAutomatically = false
    manager.startUpdatingLocation()
    active = true
    event("started", status: "tracking")
    return state()
  }
  func stop() throws -> [String: Any] {
    guard config != nil else { throw failure("NOT_CONFIGURED") }
    manager.stopUpdatingLocation(); active = false
    if state()["status"] as? String != "stopped" { event("stopped", status: "stopped", code: "USER_STOPPED") }
    return state()
  }
  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard active else { return }
    for location in locations where location.horizontalAccuracy >= 0 {
      let record: [String: Any] = ["id": UUID().uuidString, "latitude": location.coordinate.latitude, "longitude": location.coordinate.longitude,
        "accuracy": location.horizontalAccuracy, "timestamp": location.timestamp.timeIntervalSince1970 * 1000]
      do {
        try store().append("locations", record, max: config?["maxLocations"] as? Int ?? 1000)
        sink?("onLocation", record)
      } catch { event("error", code: "LOCATION_PERSISTENCE_FAILED") }
    }
  }
  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    guard config != nil else { return }
    event("permission-changed", code: permissionCode())
    if active && manager.authorizationStatus != .authorizedAlways && manager.authorizationStatus != .authorizedWhenInUse {
      manager.stopUpdatingLocation(); active = false
      event("blocked", status: "blocked", code: "LOCATION_PERMISSION_REVOKED")
    }
  }
  private func permissionCode() -> String {
    switch manager.authorizationStatus {
    case .authorizedAlways: return "ALWAYS"
    case .authorizedWhenInUse: return "WHEN_IN_USE"
    case .denied, .restricted: return "DENIED"
    default: return "NOT_DETERMINED"
    }
  }
  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    if (error as? CLError)?.code == .denied {
      manager.stopUpdatingLocation(); active = false
      event("blocked", status: "blocked", code: "LOCATION_PERMISSION_REVOKED")
    } else { event("error", code: "LOCATION_UNAVAILABLE") }
  }
}
