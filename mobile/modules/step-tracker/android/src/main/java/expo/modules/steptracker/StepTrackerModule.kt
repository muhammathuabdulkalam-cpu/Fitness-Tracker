package expo.modules.steptracker

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.SensorManager
import android.os.Build
import android.util.Log
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.records.RecordType
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.request.TimeRangeFilter
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.Promise
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.util.concurrent.Executors

class StepTrackerModule : Module() {
  private val TAG = "StepTrackerModule"
  private val healthConnectExecutor = Executors.newSingleThreadExecutor()
  private var healthConnectAvailable = false

  override fun definition() = ModuleDefinition {
    Name("StepTracker")

    OnCreate {
      val context = appContext.reactContext ?: throw IllegalStateException("App context is unavailable.")
      checkHealthConnectAvailability(context)
    }

    AsyncFunction("startTracking") {
        uid: String,
        refreshToken: String,
        apiKey: String,
        syncUrl: String,
        date: String,
        initialSteps: Int,
        promise: Promise ->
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

      // If Health Connect is available, query it for today's steps first
      if (healthConnectAvailable) {
        healthConnectExecutor.execute {
          val hcSteps = queryHealthConnectSteps(context, date)
          val mergedSteps = maxOf(state.getInt("steps_$date", 0), initialSteps.coerceIn(0, 300000), hcSteps)
          edit.putInt("steps_$date", mergedSteps)
            .putBoolean(StepTrackerPrefs.TRACKING_ENABLED, true)
            .putBoolean(StepTrackerPrefs.USER_PAUSED, false)
            .putBoolean(StepTrackerPrefs.USE_HEALTH_CONNECT, true)
            .apply()
          
          val intent = Intent(context, StepCounterService::class.java).setAction(StepCounterService.ACTION_START)
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
          getStatus(context, promise)
        }
      } else {
        edit.putInt("steps_$date", maxOf(state.getInt("steps_$date", 0), initialSteps.coerceIn(0, 300000)))
          .putBoolean(StepTrackerPrefs.TRACKING_ENABLED, true)
          .putBoolean(StepTrackerPrefs.USER_PAUSED, false)
          .putBoolean(StepTrackerPrefs.USE_HEALTH_CONNECT, false)
          .apply()
        val intent = Intent(context, StepCounterService::class.java).setAction(StepCounterService.ACTION_START)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
        getStatus(context, promise)
      }
    }

    AsyncFunction("stopTracking") { promise: Promise ->
      val context = appContext.reactContext ?: throw IllegalStateException("App context is unavailable.")
      StepTrackerPrefs.state(context).edit()
        .putBoolean(StepTrackerPrefs.TRACKING_ENABLED, false)
        .putBoolean(StepTrackerPrefs.USER_PAUSED, true)
        .apply()
      val intent = Intent(context, StepCounterService::class.java).setAction(StepCounterService.ACTION_STOP)
      context.startService(intent)
      promise.resolve(true)
    }

    Function("getStatus") { promise: Promise ->
      val context = appContext.reactContext ?: throw IllegalStateException("App context is unavailable.")
      getStatus(context, promise)
    }
  }

  private fun checkHealthConnectAvailability(context: Context) {
    healthConnectExecutor.execute {
      try {
        // HealthConnectClient.getOrCreate throws if not installed/supported
        HealthConnectClient.getOrCreate(context)
        healthConnectAvailable = true
        Log.i(TAG, "Health Connect is available - will use as primary step source (like Google Fit)")
      } catch (e: Exception) {
        healthConnectAvailable = false
        Log.w(TAG, "Health Connect not available, falling back to hardware sensor: ${e.message}")
      }
    }
  }

  private fun queryHealthConnectSteps(context: Context, date: String): Int {
    return try {
      val client = HealthConnectClient.getOrCreate(context)
      val startOfDay = LocalDate.parse(date).atStartOfDay(ZoneId.systemDefault()).toInstant()
      val endOfDay = startOfDay.plusDays(1).minusMillis(1)
      
      val request = ReadRecordsRequest(
        RecordType.STEPS,
        TimeRangeFilter.between(startOfDay, endOfDay)
      )
      val response = client.readRecords(request)
      var totalSteps = 0
      for (record in response.records) {
        totalSteps += record.totalStepsCount
      }
      totalSteps.coerceIn(0, 300000)
    } catch (e: Exception) {
      Log.w(TAG, "Health Connect query failed: ${e.message}")
      0
    }
  }

  private fun getStatus(context: Context, promise: Promise) {
    healthConnectExecutor.execute {
      var todaySteps = 0
      val date = LocalDate.now().toString()
      val state = StepTrackerPrefs.state(context)
      
      if (healthConnectAvailable) {
        todaySteps = queryHealthConnectSteps(context, date)
        // Update local storage with Health Connect value if higher
        val storedSteps = state.getInt("steps_$date", 0)
        if (todaySteps > storedSteps) {
          state.edit().putInt("steps_$date", todaySteps).apply()
        }
      } else {
        todaySteps = state.getInt("steps_$date", 0)
      }

      val secure = StepTrackerPrefs.secure(context)
      val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
      val stepSensor = sensorManager.getDefaultSensor(android.hardware.Sensor.TYPE_STEP_COUNTER, true)
        ?: sensorManager.getDefaultSensor(android.hardware.Sensor.TYPE_STEP_COUNTER)

      promise.resolve(mapOf(
        "tracking" to state.getBoolean(StepTrackerPrefs.TRACKING_ENABLED, false),
        "pausedByUser" to state.getBoolean(StepTrackerPrefs.USER_PAUSED, false),
        "configured" to secure.contains(StepTrackerPrefs.UID),
        "date" to date,
        "steps" to todaySteps,
        "sensorAvailable" to (stepSensor != null || healthConnectAvailable),
        "usingHealthConnect" to healthConnectAvailable
      ))
    }
  }
}