package com.lifestyleassistant.app.body;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Base64;
import android.view.WindowManager;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Native side of the Body category: Bluetooth scale sessions and saving exported files. The web side is
 * public/js/body-bridge.js and public/js/categories/body. Sessions only run while the app is in the foreground.
 */
@CapacitorPlugin(
    name = "Body",
    permissions = {
        @Permission(
            alias = BodyPlugin.NEARBY,
            strings = {"android.permission.BLUETOOTH_SCAN", "android.permission.BLUETOOTH_CONNECT"}
        ),
        // Before Android 12, finding any Bluetooth device requires the location permission.
        @Permission(alias = BodyPlugin.LEGACY, strings = {"android.permission.ACCESS_FINE_LOCATION"})
    }
)
public class BodyPlugin extends Plugin {
    static final String NEARBY = "nearby";
    static final String LEGACY = "legacy";
    private static final String PERMISSION = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? NEARBY : LEGACY;

    private final Handler main = new Handler(Looper.getMainLooper());
    /** Id of the current session, from the web side. Set before the permission is asked. Main thread only. */
    private String sessionId;
    private ScaleSession session;

    private boolean isPermitted() {
        return getPermissionState(PERMISSION) == PermissionState.GRANTED;
    }

    @PluginMethod
    public void getPermissionStatus(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", isPermitted());
        call.resolve(result);
    }

    /** Asks for the permission, or opens the app's settings when Android does not ask again. */
    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (isPermitted()) {
            getPermissionStatus(call);
        } else if (getPermissionState(PERMISSION) == PermissionState.DENIED) {
            Uri app = Uri.fromParts("package", getContext().getPackageName(), null);
            getActivity().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app));
            getPermissionStatus(call);
        } else {
            requestPermissionForAlias(PERMISSION, call, "onPermissionAnswered");
        }
    }

    @PermissionCallback
    private void onPermissionAnswered(PluginCall call) {
        getPermissionStatus(call);
    }

    /** Starts a session. Its progress, packets and end arrive as `scale` events carrying the same session id. */
    @PluginMethod
    public void startScale(PluginCall call) {
        main.post(() -> {
            String id = call.getString("session");
            if (id == null || call.getObject("profile") == null) {
                call.reject("A session id and a scale profile are required");
                return;
            }
            if (sessionId != null) {
                call.reject("Another measurement is running");
                return;
            }
            sessionId = id;
            keepScreenOn(true);
            if (isPermitted()) begin(call);
            else requestPermissionForAlias(PERMISSION, call, "onScalePermissionAnswered");
        });
    }

    @PermissionCallback
    private void onScalePermissionAnswered(PluginCall call) {
        main.post(() -> begin(call));
    }

    private void begin(PluginCall call) {
        call.resolve();
        String id = call.getString("session");
        // Stopped while Android was asking for the permission.
        if (id == null || !id.equals(sessionId)) return;
        if (!isPermitted()) {
            end("permission");
            return;
        }
        ScaleProfile profile;
        try {
            profile = ScaleProfile.fromJson(call.getObject("profile"));
        } catch (IllegalArgumentException e) {
            end("scan/profile");
            return;
        }
        session = new ScaleSession(getContext(), profile, new ScaleSession.Listener() {
            @Override
            public void onState(String state) {
                emit("state", state);
            }

            @Override
            public void onPacket(String channel, byte[] data) {
                JSObject event = event();
                event.put("channel", channel);
                event.put("data", Base64.encodeToString(data, Base64.NO_WRAP));
                notifyListeners("scale", event);
            }

            @Override
            public void onEnd(String code) {
                end(code);
            }
        });
        session.start();
    }

    private JSObject event() {
        JSObject event = new JSObject();
        event.put("session", sessionId);
        return event;
    }

    private void emit(String key, String value) {
        JSObject event = event();
        event.put(key, value);
        notifyListeners("scale", event);
    }

    /** Ends the current session, if any, and tells the web side unless `code` is null. Main thread only. */
    private void end(String code) {
        if (sessionId == null) return;
        ScaleSession ending = session;
        session = null;
        if (ending != null) ending.stop();
        keepScreenOn(false);
        if (code != null) emit("end", code);
        sessionId = null;
    }

    @PluginMethod
    public void stopScale(PluginCall call) {
        main.post(() -> {
            if (sessionId != null && sessionId.equals(call.getString("session"))) end(null);
            call.resolve();
        });
    }

    /** The person is standing on the scale and cannot tap the screen to keep it on. */
    private void keepScreenOn(boolean on) {
        Activity activity = getActivity();
        if (activity == null) return;
        if (on) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    @Override
    protected void handleOnStop() {
        main.post(() -> end("background"));
    }

    @Override
    protected void handleOnDestroy() {
        main.post(() -> end(null));
    }

    /** Lets the person choose where to save a text file. Resolves with `saved: false` when they cancel. */
    @PluginMethod
    public void exportFile(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("type", "text/plain"))
            .putExtra(Intent.EXTRA_TITLE, call.getString("name", "export.txt"));
        startActivityForResult(call, intent, "onExportLocationChosen");
    }

    @ActivityCallback
    private void onExportLocationChosen(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri target = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || target == null) {
            resolveSaved(call, false);
            return;
        }
        byte[] content = call.getString("content", "").getBytes(StandardCharsets.UTF_8);
        new Thread(() -> {
            try (OutputStream out = getContext().getContentResolver().openOutputStream(target, "wt")) {
                if (out == null) throw new IOException("No output stream");
                out.write(content);
            } catch (IOException | RuntimeException e) {
                call.reject("The file could not be written");
                return;
            }
            resolveSaved(call, true);
        }).start();
    }

    private static void resolveSaved(PluginCall call, boolean saved) {
        JSObject result = new JSObject();
        result.put("saved", saved);
        call.resolve(result);
    }
}
