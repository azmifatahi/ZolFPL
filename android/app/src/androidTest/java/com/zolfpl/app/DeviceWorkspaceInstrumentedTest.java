package com.zolfpl.app;

import static org.junit.Assert.*;
import android.content.Context;
import android.content.ContextWrapper;
import android.util.AtomicFile;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public final class DeviceWorkspaceInstrumentedTest {
    @Test public void nativeKeystoreEncryptsAndRejectsStaleOrTamperedWrites() throws Exception {
        Context target = InstrumentationRegistry.getInstrumentation().getTargetContext();
        File temp = new File(target.getCacheDir(), "workspace-test-" + UUID.randomUUID());
        assertTrue(temp.mkdir());
        Context test = new ContextWrapper(target) {
            @Override public File getNoBackupFilesDir() { return temp; }
        };
        AtomicFile file = new AtomicFile(new File(temp, "workspace-v1.json"));
        String value = "{\"sample\":\"draft name — مسودة\"}";
        try {
            assertNull(DeviceWorkspace.read(test));
            String rev = DeviceWorkspace.write(test, value, null);
            assertEquals(value, DeviceWorkspace.read(test).getString("value"));
            assertEquals(rev, DeviceWorkspace.read(test).getString("revision"));
            assertThrows(DeviceWorkspace.Conflict.class, () -> DeviceWorkspace.write(test, value, null));
            String stored = new String(file.readFully(), StandardCharsets.UTF_8);
            assertFalse(stored.contains("draft name"));
            JSONObject tampered = new JSONObject(stored).put("revision", "00000000000000000000000000000000");
            FileOutputStream stream = file.startWrite();
            stream.write(tampered.toString().getBytes(StandardCharsets.UTF_8));
            file.finishWrite(stream);
            assertThrows(Exception.class, () -> DeviceWorkspace.read(test));
        } finally { file.delete(); temp.delete(); }
    }
}
