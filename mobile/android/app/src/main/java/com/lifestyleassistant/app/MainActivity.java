package com.lifestyleassistant.app;

import android.content.Intent;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.view.View;

import androidx.activity.EdgeToEdge;

import com.getcapacitor.BridgeActivity;
import com.lifestyleassistant.app.body.BodyPlugin;
import com.lifestyleassistant.app.pedometer.PedometerAlarmScheduler;
import com.lifestyleassistant.app.pedometer.PedometerPlugin;
import com.lifestyleassistant.app.pedometer.PedometerPrefs;
import com.lifestyleassistant.app.pedometer.StepTrackingService;

import java.util.Collections;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SleepReminderPlugin.class);
        registerPlugin(PedometerPlugin.class);
        registerPlugin(BodyPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        SleepReminderScheduler.ensureNotificationChannels(this);
        PedometerAlarmScheduler.ensureNotificationChannel(this);
        installLeftEdgeSwipeExclusion();
        captureIntentAction(getIntent(), false);
    }

    /**
     * Reserve a 200dp vertical band on the left edge so swiping from the left
     * opens the in-app sidebar instead of triggering Android's system back gesture.
     */
    private void installLeftEdgeSwipeExclusion() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return;
        final View decorView = getWindow() != null ? getWindow().getDecorView() : null;
        if (decorView == null) return;

        final float density = getResources().getDisplayMetrics().density;
        final int edgeWidthPx = Math.round(48f * density);
        final int maxHeightPx = Math.round(200f * density);

        decorView.addOnLayoutChangeListener((v, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            int height = bottom - top;
            if (height <= 0) return;
            int bandHeight = Math.min(height, maxHeightPx);
            int bandTop = Math.max(0, (height - bandHeight) / 2);
            Rect leftBand = new Rect(0, bandTop, edgeWidthPx, bandTop + bandHeight);
            v.setSystemGestureExclusionRects(Collections.singletonList(leftBand));
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureIntentAction(intent, true);
    }

    private void captureIntentAction(Intent intent, boolean notifyActivePlugin) {
        if (intent == null) return;
        String action = intent.getStringExtra(BedtimeAlertActivity.EXTRA_LA_ACTION);
        if (action != null && !action.isEmpty()) {
            // Clear extra so configuration changes / re-deliveries don't re-trigger it.
            intent.removeExtra(BedtimeAlertActivity.EXTRA_LA_ACTION);

            SleepReminderStore store = new SleepReminderStore(this);
            store.setPendingAction(action);

            if (notifyActivePlugin) {
                SleepReminderPlugin.dispatchAction(action);
            }
        }

        String pedometerAction = intent.getStringExtra(StepTrackingService.EXTRA_PEDOMETER_ACTION);
        if (pedometerAction != null && !pedometerAction.isEmpty()) {
            intent.removeExtra(StepTrackingService.EXTRA_PEDOMETER_ACTION);
            PedometerPrefs.getInstance(this).setPendingAction(pedometerAction);
            if (notifyActivePlugin) {
                PedometerPlugin.dispatchAction(pedometerAction);
            }
        }
    }
}
