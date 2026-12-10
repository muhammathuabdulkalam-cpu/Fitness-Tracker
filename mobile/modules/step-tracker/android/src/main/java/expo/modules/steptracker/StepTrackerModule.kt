package expo.modules.steptracker

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.SensorManager
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class StepTrackerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("StepTracker")

    AsyncFunction("startTracking") {
        uid: String,
        refreshToken: String,
        apiKey: String,
        syncUrl: String,
        date: String,
        initialSteps: Int ->
      val context = appContext.reactContext ?: throw IllegalStateException("App context is unavailable.")
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
        context.checkSelfPermission(Manifest.permission.ACTIVITY_RECOGNITION) != PackageManager.PERMISSION_GRANTED) {
        throw SecurityException("Allow physical activity access to count steps.")
      }
      StepTrackerPrefs.secure(context).edit()
        .putString(StepTrackerPrefs.UID, uid)
        .putString(StepTrackerPrefs.REFRESH_TOKEN, refreshToken)
        .putString(StepTrackerPrefs.API_KEY, apiKey)
        .putString(StepTrackerPrefs.SYNC_URL, syncUrl)
        .apply()
      val state = StepTrackerPrefs.state(context)
      val edit = state.edit()
      if (!state.getBoolean(StepTrackerPrefs.TRACKING_ENABLED, false)) {
        edit.remove(StepTrackerPrefs.LAST_SENSOR_COUNTER)
      }
      edit.putInt("steps_$date", maxOf(state.getInt("steps_$date", 0), initialSteps.coerceIn(0, 300000)))
        .putBoolean(StepTrackerPrefs.TRACKING_ENABLED, true)
        .putBoolean(StepTrackerPrefs.USER_PAUSED, false)
        .apply()
      val intent = Intent(context, StepCounterService::class.java).setAction(StepCounterService.ACTION_START)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
      getStatus(context)
    }

    AsyncFunction("stopTracking") {
      val context = appContext.reactContext ?: throw IllegalStateException("App context is unavailable.")
      StepTrackerPrefs.state(context).edit()
        .putBoolean(StepTrackerPrefs.TRACKING_ENABLED, false)
        .putBoolean(StepTrackerPrefs.USER_PAUSED, true)
        .apply()
      val intent = Intent(context, StepCounterService::class.java).setAction(StepCounterService.ACTION_STOP)
      context.startService(intent)
      true
    }

    Function("getStatus") {
      val context = appContext.reactContext ?: throw IllegalStateException("App context is unavailable.")
      getStatus(context)
    }
  }

  private fun getStatus(context: Context): Map<String, Any> {
    val state = StepTrackerPrefs.state(context)
    val secure = StepTrackerPrefs.secure(context)
    val date = java.time.LocalDate.now().toString()
    val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    val stepSensor = sensorManager.getDefaultSensor(android.hardware.Sensor.TYPE_STEP_COUNTER, true)
      ?: sensorManager.getDefaultSensor(android.hardware.Sensor.TYPE_STEP_COUNTER)
    return mapOf(
      "tracking" to state.getBoolean(StepTrackerPrefs.TRACKING_ENABLED, false),
      "pausedByUser" to state.getBoolean(StepTrackerPrefs.USER_PAUSED, false),
      "configured" to secure.contains(StepTrackerPrefs.UID),
      "date" to date,
      "steps" to state.getInt("steps_$date", 0),
      "sensorAvailable" to (stepSensor != null)
    )
  }
}
