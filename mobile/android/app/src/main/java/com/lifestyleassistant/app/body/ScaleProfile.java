package com.lifestyleassistant.app.body;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/**
 * How to find one scale model and what to listen to. It comes from the web client's scale driver
 * (public/js/categories/body/scales), so supporting another scale that only needs to be listened to takes no Java.
 */
final class ScaleProfile {
    /** A characteristic to subscribe to. */
    static final class Channel {
        final String id;
        final UUID uuid;
        final boolean indicate;

        Channel(String id, boolean indicate) {
            this.id = id;
            this.uuid = uuid(id);
            this.indicate = indicate;
        }
    }

    private static final int MAX_STREAM_MS = 5 * 60_000;

    final int companyId;
    final byte[] dataPrefix;
    final int dataLength;
    final UUID service;
    final List<Channel> channels;
    final int streamMs;

    private ScaleProfile(int companyId, byte[] dataPrefix, int dataLength, UUID service, List<Channel> channels, int streamMs) {
        this.companyId = companyId;
        this.dataPrefix = dataPrefix;
        this.dataLength = dataLength;
        this.service = service;
        this.channels = channels;
        this.streamMs = streamMs;
    }

    /** @throws IllegalArgumentException when a field is missing or out of range. */
    static ScaleProfile fromJson(JSONObject json) {
        try {
            JSONArray prefixJson = json.getJSONArray("dataPrefix");
            byte[] prefix = new byte[prefixJson.length()];
            for (int i = 0; i < prefix.length; i++) prefix[i] = (byte) prefixJson.getInt(i);

            JSONArray channelsJson = json.getJSONArray("channels");
            List<Channel> channels = new ArrayList<>();
            for (int i = 0; i < channelsJson.length(); i++) {
                JSONObject channel = channelsJson.getJSONObject(i);
                String mode = channel.getString("mode");
                if (!mode.equals("notify") && !mode.equals("indicate")) throw new IllegalArgumentException("mode");
                channels.add(new Channel(channel.getString("id"), mode.equals("indicate")));
            }

            int companyId = json.getInt("companyId");
            int dataLength = json.getInt("dataLength");
            int streamMs = json.getInt("streamMs");
            if (companyId < 0 || companyId > 0xFFFF) throw new IllegalArgumentException("companyId");
            if (prefix.length == 0 || prefix.length > dataLength) throw new IllegalArgumentException("dataPrefix");
            if (channels.isEmpty()) throw new IllegalArgumentException("channels");
            if (streamMs <= 0 || streamMs > MAX_STREAM_MS) throw new IllegalArgumentException("streamMs");
            return new ScaleProfile(companyId, prefix, dataLength, uuid(json.getString("service")),
                Collections.unmodifiableList(channels), streamMs);
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
    }

    /** Expands a 4-digit Bluetooth id, or parses a full UUID. */
    static UUID uuid(String id) {
        return UUID.fromString(id.length() == 4 ? "0000" + id.toLowerCase(Locale.ROOT) + "-0000-1000-8000-00805f9b34fb" : id);
    }

    /** True for the manufacturer data of this scale model. */
    boolean matches(byte[] manufacturerData) {
        if (manufacturerData == null || manufacturerData.length != dataLength) return false;
        for (int i = 0; i < dataPrefix.length; i++) {
            if (manufacturerData[i] != dataPrefix[i]) return false;
        }
        return true;
    }
}
