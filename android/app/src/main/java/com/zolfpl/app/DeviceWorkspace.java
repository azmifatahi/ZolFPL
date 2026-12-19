package com.zolfpl.app;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import android.util.Base64;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

/** The Keystore key never leaves native code. Only authenticated ciphertext reaches disk. */
final class DeviceWorkspace {
    private static final String ALIAS = "zolfpl.device.workspace.v1";
    private static final int ENCODING = Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING;
    private static final int MAX = 750_000;
    static final class Conflict extends IOException { }

    private static AtomicFile storage(Context context) {
        return new AtomicFile(new File(context.getNoBackupFilesDir(), "workspace-v1.json"));
    }
    private static JSONObject envelope(AtomicFile file) throws Exception {
        try {
            byte[] data = file.readFully();
            if (data.length > 1_010_000) throw new IOException("Workspace envelope too large");
            return new JSONObject(new String(data, StandardCharsets.UTF_8));
        } catch (FileNotFoundException e) {
            if (file.getBaseFile().exists() || new File(file.getBaseFile() + ".bak").exists()) throw e;
            return null;
        }
    }
    private static SecretKey key(boolean create) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        if (!create) throw new IOException("Device workspace key missing");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).setRandomizedEncryptionRequired(true).build());
        return generator.generateKey();
    }
    private static byte[] aad(Context context, String revision) {
        return (context.getPackageName() + ":workspace:v1:" + revision).getBytes(StandardCharsets.UTF_8);
    }
    static synchronized JSONObject read(Context context) throws Exception {
        JSONObject stored = envelope(storage(context));
        if (stored == null) return null;
        String revision = stored.getString("revision");
        byte[] iv = Base64.decode(stored.getString("iv"), ENCODING);
        byte[] ciphertext = Base64.decode(stored.getString("ciphertext"), ENCODING);
        if (!revision.matches("[a-f0-9]{32}") || iv.length != 12 || ciphertext.length <= 16 || ciphertext.length > MAX + 16) {
            throw new IOException("Invalid device workspace envelope");
        }
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, iv));
        cipher.updateAAD(aad(context, revision));
        String value = new String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8);
        return new JSONObject().put("revision", revision).put("value", value);
    }
    static synchronized String write(Context context, String value, String previous) throws Exception {
        if (value == null || value.length() > MAX) throw new IOException("Invalid device workspace");
        byte[] content = value.getBytes(StandardCharsets.UTF_8);
        if (content.length == 0 || content.length > MAX) throw new IOException("Device workspace too large");
        AtomicFile file = storage(context);
        JSONObject current = read(context);
        if (current == null ? previous != null : !current.getString("revision").equals(previous)) throw new Conflict();
        String revision = UUID.randomUUID().toString().replace("-", "");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key(current == null));
        cipher.updateAAD(aad(context, revision));
        byte[] encrypted = new JSONObject().put("revision", revision)
            .put("iv", Base64.encodeToString(cipher.getIV(), ENCODING))
            .put("ciphertext", Base64.encodeToString(cipher.doFinal(content), ENCODING))
            .toString().getBytes(StandardCharsets.UTF_8);
        FileOutputStream stream = file.startWrite();
        try {
            stream.write(encrypted);
            stream.getFD().sync();
            file.finishWrite(stream);
        } catch (Exception e) {
            file.failWrite(stream);
            throw e;
        }
        JSONObject verified = envelope(file);
        if (verified == null || !revision.equals(verified.optString("revision"))) throw new IOException("Device workspace write not committed");
        return revision;
    }
}
