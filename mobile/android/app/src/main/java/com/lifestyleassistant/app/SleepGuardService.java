package com.lifestyleassistant.app;

import android.app.KeyguardManager;
import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.ZoneId;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Window-scoped Foreground Service active only during the user's configured overnight
 * Sleep Guard window (e.g. Goal bedtime -> 1 hour before Ideal wake-up).
 *
 * Responsibilities:
 * 1) Shows SleepGuardActivity immediately when the screen lights up (ACTION_SCREEN_ON)
 *    AND right after unlocking (ACTION_USER_PRESENT).
 * 2) On ACTION_SCREEN_OFF, closes SleepGuardActivity and records the completed session:
 *    - If unlocked within 1 hour of logged bedtime -> updates tonight's bedtime to screen-off time.
 *    - If >1 hour past logged bedtime (unlocked OR screen peek) -> logs a night interruption
 *      on the morning entry (disrupted = true, disruptedMin += elapsed, note appended).
 */
public class SleepGuardService extends Service {
    public static final String ACTION_START = "com.lifestyleassistant.app.SLEEP_GUARD_START";
    public static final String ACTION_STOP = "com.lifestyleassistant.app.SLEEP_GUARD_STOP";

    private static final long MIN_PEEK_MS = 2_000L;
    private static final ExecutorService IO_EXECUTOR = Executors.newSingleThreadExecutor();

    private static volatile boolean running = false;

    private boolean receiverRegistered = false;
    private long sessionStartMs = 0L;
    private boolean sessionUnlocked = false;
    private long lastLaunchMs = 0L;

    public static boolean isRunning() {
        return running;
    }

    private final BroadcastReceiver screenReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || intent.getAction() == null) return;
            String action = intent.getAction();
            SleepReminderStore store = new SleepReminderStore(context);

            if (Intent.ACTION_SCREEN_ON.equals(action)) {
                if (!store.isWithinSleepGuardWindow()) {
                    stopSelf();
                    return;
                }
                long now = System.currentTimeMillis();
                sessionStartMs = now;
                sessionUnlocked = !isDeviceLocked(context);
                launchGuardScreen(context, sessionUnlocked ? "unlock" : "screen_on");
                return;
            }

            if (Intent.ACTION_USER_PRESENT.equals(action)) {
                if (!store.isWithinSleepGuardWindow()) {
                    stopSelf();
                    return;
                }
                long now = System.currentTimeMillis();
                if (sessionStartMs == 0L) {
                    sessionStartMs = now;
                }
                sessionUnlocked = true;
                launchGuardScreen(context, "unlock");
                return;
            }

            if (Intent.ACTION_SCREEN_OFF.equals(action)) {
                SleepGuardActivity.dismissIfShowing();
                long endedAt = System.currentTimeMillis();
                long startedAt = sessionStartMs;
                boolean unlocked = sessionUnlocked;
                sessionStartMs = 0L;
                sessionUnlocked = false;

                if (startedAt > 0L && (unlocked || (endedAt - startedAt) >= MIN_PEEK_MS)) {
                    final Context appCtx = context.getApplicationContext();
                    IO_EXECUTOR.execute(() -> recordCompletedSession(appCtx, startedAt, endedAt, unlocked));
                }
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        SleepReminderScheduler.ensureNotificationChannels(this);
        IntentFilter filter = new IntentFilter();
        filter.addAction(Intent.ACTION_SCREEN_ON);
        filter.addAction(Intent.ACTION_USER_PRESENT);
        filter.addAction(Intent.ACTION_SCREEN_OFF);
        ContextCompat.registerReceiver(this, screenReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
        receiverRegistered = true;

        // If the service starts while the screen is already on, start tracking this session immediately.
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null && pm.isInteractive()) {
            sessionStartMs = System.currentTimeMillis();
            sessionUnlocked = !isDeviceLocked(this);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }

        SleepReminderStore store = new SleepReminderStore(this);
        if (!store.isWithinSleepGuardWindow()) {
            stopSelf();
            return START_NOT_STICKY;
        }

        Notification notif = buildOngoingNotification(store);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                SleepReminderScheduler.NOTIF_ID_SLEEP_GUARD,
                notif,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            );
        } else {
            startForeground(SleepReminderScheduler.NOTIF_ID_SLEEP_GUARD, notif);
        }
        running = true;
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        if (receiverRegistered) {
            try {
                unregisterReceiver(screenReceiver);
            } catch (Exception ignored) {}
            receiverRegistered = false;
        }
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private Notification buildOngoingNotification(SleepReminderStore store) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent contentIntent = PendingIntent.getActivity(this, 4203, openIntent, piFlags);

        return new NotificationCompat.Builder(this, SleepReminderScheduler.CHANNEL_SLEEP_GUARD)
            .setSmallIcon(R.drawable.ic_stat_sleep)
            .setContentTitle("Sleep guard active")
            .setContentText("Watching overnight screen wakes until " + store.getSleepGuardEndFormatted())
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(contentIntent)
            .build();
    }

    private void launchGuardScreen(Context context, String trigger) {
        if (!SleepReminderReceiver.canDrawOverlays(context)) return;

        // Small debounce only when the exact same trigger fires twice within 400ms.
        long now = System.currentTimeMillis();
        if ("screen_on".equals(trigger) && (now - lastLaunchMs) < 400L) return;
        lastLaunchMs = now;

        Intent i = new Intent(context, SleepGuardActivity.class);
        i.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        i.putExtra(SleepGuardActivity.EXTRA_TRIGGER, trigger);
        try {
            context.startActivity(i);
        } catch (Exception ignored) {}
    }

    private boolean isDeviceLocked(Context context) {
        KeyguardManager km = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
        return km != null && km.isKeyguardLocked();
    }

    private String getDeviceLabel(Context context) {
        int swDp = context.getResources().getConfiguration().smallestScreenWidthDp;
        return swDp >= 600 ? "Tablet" : "Phone";
    }

    private void recordCompletedSession(Context appContext, long startedAtMs, long endedAtMs, boolean unlocked) {
        SleepReminderStore store = new SleepReminderStore(appContext);

        SleepGuardRules session = new SleepGuardRules(startedAtMs, endedAtMs, unlocked,
            getDeviceLabel(appContext), ZoneId.systemDefault());
        String nightKey = session.night().toString();
        String morningKey = session.night().plusDays(1).toString();

        String bedtime = store.getLoggedBedtime(nightKey);
        if (bedtime == null) {
            JSONObject night = fetchRemoteEntryData(store, nightKey);
            if (night != null && night.opt("bedtime") instanceof String value) {
                bedtime = value.trim();
                store.setLoggedBedtime(nightKey, bedtime);
            }
        }
        SleepGuardRules.Decision decision = session.decide(bedtime);
        if (decision == SleepGuardRules.Decision.IGNORE) return;

        boolean interruption = decision == SleepGuardRules.Decision.LOG_INTERRUPTION;
        String targetKey = interruption ? morningKey : nightKey;
        // Keep later increments behind an offline one until the WebView has received both.
        JSONObject morning = interruption && !store.hasPendingInterruption(morningKey)
            ? fetchRemoteEntryData(store, morningKey) : null;
        Map<String, Object> fields = session.fields(decision,
            morning == null ? 0 : morning.optDouble("disruptedMin", 0),
            morning != null && morning.opt("sleepNote") instanceof String note ? note : "");
        if (!interruption) store.setLoggedBedtime(nightKey, (String) fields.get("bedtime"));

        try {
            JSONObject event = new JSONObject()
                .put("id", UUID.randomUUID().toString())
                .put("nightKey", nightKey)
                .put("morningKey", morningKey)
                .put("startedAtMs", startedAtMs)
                .put("endedAtMs", endedAtMs)
                .put("unlocked", unlocked)
                .put("deviceLabel", session.deviceLabel());
            if (interruption) {
                event.put("note", session.note());
                if (morning == null) event.put("durationMin", fields.get("disruptedMin"));
            }

            // Never replace an unknown morning total with zero after a timeout or an auth failure.
            // If a PATCH loses its response, replay its absolute fields instead of adding minutes twice.
            boolean pushed = false;
            if (!interruption || morning != null) {
                JSONObject body = SleepReminderStore.patchBody(fields, endedAtMs);
                pushed = patchRemoteEntry(store, targetKey, body);
                if (!pushed) event.put("targetKey", targetKey).put("fields", body.getJSONObject("fields"));
            }
            store.enqueuePendingSleepEvent(event.put("pushedToServer", pushed));
        } catch (JSONException invalid) {
            android.util.Log.e("SleepGuard", "Could not encode screen session", invalid);
        }
    }

    private static JSONObject fetchRemoteEntryData(SleepReminderStore store, String dateKey) {
        String baseUrl = store.getServerUrl();
        if (baseUrl == null || baseUrl.isEmpty() || dateKey == null || dateKey.isEmpty()) return null;
        HttpURLConnection conn = null;
        try {
            String normalized = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
            URL url = new URL(normalized + "/api/v1/entries/" + dateKey);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(2000);
            conn.setReadTimeout(2000);
            conn.setRequestProperty("Accept", "application/json");
            String token = store.getApiToken();
            if (token != null && !token.isEmpty()) {
                conn.setRequestProperty("Authorization", "Bearer " + token);
            }
            int code = conn.getResponseCode();
            if (code == 404) return new JSONObject();
            if (code != 200) return null;

            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
            )) {
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
            }
            JSONObject root = new JSONObject(sb.toString());
            return root.optJSONObject("data");
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static boolean patchRemoteEntry(SleepReminderStore store, String dateKey, JSONObject body) {
        String baseUrl = store.getServerUrl();
        if (baseUrl == null || baseUrl.isEmpty() || dateKey == null || dateKey.isEmpty()) return false;
        HttpURLConnection conn = null;
        try {
            String normalized = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
            URL url = new URL(normalized + "/api/v1/entries/" + dateKey);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("PATCH");
            conn.setConnectTimeout(2500);
            conn.setReadTimeout(2500);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("Accept", "application/json");
            String token = store.getApiToken();
            if (token != null && !token.isEmpty()) {
                conn.setRequestProperty("Authorization", "Bearer " + token);
            }

            byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload);
            }
            int code = conn.getResponseCode();
            return code >= 200 && code < 300;
        } catch (Exception ignored) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
