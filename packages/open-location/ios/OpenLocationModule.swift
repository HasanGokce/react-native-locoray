import ExpoModulesCore

public final class OpenLocationModule: Module {
  public func definition() -> ModuleDefinition {
    Name("OpenLocation")
    Events("onLifecycle", "onLocation")
    OnCreate {
      DispatchQueue.main.async { TrackerEngine.shared.sink = { [weak self] name, payload in self?.sendEvent(name, payload) } }
    }
    OnDestroy { DispatchQueue.main.async { TrackerEngine.shared.sink = nil } }
    AsyncFunction("configure") { (config: [String: Any]) in try TrackerEngine.shared.configure(config) }.runOnQueue(.main)
    AsyncFunction("requestPermission") { (kind: String, promise: Promise) in
      do {
        try TrackerEngine.shared.requestPermission(kind) { error in
          if let error { promise.reject(error) }
          else { promise.resolve(nil) }
        }
      } catch { promise.reject(error) }
    }.runOnQueue(.main)
    AsyncFunction("start") { try TrackerEngine.shared.start() }.runOnQueue(.main)
    AsyncFunction("stop") { try TrackerEngine.shared.stop() }.runOnQueue(.main)
    AsyncFunction("getPermissions") { (promise: Promise) in
      TrackerEngine.shared.permissions { result in promise.resolve(result) }
    }.runOnQueue(.main)
    AsyncFunction("getState") { TrackerEngine.shared.state() }.runOnQueue(.main)
    AsyncFunction("getLocations") { (limit: Int) in try TrackerEngine.shared.store().read("locations", limit: limit) }.runOnQueue(.main)
    AsyncFunction("clearLocations") { try TrackerEngine.shared.store().clear() }.runOnQueue(.main)
    AsyncFunction("getHistory") { (limit: Int) in try TrackerEngine.shared.store().read("history", limit: limit) }.runOnQueue(.main)
  }
}
