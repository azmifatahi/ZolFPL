package com.zolfpl.app;

import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "ZolTools")
public final class ZolToolsPlugin extends Plugin {
    private static final String REPO = "azmifatahi/ZolFPL";
    private static final String APK_ROOT = "https://github.com/" + REPO + "/releases/download/";
    private static final String RELEASE_API = "https://api.github.com/repos/" + REPO + "/releases/latest";
    private static final int MAX_APK = 150_000_000;
    private static final Pattern VERSION = Pattern.compile("(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,2})\\.(0|[1-9][0-9]{0,2})");
    private static final Pattern SHA = Pattern.compile("[a-f0-9]{64}");
    private static final Pattern RECOVERY_KEY = Pattern.compile("[A-Za-z0-9_-]{43}");
    private static final String KEY_ALIAS = "zolfpl.vault.v1";
    private static final String APK_MIME = "application/vnd.android.package-archive";
    private static final class UpdateFailure extends IOException {
        final String code;
        UpdateFailure(String code, String message) { super(message); this.code = code; }
    }
    private volatile JSObject lastRelease;
    private volatile long releaseChecked;
    private static final java.util.concurrent.ExecutorService IO = java.util.concurrent.Executors.newFixedThreadPool(3);
    private final AtomicBoolean installing = new AtomicBoolean();

    @PluginMethod
    public void syncReminders(PluginCall call) {
        IO.execute(() -> {
            try {
                DeadlineAlarms.configure(getContext(), call.getData());
                call.resolve(new JSObject().put("exact", DeadlineAlarms.exact(getContext())));
            } catch (Exception failure) { call.reject("Could not update Android alarms", "REMINDERS_FAILED"); }
        });
    }

    @PluginMethod
    public void readFpl(PluginCall call) {
        String kind = call.getString("kind", "snapshot");
        if (!(kind.equals("snapshot") || kind.equals("picks"))) { call.reject("Invalid FPL operation", "INVALID_REQUEST"); return; }
        int entry = call.getInt("entry", 0), round = call.getInt("round", 0);
        IO.execute(() -> {
            try {
                JSONObject data = kind.equals("snapshot") ? PublicFpl.snapshot() : PublicFpl.picks(entry, round);
                call.resolve(new JSObject().put("status", 200).put("payload", data));
            } catch (PublicFpl.Failure e) {
                call.resolve(new JSObject().put("status", e.status).put("retryMs", e.retryMs));
            } catch (Exception e) {
                call.reject("Public FPL data unavailable", "FPL_NETWORK");
            }
        });
    }

    @PluginMethod
    public void checkUpdate(PluginCall call) {
        IO.execute(() -> {
            try {
                long now = SystemClock.elapsedRealtime();
                if (lastRelease != null && now - releaseChecked < 120_000) {
                    call.resolve(lastRelease);
                    return;
                }
                JSObject result = new JSObject();
                JSONObject release = jsonFrom(RELEASE_API, 900_000, true);
                result.put("release", release == null ? JSONObject.NULL : releaseMetadata(release));
                lastRelease = result;
                releaseChecked = now;
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Could not verify the GitHub release", "RELEASE_UNAVAILABLE");
            }
        });
    }

    private Object releaseMetadata(JSONObject data) throws Exception {
        String tag = data.optString("tag_name", "");
        if (!tag.startsWith("v") || data.optBoolean("draft") || data.optBoolean("prerelease")) return JSONObject.NULL;
        String version = tag.substring(1);
        int code = versionCode(version);
        JSONArray assets = data.optJSONArray("assets");
        if (code <= 0 || assets == null) return JSONObject.NULL;
        String name = "ZolFPL-" + version + ".apk";
        String root = APK_ROOT + tag + "/";
        String apkUrl = root + name, manifestUrl = root + "zolfpl-update.json";
        int apkSize = 0;
        String apiDigest = "";
        boolean manifestPresent = false;
        for (int i = 0; i < assets.length(); i++) {
            JSONObject asset = assets.optJSONObject(i);
            if (asset == null) continue;
            String assetName = asset.optString("name"), url = asset.optString("browser_download_url");
            int size = asset.optInt("size", 0);
            if (name.equals(assetName) && apkUrl.equals(url) && size > 0 && size <= MAX_APK) {
                apkSize = size;
                if (!asset.isNull("digest")) apiDigest = asset.optString("digest", "");
            }
            if ("zolfpl-update.json".equals(assetName) && manifestUrl.equals(url) && size > 0 && size <= 8192) manifestPresent = true;
        }
        if (apkSize == 0 || !manifestPresent) return JSONObject.NULL;
        JSONObject manifest = jsonFrom(manifestUrl, 8192, false);
        String hash = manifest.getString("sha256");
        String certificate = manifest.getString("signerSha256");
        if (!SHA.matcher(certificate).matches() || !version.equals(manifest.getString("versionName")) || code != manifest.getInt("versionCode")
            || !getContext().getPackageName().equals(manifest.getString("applicationId")) || !name.equals(manifest.getString("apk"))
            || apkSize != manifest.getInt("size") || !SHA.matcher(hash).matches() || (!apiDigest.isEmpty() && !apiDigest.equals("sha256:" + hash))) {
            throw new IOException("Release metadata did not match its assets");
        }
        JSObject metadata = new JSObject();
        metadata.put("version", version).put("code", code).put("size", apkSize).put("apk", apkUrl).put("sha256", hash).put("signerSha256", certificate);
        String body = data.isNull("body") ? "" : data.optString("body", "");
        metadata.put("changelog", body.substring(0, Math.min(6500, body.length())));
        metadata.put("page", "https://github.com/" + REPO + "/releases/tag/" + tag);
        return metadata;
    }

    @PluginMethod
    @SuppressWarnings("deprecation")
    public void installUpdate(PluginCall call) {
        String url = call.getString("url", ""), sha = call.getString("sha256", "");
        int requestedVersion = call.getInt("versionCode", 0), size = call.getInt("size", 0);
        if (requestedVersion <= 0 || requestedVersion > 2_100_000_000 || size <= 0 || size > MAX_APK || !SHA.matcher(sha).matches()) {
            call.reject("Invalid update metadata", "INVALID_UPDATE");
            return;
        }
        String version = (requestedVersion / 1_000_000) + "." + ((requestedVersion / 1000) % 1000) + "." + (requestedVersion % 1000);
        if (!url.equals(APK_ROOT + "v" + version + "/ZolFPL-" + version + ".apk")) {
            call.reject("APK URL does not match the official repository", "INVALID_UPDATE");
            return;
        }
        PackageManager pm = getContext().getPackageManager();
        if (!installing.compareAndSet(false, true)) {
            call.reject("An update is already in progress", "UPDATE_BUSY");
            return;
        }
        IO.execute(() -> {
            File staged = null;
            try {
                int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
                PackageInfo installed = pm.getPackageInfo(getContext().getPackageName(), flags);
                if (requestedVersion <= packageVersion(installed)) throw new UpdateFailure("UPDATE_VERSION", "Update is not newer");
                JSONObject approved = lastRelease == null ? null : lastRelease.optJSONObject("release");
                if (approved == null || !url.equals(approved.optString("apk")) || !sha.equals(approved.optString("sha256"))
                    || requestedVersion != approved.optInt("code") || size != approved.optInt("size")) {
                    throw new UpdateFailure("INVALID_UPDATE", "Run a verified release check before installing");
                }
                Set<Signature> current = signers(installed);
                if (current.size() != 1 || !fingerprint(current.iterator().next()).equals(approved.optString("signerSha256"))) {
                    throw new UpdateFailure("UPDATE_SIGNATURE", "Installed certificate differs from the published release");
                }
                if (Build.VERSION.SDK_INT >= 26 && !pm.canRequestPackageInstalls()) {
                    getActivity().runOnUiThread(() -> {
                        try { getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + getContext().getPackageName()))); } catch (Exception ignored) { /* vendor settings vary */ }
                        finally {
                            installing.set(false);
                            call.reject("Allow APK installs from ZolFPL and retry", "INSTALL_PERMISSION");
                        }
                    });
                    return;
                }
                File dir = new File(getContext().getCacheDir(), "updates");
                if ((!dir.exists() && !dir.mkdirs()) || dir.getUsableSpace() < size + 4_000_000L) throw new UpdateFailure("UPDATE_STORAGE", "Not enough space for the download");
                File[] old = dir.listFiles((folder, file) -> file.startsWith("zolfpl-") && file.endsWith(".apk"));
                if (old != null) for (File f : old) if (f.lastModified() < System.currentTimeMillis() - 7200_000L) f.delete();
                staged = File.createTempFile("zolfpl-", ".apk", dir);
                download(url, staged, size, sha);
                PackageInfo archive = pm.getPackageArchiveInfo(staged.getAbsolutePath(), flags);
                if (archive == null || !installed.packageName.equals(archive.packageName) || requestedVersion != packageVersion(archive)
                    || !version.equals(archive.versionName)) {
                    throw new UpdateFailure("UPDATE_INTEGRITY", "APK package or version mismatch");
                }
                if (!current.equals(signers(archive))) throw new UpdateFailure("UPDATE_SIGNATURE", "APK certificate mismatch");
                final File apk = staged;
                Uri uri = FileProvider.getUriForFile(getContext(), installed.packageName + ".fileprovider", apk);
                getActivity().runOnUiThread(() -> {
                    try {
                        if (Build.VERSION.SDK_INT >= 26 && !pm.canRequestPackageInstalls()) {
                            apk.delete();
                            call.reject("Install permission was revoked", "INSTALL_PERMISSION");
                            return;
                        }
                        Intent intent = new Intent(Intent.ACTION_VIEW);
                        intent.setDataAndType(uri, APK_MIME);
                        intent.setClipData(ClipData.newRawUri("ZolFPL update", uri));
                        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        getActivity().startActivity(intent);
                        call.resolve();
                    } catch (Exception e) {
                        apk.delete();
                        call.reject("Could not start the Android installer", "INSTALLER_UNAVAILABLE");
                    } finally { installing.set(false); }
                });
            } catch (Exception e) {
                if (staged != null) staged.delete();
                installing.set(false);
                String errorCode = e instanceof UpdateFailure ? ((UpdateFailure) e).code
                    : e instanceof SocketTimeoutException ? "UPDATE_TIMEOUT" : e instanceof IOException ? "UPDATE_NETWORK" : "INSTALL_FAILED";
                call.reject("APK download or verification failed", errorCode);
            }
        });
    }

    private JSONObject jsonFrom(String url, int max, boolean noRelease404) throws Exception {
        HttpURLConnection connection = connect(url, "application/json");
        try {
            int status = connection.getResponseCode();
            if (noRelease404 && status == 404) return null;
            if (status != 200) throw new IOException("GitHub response unavailable");
            long finishBy = SystemClock.elapsedRealtime() + 20_000;
            try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                for (int read; (read = input.read(buffer)) != -1;) {
                    if (output.size() + read > max || SystemClock.elapsedRealtime() > finishBy) throw new IOException("Metadata exceeded limits");
                    output.write(buffer, 0, read);
                }
                return new JSONObject(new String(output.toByteArray(), StandardCharsets.UTF_8));
            }
        } finally { connection.disconnect(); }
    }

    private void download(String url, File target, int expectedSize, String expectedSha) throws Exception {
        HttpURLConnection connection = connect(url, "application/octet-stream");
        try {
            if (connection.getResponseCode() != 200) throw new UpdateFailure("UPDATE_DOWNLOAD", "APK download unavailable");
            int announcedSize = connection.getContentLength();
            if (announcedSize > 0 && announcedSize != expectedSize) throw new UpdateFailure("UPDATE_INTEGRITY", "APK size mismatch");
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            int count = 0, lastPercent = -1;
            long finishBy = SystemClock.elapsedRealtime() + 240_000;
            try (InputStream input = connection.getInputStream(); FileOutputStream out = new FileOutputStream(target)) {
                byte[] buffer = new byte[65536];
                for (int read; (read = input.read(buffer)) != -1;) {
                    count += read;
                    if (count > expectedSize) throw new UpdateFailure("UPDATE_INTEGRITY", "APK exceeded expected size");
                    if (SystemClock.elapsedRealtime() > finishBy) throw new SocketTimeoutException("APK transfer timed out");
                    try { out.write(buffer, 0, read); } catch (IOException disk) { throw new UpdateFailure("UPDATE_STORAGE", "Could not store downloaded APK"); }
                    digest.update(buffer, 0, read);
                    int percent = (int) (count * 100L / expectedSize);
                    if (percent >= lastPercent + 2 || percent == 100) {
                        notifyListeners("updateProgress", new JSObject().put("percent", percent));
                        lastPercent = percent;
                    }
                }
            }
            byte[] declared = new byte[32];
            for (int i = 0; i < declared.length; i++) declared[i] = (byte) Integer.parseInt(expectedSha.substring(i * 2, i * 2 + 2), 16);
            if (count < expectedSize) throw new UpdateFailure("UPDATE_NETWORK", "APK transfer ended before all bytes arrived");
            if (!MessageDigest.isEqual(declared, digest.digest())) throw new UpdateFailure("UPDATE_INTEGRITY", "APK hash mismatch");
        } finally { connection.disconnect(); }
    }

    private HttpURLConnection connect(String address, String accept) throws IOException {
        URL url = new URL(address);
        for (int i = 0; i <= 5; i++) {
            String host = url.getHost();
            if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null || (url.getPort() != -1 && url.getPort() != 443)
                || !(host.equals("github.com") || host.equals("api.github.com") || host.equals("release-assets.githubusercontent.com")
                || host.equals("objects.githubusercontent.com") || host.equals("github-releases.githubusercontent.com"))) {
                throw new IOException("Unexpected download origin");
            }
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(15000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("Accept", accept);
            connection.setRequestProperty("User-Agent", "ZolFPL-Android/1.0");
            int status;
            try { status = connection.getResponseCode(); } catch (IOException e) { connection.disconnect(); throw e; }
            if (status != 301 && status != 302 && status != 303 && status != 307 && status != 308) return connection;
            String location = connection.getHeaderField("Location");
            connection.disconnect();
            if (location == null) throw new IOException("Invalid redirect");
            url = new URL(url, location);
        }
        throw new IOException("Too many redirects");
    }

    private static String fingerprint(Signature sig) throws Exception {
        byte[] bytes = MessageDigest.getInstance("SHA-256").digest(sig.toByteArray());
        StringBuilder hex = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) hex.append(Character.forDigit((value >> 4) & 15, 16)).append(Character.forDigit(value & 15, 16));
        return hex.toString();
    }

    private int versionCode(String name) {
        if (!VERSION.matcher(name).matches()) return -1;
        String[] parts = name.split("\\.");
        long value = Long.parseLong(parts[0]) * 1_000_000 + Long.parseLong(parts[1]) * 1000 + Long.parseLong(parts[2]);
        return value > 2_100_000_000L ? -1 : (int) value;
    }

    @SuppressWarnings("deprecation")
    private long packageVersion(PackageInfo info) { return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode; }

    @SuppressWarnings("deprecation")
    private Set<Signature> signers(PackageInfo info) {
        Signature[] signatures = Build.VERSION.SDK_INT >= 28 && info.signingInfo != null
            ? info.signingInfo.getApkContentsSigners() : info.signatures;
        return signatures == null ? new HashSet<>() : new HashSet<>(Arrays.asList(signatures));
    }

    @PluginMethod
    public void readWorkspace(PluginCall call) {
        IO.execute(() -> {
            try {
                JSONObject record = DeviceWorkspace.read(getContext());
                call.resolve(record == null ? new JSObject() : new JSObject().put("record", record));
            } catch (Exception e) { call.reject("Could not open the device workspace", "WORKSPACE_FAILED"); }
        });
    }

    @PluginMethod
    public void writeWorkspace(PluginCall call) {
        String value = call.getString("value"), previous = call.getString("previous");
        IO.execute(() -> {
            try { call.resolve(new JSObject().put("revision", DeviceWorkspace.write(getContext(), value, previous))); }
            catch (DeviceWorkspace.Conflict e) { call.reject("Device workspace changed in another session", "WORKSPACE_CONFLICT"); }
            catch (Exception e) { call.reject("Could not save the device workspace", "WORKSPACE_FAILED"); }
        });
    }

    private SharedPreferences vault() { return getContext().getSharedPreferences("zolfpl-vault", Context.MODE_PRIVATE); }
    private SecretKey getVaultKey(boolean create) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(KEY_ALIAS)) return (SecretKey) store.getKey(KEY_ALIAS, null);
        if (!create) throw new IOException("Keystore key not found");
        KeyGenerator keygen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        keygen.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).setRandomizedEncryptionRequired(true).build());
        return keygen.generateKey();
    }
    private byte[] vaultAad() { return (getContext().getPackageName() + ":vault:v1").getBytes(StandardCharsets.UTF_8); }

    @PluginMethod
    public void storeVaultKey(PluginCall call) {
        String value = call.getString("key", "");
        if (!RECOVERY_KEY.matcher(value).matches()) { call.reject("Invalid vault key", "INVALID_VAULT_KEY"); return; }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, getVaultKey(true));
            cipher.updateAAD(vaultAad());
            String ciphertext = Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
            String nonce = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP);
            if (!vault().edit().putString("ciphertext", ciphertext).putString("nonce", nonce).commit()) throw new IOException("Vault storage failed");
            call.resolve();
        } catch (Exception e) { call.reject("Could not secure the vault key", "VAULT_FAILED"); }
    }

    @PluginMethod
    public void readVaultKey(PluginCall call) {
        try {
            String value = vault().getString("ciphertext", null), nonce = vault().getString("nonce", null);
            if (value == null || nonce == null) { call.resolve(new JSObject()); return; }
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, getVaultKey(false), new GCMParameterSpec(128, Base64.decode(nonce, Base64.NO_WRAP)));
            cipher.updateAAD(vaultAad());
            call.resolve(new JSObject().put("key", new String(cipher.doFinal(Base64.decode(value, Base64.NO_WRAP)), StandardCharsets.UTF_8)));
        } catch (Exception e) { call.reject("Could not open the vault key", "VAULT_FAILED"); }
    }

    @PluginMethod
    public void forgetVaultKey(PluginCall call) {
        try {
            if (!vault().edit().clear().commit()) throw new IOException("Vault storage failed");
            KeyStore store = KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            store.deleteEntry(KEY_ALIAS);
            call.resolve();
        } catch (Exception e) { call.reject("Could not forget the vault key", "VAULT_FAILED"); }
    }
}
