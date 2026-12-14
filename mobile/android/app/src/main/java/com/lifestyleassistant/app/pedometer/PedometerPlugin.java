package com.lifestyleassistant.app.pedometer;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.lang.ref.WeakReference;
import java.time.Instant;
import java.util.List;
import java.util.TimeZone;

/**
 * Capacitor native bridge for passive automatic daily step counting ({@code Pedometer}).
 * Phase B3: zero location permissions, zero GPS code, explicit opt-in enablement, and durable
 * cumulative snapshot handoff matching {@code public/js/pedometer-bridge.js}.
 */
@CapacitorPlugin(
        name = "Pedometer",
        permissions = {
                @Permission(
                        alias = "activity",
                        strings = { Manifest.permission.ACTIVITY_RECOGNITION }
                ),
                @Permission(
                        alias = "notifications",
                        strings = { Manifest.permission.POST_NOTIFICATIONS }
                )
        }
)
public class PedometerPlugin extends Plugin {

    private static WeakReference<PedometerPlugin> activeInstance = new WeakReference<>(null);

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
        PedometerAlarmScheduler.ensureNotificationChannel(getContext());

        StepTrackingService.setEventListener(new StepTrackingService.ServiceEventListener() {
            @Override
            public void onStepSnapshot(PedometerDbHelper.HandoffSnapshot snapshot) {
                notifyListeners("stepSnapshot", toSnapshotJson(snapshot));
            }

            @Override
            public void onTrackingStateChanged(boolean isRunning, String mode) {
                notifyListeners("trackingState", buildStatusObject());
            }

            @Override
            public void onSensorHealthWarning(String message) {
                notifyListeners("trackingState", buildStatusObject());
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        PedometerPlugin current = activeInstance.get();
        if (current == this) {
            activeInstance = new WeakReference<>(null);
            StepTrackingService.setEventListener(null);
        }
        super.handleOnDestroy();
    }

    /** Dispatches a notification tap action to the active WebView listener (called by MainActivity). */
    public static void dispatchAction(String action) {
        if (action == null || action.isEmpty()) {
            return;
        }
        PedometerPlugin plugin = activeInstance.get();
        if (plugin == null) {
            return;
        }
        JSObject payload = new JSObject();
        payload.put("action", action);
        plugin.notifyListeners("pedometerAction", payload);
    }

    // -------------------------------------------------------------------------
    // Capabilities, Status & Permissions
    // -------------------------------------------------------------------------

    @PluginMethod
    public void getCapabilities(PluginCall call) {
        Context ctx = getContext();
        JSObject out = new JSObject();
        out.put("hasStepCounter", CapabilityDetector.hasHardwareStepCounter(ctx));
        out.put("hasStepDetector", CapabilityDetector.hasHardwareStepDetector(ctx));
        out.put("hasAccelerometer", CapabilityDetector.hasAccelerometer(ctx));
        out.put("recommendedMode", CapabilityDetector.getRecommendedMode(ctx));
        JSArray modes = new JSArray();
        for (String m : CapabilityDetector.getAvailableModes(ctx)) {
            modes.put(m);
        }
        out.put("supportedModes", modes);
        out.put("suggestStepDetector", CapabilityDetector.shouldSuggestStepDetectorOverride());
        call.resolve(out);
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(buildStatusObject());
    }

    @PluginMethod
    public void getPermissionsStatus(PluginCall call) {
        call.resolve(buildPermissionsObject());
    }

    @PluginMethod
    public void requestActivityPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            JSObject out = new JSObject();
            out.put("granted", true);
            out.put("status", "granted");
            call.resolve(out);
            return;
        }
        if (CapabilityDetector.hasActivityRecognitionPermission(getContext())) {
            JSObject out = new JSObject();
            out.put("granted", true);
            out.put("status", "granted");
            call.resolve(out);
            return;
        }
        requestPermissionForAlias("activity", call, "activityPermissionCallback");
    }

    @PermissionCallback
    private void activityPermissionCallback(PluginCall call) {
        boolean granted = CapabilityDetector.hasActivityRecognitionPermission(getContext());
        JSObject out = new JSObject();
        out.put("granted", granted);
        out.put("status", granted ? "granted" : permissionStateToString(getPermissionState("activity")));
        call.resolve(out);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            JSObject out = new JSObject();
            out.put("granted", true);
            out.put("status", "granted");
            call.resolve(out);
            return;
        }
        if (CapabilityDetector.hasNotificationPermission(getContext())) {
            JSObject out = new JSObject();
            out.put("granted", true);
            out.put("status", "granted");
            call.resolve(out);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        boolean granted = CapabilityDetector.hasNotificationPermission(getContext());
        JSObject out = new JSObject();
        out.put("granted", granted);
        out.put("status", granted ? "granted" : permissionStateToString(getPermissionState("notifications")));
        call.resolve(out);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Context ctx = getContext();
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.fromParts("package", ctx.getPackageName(), null));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            ctx.startActivity(intent);
        } catch (Exception ignored) {
        }
        call.resolve();
    }

    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        Context ctx = getContext();
        Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            ctx.startActivity(intent);
        } catch (Exception ignored) {
            openAppSettings(call);
            return;
        }
        call.resolve();
    }

    // -------------------------------------------------------------------------
    // Counting Lifecycle (Explicit Opt-In, Pause/Resume Hygiene)
    // -------------------------------------------------------------------------

    @PluginMethod
    public void enableCounting(PluginCall call) {
        Context ctx = getContext();
        PedometerPrefs prefs = PedometerPrefs.getInstance(ctx);

        Integer epochArg = call.getInt("countingEpoch");
        if (epochArg != null && epochArg > 0) {
            prefs.setCountingEpoch(epochArg);
        } else if (prefs.getCountingEpoch() <= 0) {
            prefs.setCountingEpoch(1);
        }

        String installArg = call.getString("installationId");
        if (installArg != null && !installArg.trim().isEmpty()) {
            prefs.setInstallationId(installArg.trim());
        }

        String modeArg = call.getString("mode");
        if (modeArg != null && !modeArg.trim().isEmpty()) {
            prefs.setTrackingMode(modeArg.trim());
        } else if (!prefs.hasTrackingMode()) {
            prefs.setTrackingMode(CapabilityDetector.getRecommendedMode(ctx));
        }

        Integer strideArg = call.getInt("strideCm");
        if (strideArg != null && strideArg > 0) {
            prefs.setStrideCm(strideArg);
        }

        String effectiveMode = CapabilityDetector.resolveEffectiveMode(ctx, prefs);
        if (effectiveMode == null || !CapabilityDetector.canStartHealthForegroundService(ctx, effectiveMode)) {
            JSObject err = buildStatusObject();
            err.put("ok", false);
            err.put("reason", CapabilityDetector.hasActivityRecognitionPermission(ctx)
                    ? "sensor_unavailable"
                    : "permission_denied");
            call.resolve(err);
            return;
        }

        // Start from a fresh hardware baseline so pre-enable steps are never counted.
        prefs.resetHardwareBaseline();
        prefs.setCountingEnabled(true);
        prefs.setPaused(false);
        PedometerAlarmScheduler.ensureNotificationChannel(ctx);
        ServiceWatchdogWorker.enqueue(ctx);
        PedometerAlarmScheduler.scheduleAutoAlarms(ctx);

        boolean started = PedometerAlarmScheduler.startTrackingService(ctx, StepTrackingService.ACTION_START);
        if (!started) {
            prefs.setCountingEnabled(false);
            prefs.setPaused(false);
            ServiceWatchdogWorker.cancel(ctx);
            JSObject err = buildStatusObject();
            err.put("ok", false);
            err.put("reason", "service_start_failed");
            call.resolve(err);
            return;
        }

        JSObject out = buildStatusObject();
        out.put("ok", true);
        out.put("running", true);
        call.resolve(out);
    }

    @PluginMethod
    public void pauseCounting(PluginCall call) {
        Context ctx = getContext();
        PedometerPrefs prefs = PedometerPrefs.getInstance(ctx);
        if (!prefs.isCountingEnabled()) {
            JSObject out = buildStatusObject();
            out.put("ok", false);
            out.put("reason", "not_enabled");
            call.resolve(out);
            return;
        }

        prefs.setPaused(true);
        // Reset hardware baseline on pause so resuming never catches up steps walked while paused.
        prefs.resetHardwareBaseline();
        PedometerAlarmScheduler.startTrackingService(ctx, StepTrackingService.ACTION_STOP);

        JSObject out = buildStatusObject();
        out.put("ok", true);
        out.put("running", false);
        out.put("paused", true);
        call.resolve(out);
    }

    @PluginMethod
    public void resumeCounting(PluginCall call) {
        Context ctx = getContext();
        PedometerPrefs prefs = PedometerPrefs.getInstance(ctx);
        if (!prefs.isCountingEnabled()) {
            JSObject out = buildStatusObject();
            out.put("ok", false);
            out.put("reason", "not_enabled");
            call.resolve(out);
            return;
        }

        prefs.resetHardwareBaseline();
        prefs.setPaused(false);
        ServiceWatchdogWorker.enqueue(ctx);
        boolean started = PedometerAlarmScheduler.startTrackingService(ctx, StepTrackingService.ACTION_START);
        if (!started) {
            prefs.setPaused(true);
            JSObject err = buildStatusObject();
            err.put("ok", false);
            err.put("reason", "service_start_failed");
            call.resolve(err);
            return;
        }

        JSObject out = buildStatusObject();
        out.put("ok", true);
        out.put("running", true);
        out.put("paused", false);
        call.resolve(out);
    }

    @PluginMethod
    public void disableCounting(PluginCall call) {
        Context ctx = getContext();
        PedometerPrefs prefs = PedometerPrefs.getInstance(ctx);

        prefs.setCountingEnabled(false);
        prefs.setPaused(false);
        prefs.resetHardwareBaseline();
        PedometerAlarmScheduler.startTrackingService(ctx, StepTrackingService.ACTION_STOP);
        ServiceWatchdogWorker.cancel(ctx);
        PedometerAlarmScheduler.cancelAllAlarms(ctx);

        JSObject out = buildStatusObject();
        out.put("ok", true);
        out.put("enabled", false);
        out.put("running", false);
        out.put("paused", false);
        call.resolve(out);
    }

    // -------------------------------------------------------------------------
    // Durable Snapshot Handoff, Day Clear & Epoch Transfer Mirroring
    // -------------------------------------------------------------------------

    @PluginMethod
    public void drainPendingSnapshots(PluginCall call) {
        Context ctx = getContext();
        long afterSeq = 0L;
        Long arg = call.getLong("afterSeq");
        if (arg != null && arg > 0L) {
            afterSeq = arg;
        }

        PedometerDbHelper db = PedometerDbHelper.getInstance(ctx);
        List<PedometerDbHelper.HandoffSnapshot> list = db.drainPendingSnapshots(afterSeq);
        JSArray arr = new JSArray();
        long latestSeq = afterSeq;
        for (PedometerDbHelper.HandoffSnapshot snap : list) {
            arr.put(toSnapshotJson(snap));
            if (snap.seq > latestSeq) {
                latestSeq = snap.seq;
            }
        }
        JSObject out = new JSObject();
        out.put("snapshots", arr);
        out.put("latestSeq", latestSeq);
        call.resolve(out);
    }

    @PluginMethod
    public void acknowledgeSnapshots(PluginCall call) {
        Long upToSeq = call.getLong("upToSeq");
        long seq = upToSeq != null ? upToSeq : 0L;
        int count = PedometerDbHelper.getInstance(getContext()).acknowledgeSnapshots(seq);
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("acknowledged", count);
        call.resolve(out);
    }

    @PluginMethod
    public void mirrorDayClear(PluginCall call) {
        String dateKey = call.getString("dateKey");
        int dateInt = PedometerDbHelper.dateKeyToInt(dateKey);
        if (dateInt < 0) {
            JSObject err = new JSObject();
            err.put("ok", false);
            err.put("reason", "invalid_date");
            call.resolve(err);
            return;
        }
        int generation = call.getInt("generation", 1);
        Context ctx = getContext();
        PedometerDbHelper db = PedometerDbHelper.getInstance(ctx);
        int nextGen = db.mirrorDayClear(dateInt, generation, Instant.now().toString());

        PedometerPrefs prefs = PedometerPrefs.getInstance(ctx);
        int todayInt = StepAccumulator.wallMsToDateAndHour(System.currentTimeMillis(), TimeZone.getDefault())[0];
        if (dateInt == todayInt && prefs.isCountingEnabled()) {
            // Clearing today pauses counting for today until explicit Resume from now (or midnight).
            prefs.setPaused(true);
            prefs.resetHardwareBaseline();
            PedometerAlarmScheduler.startTrackingService(ctx, StepTrackingService.ACTION_STOP);
        } else if (StepTrackingService.isRunning()) {
            PedometerAlarmScheduler.startTrackingService(ctx, StepTrackingService.ACTION_RELOAD_DAY);
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("generation", nextGen);
        call.resolve(out);
    }

    @PluginMethod
    public void mirrorEpochTransfer(PluginCall call) {
        Context ctx = getContext();
        PedometerPrefs prefs = PedometerPrefs.getInstance(ctx);

        Integer nextEpoch = call.getInt("countingEpoch");
        if (nextEpoch != null && nextEpoch >= 0) {
            prefs.setCountingEpoch(nextEpoch);
        }
        boolean isActivePhone = Boolean.TRUE.equals(call.getBoolean("isActivePhone", false));
        if (!isActivePhone) {
            prefs.setCountingEnabled(false);
            prefs.setPaused(false);
            prefs.resetHardwareBaseline();
            PedometerAlarmScheduler.startTrackingService(ctx, StepTrackingService.ACTION_STOP);
            ServiceWatchdogWorker.cancel(ctx);
            PedometerAlarmScheduler.cancelAllAlarms(ctx);
        }

        JSObject out = buildStatusObject();
        out.put("ok", true);
        call.resolve(out);
    }

    @PluginMethod
    public void setStepLengthCm(PluginCall call) {
        Integer strideCm = call.getInt("strideCm");
        PedometerPrefs prefs = PedometerPrefs.getInstance(getContext());
        if (strideCm != null && strideCm > 0) {
            prefs.setStrideCm(strideCm);
        }
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("strideCm", prefs.getStrideCm());
        call.resolve(out);
    }

    @PluginMethod
    public void setTrackingPreferences(PluginCall call) {
        Context ctx = getContext();
        PedometerPrefs prefs = PedometerPrefs.getInstance(ctx);

        String mode = call.getString("mode");
        if (mode != null && !mode.trim().isEmpty()) {
            prefs.setTrackingMode(mode.trim());
        }
        Integer sensNormal = call.getInt("sensitivityNormal");
        if (sensNormal != null) {
            prefs.setSensitivityNormal(sensNormal);
        }
        Integer sensSaving = call.getInt("sensitivitySaving");
        if (sensSaving != null) {
            prefs.setSensitivitySaving(sensSaving);
        }
        Boolean sleepEnabled = call.getBoolean("sleepEnabled");
        if (sleepEnabled != null) {
            prefs.setSleepEnabled(sleepEnabled);
        }
        Integer sleepMax = call.getInt("sleepMaxIntervalSec");
        if (sleepMax != null) {
            prefs.setSleepMaxIntervalSec(sleepMax);
        }
        Boolean sleepCorr = call.getBoolean("sleepCorrectionEnabled");
        if (sleepCorr != null) {
            prefs.setSleepCorrectionEnabled(sleepCorr);
        }
        Boolean preferDetector = call.getBoolean("preferStepDetector");
        if (preferDetector != null) {
            prefs.setPreferStepDetector(preferDetector);
        }

        if (StepTrackingService.isRunning() && prefs.isTracking()) {
            PedometerAlarmScheduler.startTrackingService(ctx, StepTrackingService.ACTION_RELOAD_CONFIG);
        }

        JSObject out = buildStatusObject();
        out.put("ok", true);
        call.resolve(out);
    }

    @PluginMethod
    public void consumePendingAction(PluginCall call) {
        String action = PedometerPrefs.getInstance(getContext()).consumePendingAction();
        JSObject out = new JSObject();
        out.put("action", action);
        call.resolve(out);
    }

    // -------------------------------------------------------------------------
    // Per-Day Precision Export (Phase C)
    // -------------------------------------------------------------------------

    @PluginMethod
    public void getDayPrecision(PluginCall call) {
        String dateKey = call.getString("dateKey");
        int dateInt = PedometerDbHelper.dateKeyToInt(dateKey);
        if (dateInt < 0) {
            JSObject err = new JSObject();
            err.put("ok", false);
            err.put("reason", "invalid_date");
            call.resolve(err);
            return;
        }

        PedometerDbHelper.DayPrecision precision =
                PedometerDbHelper.getInstance(getContext()).getDayPrecision(dateInt);

        JSArray bucketsArr = new JSArray();
        for (PedometerDbHelper.MinuteBucket b : precision.buckets) {
            JSArray tuple = new JSArray();
            tuple.put(b.minute);
            tuple.put(b.steps);
            tuple.put(b.activeDurationMs);
            bucketsArr.put(tuple);
        }

        JSArray hourlyStepsArr = new JSArray();
        JSArray hourlyDurArr = new JSArray();
        for (int h = 0; h < 24; h++) {
            hourlyStepsArr.put(precision.hourlySteps[h]);
            hourlyDurArr.put(precision.hourlyDurationMs[h]);
        }
        JSObject hourlyObj = new JSObject();
        hourlyObj.put("steps", hourlyStepsArr);
        hourlyObj.put("activeDurationMs", hourlyDurArr);

        JSObject covObj = new JSObject();
        covObj.put("kind", precision.coverageKind);
        covObj.put("tz", precision.tz);
        if (!precision.updatedAtIso.isEmpty()) {
            covObj.put("lastCapturedAt", precision.updatedAtIso);
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("dateKey", precision.dateKey);
        out.put("generation", precision.generation);
        out.put("sourceEpoch", precision.sourceEpoch);
        out.put("buckets", bucketsArr);
        out.put("hourly", hourlyObj);
        out.put("coverage", covObj);
        if (!precision.updatedAtIso.isEmpty()) {
            out.put("clientUpdatedAt", precision.updatedAtIso);
        }
        call.resolve(out);
    }

    @PluginMethod
    public void listPrecisionDates(PluginCall call) {
        int limit = call.getInt("limit", 30);
        List<String> dates = PedometerDbHelper.getInstance(getContext()).listPrecisionDates(limit);
        JSArray arr = new JSArray();
        for (String d : dates) {
            arr.put(d);
        }
        JSObject out = new JSObject();
        out.put("dates", arr);
        call.resolve(out);
    }

    // -------------------------------------------------------------------------
    // Serialization Helpers
    // -------------------------------------------------------------------------

    private JSObject buildStatusObject() {
        Context ctx = getContext();
        PedometerPrefs prefs = PedometerPrefs.getInstance(ctx);
        int todayInt = StepAccumulator.wallMsToDateAndHour(System.currentTimeMillis(), TimeZone.getDefault())[0];
        String todayKey = PedometerDbHelper.dateIntToKey(todayInt);

        int todaySteps = 0;
        StepAccumulator.Snapshot live = StepTrackingService.getLatestSnapshot();
        if (StepTrackingService.isRunning() && live != null && live.todayDateInt == todayInt) {
            todaySteps = live.todaySteps;
        } else {
            todaySteps = PedometerDbHelper.getInstance(ctx).getDayHourly(todayInt).getTotalSteps();
        }

        String effectiveMode = CapabilityDetector.resolveEffectiveMode(ctx, prefs);
        JSObject out = new JSObject();
        out.put("enabled", prefs.isCountingEnabled());
        out.put("running", StepTrackingService.isRunning());
        out.put("paused", prefs.isPaused());
        out.put("mode", effectiveMode != null ? effectiveMode : "none");
        out.put("countingEpoch", prefs.getCountingEpoch());
        out.put("installationId", prefs.getInstallationId());
        out.put("todayDateKey", todayKey);
        out.put("todayMeasuredSteps", todaySteps);
        out.put("lastSnapshotAt", prefs.getLastSnapshotAt());
        out.put("strideCm", prefs.getStrideCm());
        out.put("sensitivityNormal", prefs.getSensitivityNormal());
        out.put("sensitivitySaving", prefs.getSensitivitySaving());
        out.put("sleepEnabled", prefs.isSleepEnabled());
        out.put("preferStepDetector", prefs.isPreferStepDetector());
        out.put("sensorWarning", prefs.getSensorWarning());
        return out;
    }

    private JSObject buildPermissionsObject() {
        Context ctx = getContext();
        JSObject out = new JSObject();

        String arStatus;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            arStatus = "granted";
        } else if (CapabilityDetector.hasActivityRecognitionPermission(ctx)) {
            arStatus = "granted";
        } else {
            arStatus = permissionStateToString(getPermissionState("activity"));
        }

        String notifStatus;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            notifStatus = "granted";
        } else if (CapabilityDetector.hasNotificationPermission(ctx)) {
            notifStatus = "granted";
        } else {
            notifStatus = permissionStateToString(getPermissionState("notifications"));
        }

        out.put("activityRecognition", arStatus);
        out.put("notifications", notifStatus);
        out.put("batteryOptimizationIgnored", PedometerAlarmScheduler.isBatteryOptimizationIgnored(ctx));
        return out;
    }

    private static String permissionStateToString(PermissionState state) {
        if (state == PermissionState.GRANTED) {
            return "granted";
        }
        if (state == PermissionState.DENIED) {
            return "denied";
        }
        return "prompt";
    }

    private static JSObject toSnapshotJson(PedometerDbHelper.HandoffSnapshot snap) {
        JSObject cov = new JSObject();
        cov.put("kind", snap.coverageKind);
        cov.put("tz", snap.tz);
        if (!snap.updatedAtIso.isEmpty()) {
            cov.put("lastCapturedAt", snap.updatedAtIso);
        }

        JSObject out = new JSObject();
        out.put("dateKey", snap.dateKey);
        out.put("generation", snap.generation);
        out.put("sourceEpoch", snap.sourceEpoch);
        out.put("seq", snap.seq);
        out.put("measuredSteps", snap.measuredSteps);
        out.put("activeDurationMs", snap.activeDurationMs);
        out.put("coverage", cov);
        out.put("clientUpdatedAt", snap.updatedAtIso);
        return out;
    }
}
