import ExpoModulesCore
import UserNotifications

/// What the Flutter build left on the phone: the values shared_preferences kept in the app's own `UserDefaults`
/// domain under `flutter.` keys, and the notifications flutter_local_notifications scheduled.
public class FlutterPrefsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FlutterPrefs")

    // The plugin reads the app's persistent domain only, so registered and global defaults are left out here too.
    AsyncFunction("readAll") { () throws -> [[String: Any]] in
      guard let domain = Bundle.main.bundleIdentifier else {
        throw NoBundleIdentifierException()
      }
      let stored = UserDefaults.standard.persistentDomain(forName: domain) ?? [:]
      return stored
        .filter { $0.key.hasPrefix("flutter.") }
        .map { key, value in entry(key, value) }
    }

    // Removes the requests the Flutter build scheduled and leaves every other one. Safe to call again.
    AsyncFunction("cancelLegacyNotifications") { (_: [Int], promise: Promise) in
      let center = UNUserNotificationCenter.current()
      center.getPendingNotificationRequests { requests in
        let legacy = requests.filter { isFlutterRequest($0.content.userInfo) }.map { $0.identifier }
        center.removePendingNotificationRequests(withIdentifiers: legacy)
        promise.resolve(legacy.count)
      }
    }
  }
}

internal final class NoBundleIdentifierException: Exception {
  override var reason: String {
    "The app has no bundle identifier"
  }
}

/// flutter_local_notifications puts these keys in every request it makes; Expo's requests never have them.
private func isFlutterRequest(_ info: [AnyHashable: Any]) -> Bool {
  info["NotificationId"] != nil && info["presentAlert"] != nil && info["presentSound"] != nil
}

private func entry(_ key: String, _ value: Any) -> [String: Any] {
  if let number = value as? NSNumber {
    if CFGetTypeID(number) == CFBooleanGetTypeID() {
      return ["key": key, "type": "bool", "value": number.boolValue]
    }
    if CFNumberIsFloatType(number as CFNumber) {
      return ["key": key, "type": "double", "value": number.doubleValue]
    }
    return ["key": key, "type": "int", "value": number.doubleValue]
  }
  if let text = value as? String {
    return ["key": key, "type": "string", "value": text]
  }
  if let list = value as? [String] {
    return ["key": key, "type": "stringList", "value": list]
  }
  return ["key": key, "type": "other"]
}
