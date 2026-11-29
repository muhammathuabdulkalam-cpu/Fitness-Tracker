package expo.modules.steptracker

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

class StepTrackerBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    if (intent?.action != Intent.ACTION_BOOT_COMPLETED) return
    if (!StepTrackerPrefs.state(context).getBoolean(StepTrackerPrefs.TRACKING_ENABLED, false)) return
    val serviceIntent = Intent(context, StepCounterService::class.java).setAction(StepCounterService.ACTION_START)
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(serviceIntent) else context.startService(serviceIntent)
    } catch (_: Exception) {
      // The user can reopen the app and resume tracking if the OS delays boot-time startup.
    }
  }
}
