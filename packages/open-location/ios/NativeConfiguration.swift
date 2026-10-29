import Foundation
import CoreFoundation

// JS dictionaries carry numbers as doubles; validate numeric values, not Swift casts.
enum NativeConfiguration {
  private static func number(_ raw: Any?, range: ClosedRange<Double>, integer: Bool = false) -> Bool {
    guard let value = raw as? NSNumber, CFGetTypeID(value) != CFBooleanGetTypeID() else { return false }
    let number = value.doubleValue
    return number.isFinite && range.contains(number) && (!integer || number.rounded(.towardZero) == number)
  }
  static func validate(_ value: [String: Any]) throws {
    guard number(value["contractVersion"], range: 1...1, integer: true),
      number(value["distanceFilter"], range: 0...10000),
      number(value["maxLocations"], range: 1...100000, integer: true),
      number(value["intervalMs"], range: 1000...86400000, integer: true),
      let accuracy = value["accuracy"] as? String, ["balanced", "high"].contains(accuracy),
      value["notifications"] is [String: Any] else {
      throw NSError(domain: "OpenLocation", code: 1, userInfo: [NSLocalizedDescriptionKey: "INVALID_CONFIGURATION"])
    }
  }
}
