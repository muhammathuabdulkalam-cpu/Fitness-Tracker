package expo.modules.steptracker

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

internal object StepTrackerPrefs {
  private const val SECURE_PREFS = "afzyfit_step_tracker_secure"
  const val STATE_PREFS = "afzyfit_step_tracker_state"
  const val TRACKING_ENABLED = "tracking_enabled"
  const val LAST_SENSOR_COUNTER = "last_sensor_counter"
  const val USER_PAUSED = "user_paused"
  const val USE_HEALTH_CONNECT = "use_health_connect"
  const val UID = "uid"
  const val REFRESH_TOKEN = "refresh_token"
  const val API_KEY = "api_key"
  const val SYNC_URL = "sync_url"

  fun secure(context: Context): SharedPreferences {
    val masterKey = MasterKey.Builder(context)
      .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
      .build()
    return EncryptedSharedPreferences.create(
      context,
      SECURE_PREFS,
      masterKey,
      EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
      EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )
  }

  fun state(context: Context): SharedPreferences =
    context.getSharedPreferences(STATE_PREFS, Context.MODE_PRIVATE)
}
