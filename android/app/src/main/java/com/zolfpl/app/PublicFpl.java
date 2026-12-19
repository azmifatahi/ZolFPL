package com.zolfpl.app;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import okhttp3.CookieJar;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

/** Fixed, unauthenticated routes only. Custom Tabs owns any official sign-in. */
final class PublicFpl {
    private static final String BASE = "https://fantasy.premierleague.com/api/";
    private static final int MAX_JSON = 3_800_000;
    private static final OkHttpClient CLIENT = new OkHttpClient.Builder()
        .cookieJar(CookieJar.NO_COOKIES).followRedirects(false).followSslRedirects(false)
        .retryOnConnectionFailure(false).connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(6, TimeUnit.SECONDS).callTimeout(8, TimeUnit.SECONDS).build();
    private static volatile long retryAt;
    private static final Cached<JSONObject> bootstrap = new Cached<>(120_000);
    private static final Cached<JSONArray> fixtures = new Cached<>(60_000);

    static final class Failure extends IOException {
        final int status;
        final long retryMs;
        Failure(int status, long retryMs) { super("FPL HTTP " + status); this.status = status; this.retryMs = retryMs; }
    }
    private static final class Cached<T> {
        final long ttl;
        T value;
        long captured;
        Cached(long ttl) { this.ttl = ttl; }
        synchronized long stamp() { return captured; }
        synchronized T get(String path, Class<T> type) throws Exception {
            long now = System.currentTimeMillis();
            if (value != null && captured <= now && now - captured < ttl) return value;
            Object answer = getJson(path);
            if (!type.isInstance(answer)) throw new IOException("Unexpected FPL response");
            T loaded = type.cast(answer);
            if (loaded instanceof JSONObject && (((JSONObject) loaded).optJSONArray("events") == null
                || ((JSONObject) loaded).optJSONArray("elements") == null || ((JSONObject) loaded).optJSONArray("teams") == null)) {
                throw new IOException("Incomplete FPL bootstrap");
            }
            value = loaded;
            captured = System.currentTimeMillis();
            return loaded;
        }
    }

    static final class DeadlineSnapshot {
        final JSONArray events;
        final long updated;
        DeadlineSnapshot(JSONArray events, long updated) { this.events = events; this.updated = updated; }
    }
    static DeadlineSnapshot deadlines() throws Exception {
        synchronized (bootstrap) {
            return new DeadlineSnapshot(bootstrap().getJSONArray("events"), bootstrap.stamp());
        }
    }
    private static JSONObject bootstrap() throws Exception { return bootstrap.get("bootstrap-static/", JSONObject.class); }
    static JSONObject snapshot() throws Exception {
        JSONObject base = bootstrap();
        JSONArray games = fixtures.get("fixtures/", JSONArray.class);
        return new JSONObject().put("events", base.getJSONArray("events")).put("teams", base.getJSONArray("teams"))
            .put("elements", base.getJSONArray("elements")).put("fixtures", games)
            .put("updated", Math.min(bootstrap.stamp(), fixtures.stamp())).put("stale", false).put("source", "official");
    }
    static JSONObject picks(int entry, int round) throws Exception {
        if (entry < 1 || entry > 99_999_999 || round < 1 || round > 38) throw new Failure(400, 0);
        JSONObject root = (JSONObject) getJson("entry/" + entry + "/event/" + round + "/picks/");
        JSONArray original = root.getJSONArray("picks");
        if (original.length() > 15) throw new IOException("Invalid public picks count");
        JSONArray picks = new JSONArray();
        for (int i = 0; i < original.length(); i++) {
            JSONObject src = original.getJSONObject(i);
            picks.put(new JSONObject().put("element", src.getInt("element")).put("position", src.getInt("position"))
                .put("captain", src.optBoolean("is_captain")).put("vice", src.optBoolean("is_vice_captain")));
        }
        JSONObject history = root.optJSONObject("entry_history");
        Object bank = history == null ? null : history.opt("bank");
        return new JSONObject().put("picks", picks).put("bank", bank instanceof Number ? bank : JSONObject.NULL);
    }
    private static Object getJson(String path) throws Exception {
        long remaining = retryAt - System.currentTimeMillis();
        if (remaining > 0) throw new Failure(429, remaining);
        Request request = new Request.Builder().url(BASE + path).header("Accept", "application/json")
            .header("User-Agent", "ZolFPL-Android (public read-only FPL data)").get().build();
        try (Response response = CLIENT.newCall(request).execute()) {
            if (!response.isSuccessful()) {
                long wait = retryMillis(response.header("Retry-After"));
                if (response.code() == 429 || response.code() == 403) wait = Math.max(300_000, wait);
                if (wait > 0) retryAt = System.currentTimeMillis() + wait;
                throw new Failure(response.code(), wait);
            }
            ResponseBody body = response.body();
            if (body == null || body.contentLength() > MAX_JSON) throw new IOException("FPL payload exceeds bounds");
            try (InputStream in = body.byteStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                for (int bytes; (bytes = in.read(buffer)) != -1;) {
                    if (out.size() + bytes > MAX_JSON) throw new IOException("FPL payload exceeds bounds");
                    out.write(buffer, 0, bytes);
                }
                return new JSONTokener(new String(out.toByteArray(), StandardCharsets.UTF_8)).nextValue();
            }
        }
    }
    private static long retryMillis(String header) {
        if (header == null) return 0;
        try { return Math.max(0, Math.min(86400, Long.parseLong(header.trim()))) * 1000; }
        catch (NumberFormatException ignored) {
            java.text.SimpleDateFormat format = new java.text.SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss zzz", java.util.Locale.US);
            try { return Math.max(0, Math.min(86400_000, format.parse(header).getTime() - System.currentTimeMillis())); }
            catch (Exception invalid) { return 0; }
        }
    }
}
