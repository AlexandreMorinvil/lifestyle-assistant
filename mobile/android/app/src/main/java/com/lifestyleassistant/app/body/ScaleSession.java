package com.lifestyleassistant.app.body;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.BluetoothStatusCodes;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import java.util.Arrays;
import java.util.Collections;
import java.util.UUID;

/**
 * One foreground Bluetooth session with a scale: find it, connect, subscribe, pass its packets on. It never sends a
 * command. Every transition runs on the main thread, and the session ends once.
 */
@SuppressLint("MissingPermission") // BodyPlugin checks the permission before start(); failures end the session.
final class ScaleSession {
    interface Listener {
        /** "scan", "connect" or "stream". */
        void onState(String state);

        void onPacket(String channel, byte[] data);

        /** End codes are worded in public/js/categories/body/guide.js. The part after a slash is the cause. */
        void onEnd(String code);
    }

    private static final UUID CLIENT_CONFIG = ScaleProfile.uuid("2902");
    private static final int SCAN_MS = 120_000;
    private static final int CONNECT_MS = 15_000;
    /** Keep scanning this long after the first match, to notice a second scale. */
    private static final int RIVAL_MS = 650;

    private final Context context;
    private final ScaleProfile profile;
    private final Listener listener;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable timeout = () -> finish("timeout");

    private boolean ended;
    private BluetoothLeScanner scanner;
    private ScanCallback scan;
    private BluetoothGatt link;
    /** Index in profile.channels of the subscription in progress. */
    private int pending;

    ScaleSession(Context context, ScaleProfile profile, Listener listener) {
        this.context = context;
        this.profile = profile;
        this.listener = listener;
    }

    /** Call on the main thread, with the Bluetooth permission granted. */
    void start() {
        try {
            BluetoothAdapter adapter = context.getSystemService(BluetoothManager.class).getAdapter();
            scanner = adapter == null ? null : adapter.getBluetoothLeScanner();
            if (scanner == null) {
                finish("off");
                return;
            }
            scan = new Finder();
            ScanFilter filter = new ScanFilter.Builder()
                .setManufacturerData(profile.companyId, profile.dataPrefix)
                .build();
            ScanSettings settings = new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build();
            enter("scan", SCAN_MS);
            scanner.startScan(Collections.singletonList(filter), settings, scan);
        } catch (RuntimeException e) {
            finish("scan");
        }
    }

    /** Ends the session without calling the listener. Call on the main thread. */
    void stop() {
        finish(null);
    }

    /** Ends the session with a code. Call on the main thread. */
    void finish(String code) {
        if (ended) return;
        ended = true;
        main.removeCallbacks(timeout);
        stopScan();
        if (link != null) {
            try {
                link.disconnect();
            } catch (RuntimeException ignored) {
                // Bluetooth was turned off or the permission revoked. Closing is all that is left.
            }
            try {
                link.close();
            } catch (RuntimeException ignored) {
                // Already gone.
            }
            link = null;
        }
        if (code != null) listener.onEnd(code);
    }

    private void enter(String state, int limitMs) {
        main.removeCallbacks(timeout);
        main.postDelayed(timeout, limitMs);
        listener.onState(state);
    }

    private void stopScan() {
        ScanCallback previous = scan;
        scan = null;
        if (previous == null) return;
        try {
            scanner.stopScan(previous);
        } catch (RuntimeException ignored) {
            // Bluetooth was turned off, which ends the scan too.
        }
    }

    private final class Finder extends ScanCallback {
        private BluetoothDevice candidate;
        private byte[] identity;

        @Override
        public void onScanFailed(int errorCode) {
            main.post(() -> {
                if (scan == this) finish("scan/" + errorCode);
            });
        }

        @Override
        public void onScanResult(int callbackType, ScanResult result) {
            if (scan != this || result.getScanRecord() == null || !result.isConnectable()) return;
            byte[] data = result.getScanRecord().getManufacturerSpecificData(profile.companyId);
            if (!profile.matches(data)) return;
            if (candidate != null) {
                if (!candidate.equals(result.getDevice()) || !Arrays.equals(data, identity)) finish("multiple");
                return;
            }
            candidate = result.getDevice();
            identity = data.clone();
            main.postDelayed(() -> {
                if (scan == this) connect(candidate);
            }, RIVAL_MS);
        }
    }

    @SuppressWarnings("deprecation") // Its replacement needs a newer Android than the app supports.
    private void connect(BluetoothDevice device) {
        try {
            stopScan();
            enter("connect", CONNECT_MS);
            link = device.connectGatt(context, false, events, BluetoothDevice.TRANSPORT_LE);
            if (link == null) finish("connect/gatt");
        } catch (RuntimeException e) {
            finish("connect/gatt");
        }
    }

    /** Runs Bluetooth callbacks, which arrive on other threads, on the main thread and only for the current link. */
    private void dispatch(BluetoothGatt gatt, Runnable work) {
        main.post(() -> {
            if (ended || gatt != link) return;
            try {
                work.run();
            } catch (RuntimeException e) {
                finish("connect/operation");
            }
        });
    }

    private final BluetoothGattCallback events = new BluetoothGattCallback() {
        @Override
        public void onConnectionStateChange(BluetoothGatt gatt, int status, int newState) {
            dispatch(gatt, () -> {
                if (status != BluetoothGatt.GATT_SUCCESS || newState == BluetoothProfile.STATE_DISCONNECTED) {
                    finish("disconnected");
                } else if (newState == BluetoothProfile.STATE_CONNECTED && !gatt.discoverServices()) {
                    finish("connect/discovery");
                }
            });
        }

        @Override
        public void onServicesDiscovered(BluetoothGatt gatt, int status) {
            dispatch(gatt, () -> {
                if (status == BluetoothGatt.GATT_SUCCESS && gatt.getService(profile.service) != null) subscribe(0);
                else finish("connect/service");
            });
        }

        @Override
        public void onDescriptorWrite(BluetoothGatt gatt, BluetoothGattDescriptor descriptor, int status) {
            dispatch(gatt, () -> {
                boolean expected = CLIENT_CONFIG.equals(descriptor.getUuid())
                    && profile.channels.get(pending).uuid.equals(descriptor.getCharacteristic().getUuid());
                if (status != BluetoothGatt.GATT_SUCCESS || !expected) finish("connect/subscribe");
                else if (pending + 1 < profile.channels.size()) subscribe(pending + 1);
                else enter("stream", profile.streamMs);
            });
        }

        // Android 12 and older.
        @SuppressWarnings("deprecation")
        @Override
        public void onCharacteristicChanged(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) return;
            byte[] value = characteristic.getValue();
            if (value != null) receive(gatt, characteristic.getUuid(), value.clone());
        }

        @Override
        public void onCharacteristicChanged(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic, byte[] value) {
            receive(gatt, characteristic.getUuid(), value);
        }
    };

    private void receive(BluetoothGatt gatt, UUID uuid, byte[] value) {
        dispatch(gatt, () -> {
            for (ScaleProfile.Channel channel : profile.channels) {
                if (channel.uuid.equals(uuid)) listener.onPacket(channel.id, value);
            }
        });
    }

    @SuppressWarnings("deprecation") // The descriptor calls for Android 12 and older.
    private void subscribe(int index) {
        pending = index;
        ScaleProfile.Channel channel = profile.channels.get(index);
        BluetoothGattService service = link.getService(profile.service);
        BluetoothGattCharacteristic characteristic = service.getCharacteristic(channel.uuid);
        BluetoothGattDescriptor config = characteristic == null ? null : characteristic.getDescriptor(CLIENT_CONFIG);
        int property = channel.indicate
            ? BluetoothGattCharacteristic.PROPERTY_INDICATE
            : BluetoothGattCharacteristic.PROPERTY_NOTIFY;
        if (config == null || (characteristic.getProperties() & property) == 0
            || !link.setCharacteristicNotification(characteristic, true)) {
            finish("connect/endpoint");
            return;
        }
        byte[] mode = channel.indicate
            ? BluetoothGattDescriptor.ENABLE_INDICATION_VALUE
            : BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE;
        boolean written = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            ? link.writeDescriptor(config, mode) == BluetoothStatusCodes.SUCCESS
            : config.setValue(mode) && link.writeDescriptor(config);
        if (!written) finish("connect/subscribe");
    }
}
