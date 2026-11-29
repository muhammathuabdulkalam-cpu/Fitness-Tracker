package expo.modules.steptracker

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.LocalDate
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class StepCounterService : Service(), SensorEventListener {
  companion object {
    const val ACTION_START = "expo.modules.steptracker.START"
    const val ACTION_STOP = "expo.modules.steptracker.STOP"
    private const val CHANNEL_ID = "afzyfit_step_tracking"
    private const val NOTIFICATION_ID = 7612
    private const val SYNC_INTERVAL_MS = 15 * 60 * 1000L
  }

  private val mainHandler = Handler(Looper.getMainLooper())
  private val network = Executors.newSingleThreadExecutor()
  private val syncing = AtomicBoolean(false)
  private var sensorManager: SensorManager? = null
  private var registered = false
  private var lastNotificationSteps = -1
  private var lastNotificationAt = 0L

  private val syncLoop = object : Runnable {
    override fun run() {
      syncSteps(trackerActive = true)
      mainHandler.postDelayed(this, SYNC_INTERVAL_MS)
    }
  }

  override fun onCreate() {
    super.onCreate()
    createNotificationChannel()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      StepTrackerPrefs.state(this).edit()
        .putBoolean(StepTrackerPrefs.TRACKING_ENABLED, false)
        .putBoolean(StepTrackerPrefs.USER_PAUSED, true)
        .apply()
      mainHandler.removeCallbacks(syncLoop)
      unregisterSensor()
      syncSteps(trackerActive = false)
      removeForegroundNotification()
      stopSelf(startId)
      return START_NOT_STICKY
    }

    StepTrackerPrefs.state(this).edit().putBoolean(StepTrackerPrefs.TRACKING_ENABLED, true).apply()
    startTrackingNotification()
    registerSensor()
    if (!registered) return START_NOT_STICKY
    mainHandler.removeCallbacks(syncLoop)
    mainHandler.post(syncLoop)
    return START_STICKY
  }

  private fun registerSensor() {
    if (registered) return
    sensorManager = getSystemService(Context.SENSOR_SERVICE) as SensorManager
    val stepSensor = sensorManager?.getDefaultSensor(Sensor.TYPE_STEP_COUNTER, true)
      ?: sensorManager?.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)
    if (stepSensor == null) {
      StepTrackerPrefs.state(this).edit().putBoolean(StepTrackerPrefs.TRACKING_ENABLED, false).apply()
      updateNotification("This phone does not provide a step sensor")
      mainHandler.removeCallbacks(syncLoop)
      syncSteps(trackerActive = false)
      removeForegroundNotification()
      stopSelf()
      return
    }

    // Let the low-power hardware counter batch updates while the phone sleeps.
    registered = sensorManager?.registerListener(
      this,
      stepSensor,
      SensorManager.SENSOR_DELAY_NORMAL,
      60 * 1_000_000,
      mainHandler
    ) == true
    if (!registered) {
      StepTrackerPrefs.state(this).edit().putBoolean(StepTrackerPrefs.TRACKING_ENABLED, false).apply()
      updateNotification("Step sensor could not start")
      mainHandler.removeCallbacks(syncLoop)
      syncSteps(trackerActive = false)
      removeForegroundNotification()
      stopSelf()
    }
  }

  private fun unregisterSensor() {
    if (registered) sensorManager?.unregisterListener(this)
    registered = false
  }

  override fun onSensorChanged(event: SensorEvent) {
    if (event.sensor.type != Sensor.TYPE_STEP_COUNTER || event.values.isEmpty()) return
    val rawCounter = event.values[0].toLong()
    val state = StepTrackerPrefs.state(this)
    val date = LocalDate.now().toString()
    val stepKey = "steps_$date"
    val previousCounter = state.getLong("last_sensor_counter", -1L)
    val previousDate = state.getString("last_sensor_date", date)
    val previousSteps = state.getInt(stepKey, 0)
    val nextSteps = when {
      previousCounter < 0 || rawCounter < previousCounter -> previousSteps
      previousDate != date -> (previousSteps + (rawCounter - previousCounter).toInt()).coerceAtMost(300000)
      else -> (previousSteps + (rawCounter - previousCounter).toInt()).coerceAtMost(300000)
    }
    state.edit()
      .putLong("last_sensor_counter", rawCounter)
      .putString("last_sensor_date", date)
      .putInt(stepKey, nextSteps)
      .apply()

    val now = System.currentTimeMillis()
    if (nextSteps != lastNotificationSteps && (nextSteps - lastNotificationSteps >= 25 || now - lastNotificationAt >= 30_000)) {
      updateNotification("$nextSteps steps today")
      lastNotificationSteps = nextSteps
      lastNotificationAt = now
    }
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

  private fun startTrackingNotification() {
    val notification = buildNotification("AfzyFit is counting your steps")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  private fun removeForegroundNotification() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } else {
      @Suppress("DEPRECATION")
      stopForeground(true)
    }
  }

  private fun updateNotification(message: String) {
    val manager = getSystemService(NotificationManager::class.java)
    manager.notify(NOTIFICATION_ID, buildNotification(message))
  }

  private fun buildNotification(message: String): Notification {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
    val pendingIntent = launchIntent?.let {
      PendingIntent.getActivity(this, 1, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_menu_mylocation)
      .setContentTitle("AfzyFit Step Tracker")
      .setContentText(message)
      .setContentIntent(pendingIntent)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .build()
  }

  private fun createNotificationChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val channel = NotificationChannel(CHANNEL_ID, "Step tracking", NotificationManager.IMPORTANCE_LOW).apply {
      description = "Shows when AfzyFit is counting steps in the background"
      setShowBadge(false)
    }
    getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
  }

  private fun syncSteps(trackerActive: Boolean) {
    if (!syncing.compareAndSet(false, true)) return
    network.execute {
      try {
        val secure = StepTrackerPrefs.secure(this)
        val refreshToken = secure.getString(StepTrackerPrefs.REFRESH_TOKEN, null) ?: return@execute
        val apiKey = secure.getString(StepTrackerPrefs.API_KEY, null) ?: return@execute
        val syncUrl = secure.getString(StepTrackerPrefs.SYNC_URL, null) ?: return@execute
        val date = LocalDate.now().toString()
        val steps = StepTrackerPrefs.state(this).getInt("steps_$date", 0)
        val idToken = refreshIdToken(apiKey, refreshToken)
        val payload = JSONObject().put("data", JSONObject()
          .put("date", date)
          .put("steps", steps)
          .put("trackerActive", trackerActive))
        postJson(syncUrl, payload.toString(), idToken)
      } catch (_: Exception) {
        // Keep counting offline. The next periodic attempt sends the latest total.
      } finally {
        syncing.set(false)
      }
    }
  }

  private fun refreshIdToken(apiKey: String, refreshToken: String): String {
    val body = "grant_type=refresh_token&refresh_token=${URLEncoder.encode(refreshToken, "UTF-8")}"
    val connection = URL("https://securetoken.googleapis.com/v1/token?key=$apiKey").openConnection() as HttpURLConnection
    connection.requestMethod = "POST"
    connection.connectTimeout = 15_000
    connection.readTimeout = 15_000
    connection.doOutput = true
    connection.setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
    connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
    val response = readResponse(connection)
    connection.disconnect()
    val data = JSONObject(response)
    val rotatedRefreshToken = data.optString("refresh_token")
    if (rotatedRefreshToken.isNotEmpty()) {
      StepTrackerPrefs.secure(this).edit().putString(StepTrackerPrefs.REFRESH_TOKEN, rotatedRefreshToken).apply()
    }
    return data.getString("id_token")
  }

  private fun postJson(url: String, body: String, idToken: String) {
    val connection = URL(url).openConnection() as HttpURLConnection
    connection.requestMethod = "POST"
    connection.connectTimeout = 15_000
    connection.readTimeout = 15_000
    connection.doOutput = true
    connection.setRequestProperty("Content-Type", "application/json")
    connection.setRequestProperty("Authorization", "Bearer $idToken")
    connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
    readResponse(connection)
    connection.disconnect()
  }

  private fun readResponse(connection: HttpURLConnection): String {
    val status = connection.responseCode
    val stream = if (status in 200..299) connection.inputStream else connection.errorStream
    val text = stream?.use { input -> BufferedReader(InputStreamReader(input)).readText() } ?: ""
    if (status !in 200..299) throw IllegalStateException("Step sync failed ($status): $text")
    return text
  }

  override fun onDestroy() {
    mainHandler.removeCallbacks(syncLoop)
    unregisterSensor()
    network.shutdown()
    if (!StepTrackerPrefs.state(this).getBoolean(StepTrackerPrefs.TRACKING_ENABLED, false)) {
      getSystemService(NotificationManager::class.java).cancel(NOTIFICATION_ID)
    }
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null
}
