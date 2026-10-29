import Foundation
import UserNotifications

final class NotificationPresenter: NSObject, UNUserNotificationCenterDelegate {
  static let shared = NotificationPresenter()
  private weak var previous: UNUserNotificationCenterDelegate?
  func install() {
    let center = UNUserNotificationCenter.current()
    if center.delegate !== self { previous = center.delegate; center.delegate = self }
  }
  func send(type: String, message: [String: Any]) {
    let content = UNMutableNotificationContent()
    content.title = message["title"] as? String ?? "Konum takibi"
    content.body = message["body"] as? String ?? "Durum güncellendi."
    content.sound = .default
    content.threadIdentifier = "open-location"
    content.userInfo = ["openLocation": true, "event": type]
    UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "open-location.\(type)", content: content, trigger: nil)) { error in
      if error != nil { NSLog("[OpenLocation] NOTIFICATION_DELIVERY_FAILED") }
    }
  }
  func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completion: @escaping (UNNotificationPresentationOptions) -> Void) {
    if notification.request.content.userInfo["openLocation"] as? Bool == true { completion([.banner, .list, .sound]) }
    else if let previous, previous.responds(to: #selector(userNotificationCenter(_:willPresent:withCompletionHandler:))) {
      previous.userNotificationCenter?(center, willPresent: notification, withCompletionHandler: completion)
    } else { completion([]) }
  }
  func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completion: @escaping () -> Void) {
    if let previous, previous.responds(to: #selector(userNotificationCenter(_:didReceive:withCompletionHandler:))) {
      previous.userNotificationCenter?(center, didReceive: response, withCompletionHandler: completion)
    } else { completion() }
  }
  override func responds(to selector: Selector!) -> Bool { super.responds(to: selector) || (previous?.responds(to: selector) ?? false) }
  override func forwardingTarget(for selector: Selector!) -> Any? { previous?.responds(to: selector) == true ? previous : super.forwardingTarget(for: selector) }
}
