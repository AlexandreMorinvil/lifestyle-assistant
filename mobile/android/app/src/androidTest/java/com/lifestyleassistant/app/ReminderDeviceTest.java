package com.lifestyleassistant.app;

import static org.junit.Assert.*;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.atomic.AtomicReference;

@RunWith(AndroidJUnit4.class)
public class ReminderDeviceTest {
    @Test public void androidAcceptsPatch() throws Exception {
        // setRequestMethod validates the verb before opening a socket.
        HttpURLConnection connection = (HttpURLConnection) new URL("https://localhost/").openConnection();
        try {
            connection.setRequestMethod("PATCH");
            assertEquals("PATCH", connection.getRequestMethod());
        } finally {
            connection.disconnect();
        }
    }

    @Test public void launchesWithSleepReminderPlugin() {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> {
                var handle = activity.getBridge().getPlugin("SleepReminder");
                assertNotNull(handle);
                var plugin = (SleepReminderPlugin) handle.getInstance();
                var response = new AtomicReference<JSObject>();
                plugin.getStatus(new PluginCall(null, "SleepReminder", "test", "getStatus", new JSObject()) {
                    @Override public void resolve(JSObject data) {
                        response.set(data);
                    }
                });
                JSObject status = response.get();
                assertNotNull(status);
                assertEquals(SleepReminderReceiver.hasNotificationPermission(activity), status.opt("notificationsGranted"));
                assertEquals(SleepReminderScheduler.canScheduleExactAlarms(activity), status.opt("exactAlarmsGranted"));
                assertEquals(SleepReminderReceiver.canDrawOverlays(activity), status.opt("overlayGranted"));
            });
        }
    }
}
