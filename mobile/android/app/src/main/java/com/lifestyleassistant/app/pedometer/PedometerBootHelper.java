package com.lifestyleassistant.app.pedometer;

import android.content.Context;
import android.content.Intent;
import android.os.PowerManager;

/**
 * Boot, package-replace, clock, and timezone restoration hook invoked from {@code SleepReminderBootReceiver}.
 *
 * Strictly gated on {@link PedometerPrefs#isCountingEnabled()}: does NOTHING (zero wake locks,
 * zero alarms, zero WorkManager jobs, zero service starts) unless the user explicitly opted into
 * automatic step counting on this device.
 */
public final class PedometerBootHelper {

    private static final long BRIEF_WAKELOCK_MS = 3_000L;

    private PedometerBootHelper() {
    }

    public static void onSystemBroadcast(Context context, String action) {
        if (context == null || action == null) {
            return;
        }
        Context appCtx = context.getApplicationContext();
        PedometerPrefs prefs = PedometerPrefs.getInstance(appCtx);

        if (Intent.ACTION_BOOT_COMPLETED.equals(action)) {
            // Hardware TYPE_STEP_COUNTER always resets to 0 on reboot; clear persisted baseline immediately.
            prefs.resetHardwareBaseline();
        }

        if (!prefs.isCountingEnabled()) {
            return;
        }

        PowerManager.WakeLock wakeLock = null;
        if (Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            PowerManager pm = (PowerManager) appCtx.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                try {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Pedometer:BootRestoreLock");
                    wakeLock.setReferenceCounted(false);
                    wakeLock.acquire(BRIEF_WAKELOCK_MS);
                } catch (Exception ignored) {
                    wakeLock = null;
                }
            }
        }

        try {
            PedometerAlarmScheduler.ensureNotificationChannel(appCtx);
            PedometerAlarmScheduler.scheduleAutoAlarms(appCtx);
            ServiceWatchdogWorker.enqueue(appCtx);

            if (prefs.isTracking()) {
                PedometerAlarmScheduler.startTrackingService(appCtx, StepTrackingService.ACTION_START);
            }
        } finally {
            if (wakeLock != null) {
                try {
                    if (wakeLock.isHeld()) {
                        wakeLock.release();
                    }
                } catch (Exception ignored) {
                }
            }
        }
    }
}
