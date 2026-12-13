package com.lifestyleassistant.app;

import static org.junit.Assert.*;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.net.HttpURLConnection;
import java.net.URL;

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
                assertNotNull(activity.getBridge().getPlugin("SleepReminder"));
                SleepReminderReceiver.hasNotificationPermission(activity);
                SleepReminderScheduler.canScheduleExactAlarms(activity);
            });
        }
    }
}
