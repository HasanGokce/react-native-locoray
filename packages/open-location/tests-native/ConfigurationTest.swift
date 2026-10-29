import Foundation

@main enum ConfigurationTest {
  static func main() throws {
    var native: [String: Any] = ["contractVersion": 1, "distanceFilter": 25.0, "maxLocations": 1000, "intervalMs": 10000, "accuracy": "balanced", "notifications": [String: Any]()]
    try NativeConfiguration.validate(native)
    // JS numbers arrive through untyped dictionaries as Double on Expo's bridge.
    native["contractVersion"] = 1.0
    native["maxLocations"] = 1000.0
    native["intervalMs"] = 10000.0
    try NativeConfiguration.validate(native)
    print("PASS: integer-valued JS numbers accepted")
    for (key, value) in [("maxLocations", 1.5), ("intervalMs", Double.infinity), ("distanceFilter", -1.0)] {
      var invalid = native; invalid[key] = value
      do { try NativeConfiguration.validate(invalid); fatalError("Must reject \(key)") }
      catch { }
    }
    print("PASS: invalid bounds and fractional integer fields rejected")
  }
}
