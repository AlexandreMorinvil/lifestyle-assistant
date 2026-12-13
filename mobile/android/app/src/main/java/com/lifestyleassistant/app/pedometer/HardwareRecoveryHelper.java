package com.lifestyleassistant.app.pedometer;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Handler;
import android.os.HandlerThread;

import java.time.Instant;
import java.util.TimeZone;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Force-stop / process-kill missed-step recovery helper for Hardware mode.
 *
 * Strictly gated on explicit user enablement ({@code isCountingEnabled() && !isPaused()}):
 * never recovers across pauses, clears, or disabled states. When recovery credits steps, it also
 * writes a durable {@code day_handoff} snapshot so the WebView sync store receives the updated total.
 */
public final class HardwareRecoveryHelper {

    public static final long RECOVERY_TIMEOUT_MS = 2_500L;
    public static final long MAX_RECOVERED_STEPS = 20_000L;
    public static final long DEFAULT_MS_PER_STEP = 600L;
    public static final long MAX_MS_PER_STEP = 1_500L;

    private static final ExecutorService RECOVERY_EXECUTOR = Executors.newSingleThreadExecutor();

    public interface RecoveryCallback {
        void onComplete(long recoveredSteps);
    }

    private HardwareRecoveryHelper() {
    }

    public static void recoverMissedStepsAsync(Context context, RecoveryCallback callback) {
        if (context == null) {
            if (callback != null) {
                callback.onComplete(0L);
            }
            return;
        }
        Context appCtx = context.getApplicationContext();
        RECOVERY_EXECUTOR.execute(() -> {
            long recovered = recoverMissedStepsSync(appCtx);
            if (callback != null) {
                callback.onComplete(recovered);
            }
        });
    }

    public static long recoverMissedStepsSync(Context context) {
        if (context == null) {
            return 0L;
        }
        Context appCtx = context.getApplicationContext();
        PedometerPrefs prefs = PedometerPrefs.getInstance(appCtx);

        if (!prefs.isCountingEnabled() || prefs.isPaused() || StepTrackingService.isRunning()) {
            return 0L;
        }
        if (!PedometerPrefs.MODE_HARDWARE.equals(CapabilityDetector.resolveEffectiveMode(appCtx, prefs))) {
            return 0L;
        }
        if (!prefs.isHardwareInitialized() || prefs.getHardwareCount() < 0L) {
            return 0L;
        }
        if (!CapabilityDetector.hasActivityRecognitionPermission(appCtx)
                || !CapabilityDetector.hasHardwareStepCounter(appCtx)) {
            return 0L;
        }

        SensorManager sm = CapabilityDetector.getAttributedSensorManager(appCtx);
        if (sm == null) {
            return 0L;
        }
        Sensor stepCounter = sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
        if (stepCounter == null) {
            return 0L;
        }

        HandlerThread thread = new HandlerThread("PedometerHwRecovery");
        thread.start();
        Handler handler = new Handler(thread.getLooper());

        CountDownLatch latch = new CountDownLatch(1);
        AtomicLong observedCount = new AtomicLong(-1L);

        SensorEventListener listener = new SensorEventListener() {
            @Override
            public void onSensorChanged(SensorEvent event) {
                if (event != null && event.values != null && event.values.length > 0) {
                    long raw = (long) event.values[0];
                    if (observedCount.compareAndSet(-1L, raw)) {
                        sm.unregisterListener(this);
                        latch.countDown();
                    }
                }
            }

            @Override
            public void onAccuracyChanged(Sensor sensor, int accuracy) {
            }
        };

        try {
            boolean registered = sm.registerListener(listener, stepCounter, SensorManager.SENSOR_DELAY_NORMAL, handler);
            if (!registered) {
                return 0L;
            }
            latch.await(RECOVERY_TIMEOUT_MS, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (SecurityException ignored) {
            return 0L;
        } finally {
            try {
                sm.unregisterListener(listener);
            } catch (Exception ignored) {
            }
            thread.quitSafely();
        }

        long currentCount = observedCount.get();
        if (currentCount < 0L) {
            return 0L;
        }

        return applyRecoveryReading(appCtx, prefs, currentCount, System.currentTimeMillis());
    }

    static long applyRecoveryReading(Context appCtx, PedometerPrefs prefs, long currentCount, long nowWallMs) {
        if (!prefs.isCountingEnabled() || prefs.isPaused()) {
            return 0L;
        }
        long savedCount = prefs.getHardwareCount();
        boolean initialized = prefs.isHardwareInitialized();
        if (!initialized || savedCount < 0L) {
            return 0L;
        }

        if (currentCount > savedCount) {
            long missed = Math.min(currentCount - savedCount, MAX_RECOVERED_STEPS);
            TimeZone tz = TimeZone.getDefault();
            int[] dhm = StepAccumulator.wallMsToDateHourMinute(nowWallMs, tz);
            int dateInt = dhm[0];
            int hour = dhm[1];
            int minuteOfDay = dhm[2];

            PedometerDbHelper db = PedometerDbHelper.getInstance(appCtx);
            long avgMsPerStep = db.getMonthlyAverageMsPerStep(dateInt);
            if (avgMsPerStep <= 0L) {
                avgMsPerStep = DEFAULT_MS_PER_STEP;
            }
            avgMsPerStep = Math.min(avgMsPerStep, MAX_MS_PER_STEP);

            long creditedDurationMs = missed * avgMsPerStep;
            db.ensureDayRows(dateInt);
            db.addHourlyAndMinuteDelta(
                    dateInt,
                    hour,
                    missed,
                    creditedDurationMs,
                    minuteOfDay,
                    Math.min(missed, PedometerDbHelper.MAX_MINUTE_STEPS),
                    Math.min(creditedDurationMs, PedometerDbHelper.MAX_MINUTE_DURATION_MS)
            );
            PedometerDbHelper.DayData dayData = db.getDayHourly(dateInt);
            String nowIso = Instant.ofEpochMilli(nowWallMs).toString();
            int epoch = Math.max(1, prefs.getCountingEpoch());
            db.recordDaySnapshot(
                    dateInt,
                    epoch,
                    prefs.nextHandoffSeq(),
                    dayData.getTotalSteps(),
                    dayData.getTotalDurationMs(),
                    "partial",
                    tz.getID(),
                    nowIso
            );
            prefs.setLastSnapshotAt(nowIso);
            prefs.saveHardwareStateSync(currentCount, nowWallMs, true);
            return missed;
        }

        if (currentCount < savedCount) {
            // Sensor hub counter reset (e.g. missed reboot broadcast); re-baseline cleanly
            prefs.saveHardwareStateSync(currentCount, nowWallMs, true);
        }
        return 0L;
    }
}
