import ExpoModulesCore

/// Reads what the Flutter app stored with shared_preferences: `UserDefaults.standard`, keys starting `flutter.`.
public class FlutterPrefsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FlutterPrefs")

    AsyncFunction("readAll") { () -> [[String: Any]] in
      UserDefaults.standard.dictionaryRepresentation()
        .filter { $0.key.hasPrefix("flutter.") }
        .map { key, value in entry(key, value) }
    }
  }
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
