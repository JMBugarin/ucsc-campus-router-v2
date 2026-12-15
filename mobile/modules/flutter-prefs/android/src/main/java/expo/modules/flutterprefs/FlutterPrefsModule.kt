package expo.modules.flutterprefs

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Reads what the Flutter app stored with shared_preferences: the `FlutterSharedPreferences` file, keys starting
 * `flutter.`. Lists and doubles are strings with the plugin's prefixes; they are decoded in TypeScript.
 */
class FlutterPrefsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlutterPrefs")

    AsyncFunction("readAll") {
      val context = appContext.reactContext ?: return@AsyncFunction emptyList<Map<String, Any>>()
      context.getSharedPreferences("FlutterSharedPreferences", Context.MODE_PRIVATE).all
        .filterKeys { it.startsWith("flutter.") }
        .map { (key, value) -> entry(key, value) }
    }
  }

  private fun entry(key: String, value: Any?): Map<String, Any> = when (value) {
    is Boolean -> mapOf("key" to key, "type" to "bool", "value" to value)
    is Long -> mapOf("key" to key, "type" to "int", "value" to value.toDouble())
    is Int -> mapOf("key" to key, "type" to "int", "value" to value.toDouble())
    is Float -> mapOf("key" to key, "type" to "double", "value" to value.toDouble())
    is String -> mapOf("key" to key, "type" to "string", "value" to value)
    else -> mapOf("key" to key, "type" to "other")
  }
}
