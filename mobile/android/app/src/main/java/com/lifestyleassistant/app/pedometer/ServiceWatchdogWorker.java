package com.lifestyleassistant.app.pedometer;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import java.util.concurrent.TimeUnit;

/**
 * Unique 1-hour WorkManager watchdog ({@code pedometer_service_watchdog}):
 * Strictly gated on explicit enablement ({@code isCountingEnabled()}). Never runs recovery
 * across pauses or disabled states.
 */
public class ServiceWatchdogWorker extends Worker {

    public static final String UNIQUE_WORK_NAME = "pedometer_service_watchdog";

    public ServiceWatchdogWorker(@NonNull Context context, @NonNull WorkerParameters workerParams) {
        super(context, workerParams);
    }

    public static void enqueue(Context context) {
        if (context == null) {
            return;
        }
        PedometerPrefs prefs = PedometerPrefs.getInstance(context);
        if (!prefs.isCountingEnabled()) {
            return;
        }
        PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(
                ServiceWatchdogWorker.class,
                1,
                TimeUnit.HOURS
        ).build();

        WorkManager.getInstance(context.getApplicationContext()).enqueueUniquePeriodicWork(
                UNIQUE_WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                request
        );
    }

    public static void cancel(Context context) {
        if (context == null) {
            return;
        }
        WorkManager.getInstance(context.getApplicationContext()).cancelUniqueWork(UNIQUE_WORK_NAME);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context appCtx = getApplicationContext();
        PedometerPrefs prefs = PedometerPrefs.getInstance(appCtx);

        if (!prefs.isCountingEnabled()) {
            cancel(appCtx);
            PedometerAlarmScheduler.cancelAllAlarms(appCtx);
            return Result.success();
        }

        PedometerAlarmScheduler.scheduleAutoAlarms(appCtx);

        if (!prefs.isTracking()) {
            return Result.success();
        }

        if (!StepTrackingService.isRunning()) {
            String effectiveMode = CapabilityDetector.resolveEffectiveMode(appCtx, prefs);
            if (PedometerPrefs.MODE_HARDWARE.equals(effectiveMode)) {
                HardwareRecoveryHelper.recoverMissedStepsSync(appCtx);
            }
            PedometerAlarmScheduler.startTrackingService(appCtx, StepTrackingService.ACTION_START);
        }

        return Result.success();
    }
}
