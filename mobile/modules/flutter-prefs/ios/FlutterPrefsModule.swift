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

    AsyncFunction("pendingLegacyNotificationIds") { (_: [Int], promise: Promise) in
      UNUserNotificationCenter.current().getPendingNotificationRequests { requests in
        promise.resolve(requests.compactMap(legacyId))
      }
    }

    AsyncFunction("cancelLegacyNotifications") { (ids: [Int], promise: Promise) in
      let pending = Set(ids)
      let center = UNUserNotificationCenter.current()
      center.getPendingNotificationRequests { requests in
        let legacy = requests.compactMap { request -> String? in
          guard let id = legacyId(request), pending.contains(id) else { return nil }
          return request.identifier
        }
        center.removePendingNotificationRequests(withIdentifiers: legacy)
        promise.resolve(nil)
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
private func legacyId(_ request: UNNotificationRequest) -> Int? {
  let info = request.content.userInfo
  guard info["NotificationId"] != nil, info["presentAlert"] != nil, info["presentSound"] != nil else { return nil }
  return Int(request.identifier)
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
