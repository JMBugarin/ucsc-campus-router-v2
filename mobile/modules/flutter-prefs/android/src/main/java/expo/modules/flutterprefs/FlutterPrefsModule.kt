package expo.modules.flutterprefs

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONException

/**
 * What the Flutter build left on the phone: the `FlutterSharedPreferences` file, keys starting `flutter.` (lists and
 * doubles are strings with the plugin's prefixes, decoded in TypeScript), and the alarms flutter_local_notifications set.
 */
class FlutterPrefsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("FlutterPrefs")

    AsyncFunction("readAll") {
      context.getSharedPreferences("FlutterSharedPreferences", Context.MODE_PRIVATE).all
        .filterKeys { it.startsWith("flutter.") }
        .map { (key, value) -> entry(key, value) }
    }

    AsyncFunction("pendingLegacyNotificationIds") { ids: List<Int> ->
      val context = context
      (ids.toSet() + cachedIds(context)).filter { legacyAlarm(context, it) != null }
    }

    AsyncFunction("cancelLegacyNotifications") { ids: List<Int> ->
      val context = context
      val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
      for (id in ids) {
        val pending = legacyAlarm(context, id) ?: continue
        alarms.cancel(pending)
        pending.cancel()
      }
    }
  }

  // Flutter uses an immutable broadcast and the notification id as request code. Expo uses a different receiver.
  private fun legacyAlarm(context: Context, id: Int): PendingIntent? =
    PendingIntent.getBroadcast(
      context,
      id,
      Intent().setComponent(ComponentName(context.packageName, LEGACY_RECEIVER)),
      PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE,
    )

  // The plugin's own list of what it scheduled, kept to set the alarms again after a restart.
  private fun cachedIds(context: Context): Set<Int> {
    val json = context.getSharedPreferences(LEGACY_CACHE, Context.MODE_PRIVATE).all[LEGACY_CACHE] as? String
      ?: return emptySet()
    return try {
      val list = JSONArray(json)
      (0 until list.length())
        .mapNotNull { list.optJSONObject(it)?.opt("id")?.toString()?.toIntOrNull() }
        .toSet()
    } catch (e: JSONException) {
      emptySet()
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

  private companion object {
    const val LEGACY_RECEIVER = "com.dexterous.flutterlocalnotifications.ScheduledNotificationReceiver"
    const val LEGACY_CACHE = "scheduled_notifications"
  }
}
