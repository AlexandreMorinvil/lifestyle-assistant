package com.lifestyleassistant.app.body;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class ScaleProfileTest {
    private static JSONObject profile() throws Exception {
        return new JSONObject("{\"companyId\":6272,\"dataPrefix\":[17,3,25],\"dataLength\":9,\"service\":\"fff0\","
            + "\"channels\":[{\"id\":\"fff1\",\"mode\":\"notify\"},{\"id\":\"fff3\",\"mode\":\"indicate\"}],"
            + "\"streamMs\":42000}");
    }

    @Test
    public void readsTheProfileOfAScaleDriver() throws Exception {
        ScaleProfile p = ScaleProfile.fromJson(profile());
        assertEquals(0x1880, p.companyId);
        assertEquals("0000fff0-0000-1000-8000-00805f9b34fb", p.service.toString());
        assertEquals(2, p.channels.size());
        assertFalse(p.channels.get(0).indicate);
        assertTrue(p.channels.get(1).indicate);
        assertEquals(42000, p.streamMs);
    }

    @Test
    public void acceptsFullUuids() {
        String uuid = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
        assertEquals(uuid, ScaleProfile.uuid(uuid).toString());
    }

    @Test
    public void matchesOnlyItsOwnManufacturerData() throws Exception {
        ScaleProfile p = ScaleProfile.fromJson(profile());
        assertTrue(p.matches(new byte[]{17, 3, 25, 1, 2, 3, 4, 5, 6}));
        assertFalse(p.matches(new byte[]{17, 3, 26, 1, 2, 3, 4, 5, 6}));
        assertFalse(p.matches(new byte[]{17, 3, 25}));
        assertFalse(p.matches(null));
    }

    @Test
    public void refusesIncompleteOrImpossibleProfiles() throws Exception {
        for (String missing : new String[]{"companyId", "dataPrefix", "dataLength", "service", "channels", "streamMs"}) {
            JSONObject json = profile();
            json.remove(missing);
            assertThrows(missing, IllegalArgumentException.class, () -> ScaleProfile.fromJson(json));
        }
        Object[][] bad = {{"companyId", 70000}, {"dataLength", 2}, {"service", "nope!"}, {"channels", new JSONArray()}, {"streamMs", 0}};
        for (Object[] change : bad) {
            JSONObject json = profile().put((String) change[0], change[1]);
            assertThrows((String) change[0], IllegalArgumentException.class, () -> ScaleProfile.fromJson(json));
        }
    }
}
