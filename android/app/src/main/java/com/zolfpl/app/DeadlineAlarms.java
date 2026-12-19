package com.zolfpl.app;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.text.DateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.Iterator;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

final class DeadlineAlarms {
    static final String FIRE = "com.zolfpl.app.DEADLINE_FIRE";
    private static final String CHANNEL = "zolfpl-deadline-v1";
    private static final int FIRST = 27800;
    private static final int[] OFFSETS = {1440, 180, 30};

    private static SharedPreferences prefs(Context context) { return context.getSharedPreferences("zolfpl-deadlines-v2", Context.MODE_PRIVATE); }
    private static JSONObject object(String text) {
        try { return new JSONObject(text); } catch (Exception invalid) { return new JSONObject(); }
    }
    static boolean enabled(Context context) { return object(prefs(context).getString("settings", "{}")).optBoolean("enabled"); }
    static boolean canNotify(Context context) { return NotificationManagerCompat.from(context).areNotificationsEnabled(); }
    static boolean exact(Context context) {
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        return manager != null && (Build.VERSION.SDK_INT < 31 || manager.canScheduleExactAlarms());
    }

    static synchronized void configure(Context context, JSONObject requested) throws Exception {
        String lang = "ar".equals(requested.optString("lang")) ? "ar" : "en";
        JSONArray offsets = requested.optJSONArray("offsets");
        JSONArray validated = new JSONArray();
        for (int offset : OFFSETS) if (contains(offsets, offset)) validated.put(offset);
        int plan = requested.optInt("plan", 0);
        if (plan != 30 && plan != 60 && plan != 180) plan = 0;
        JSONObject settings = new JSONObject().put("enabled", requested.optBoolean("enabled"))
            .put("lang", lang).put("offsets", validated).put("plan", plan);
        if (!prefs(context).edit().putString("settings", settings.toString()).commit()) throw new IllegalStateException("Could not persist reminders");
        updateRounds(context, requested.optJSONArray("events"), requested.optLong("captured"));
        reconcile(context);
        DeadlineRefreshWorker.configure(context, settings.optBoolean("enabled"));
    }
    static synchronized void updateRounds(Context context, JSONArray rounds, long captured) throws Exception {
        SharedPreferences storage = prefs(context);
        long now = System.currentTimeMillis();
        if (rounds == null || rounds.length() == 0 || captured <= 0 || captured > now + 120_000
            || captured < storage.getLong("captured", 0)) return;
        JSONArray filtered = new JSONArray();
        for (int i = 0; i < Math.min(38, rounds.length()); i++) {
            JSONObject round = rounds.optJSONObject(i);
            if (round == null) continue;
            int id = round.optInt("id"); long deadline = round.optLong("deadline");
            if (id >= 1 && id <= 38 && deadline > 0 && deadline < now + 370L * 86400_000) {
                filtered.put(new JSONObject().put("id", id).put("deadline", deadline));
            }
        }
        if (filtered.length() == 0) return;
        if (!storage.edit().putString("rounds", filtered.toString()).putLong("captured", captured).commit()) throw new IllegalStateException("Could not persist deadline data");
    }
    static synchronized void reconcile(Context context) throws Exception {
        SharedPreferences storage = prefs(context);
        JSONObject settings = object(storage.getString("settings", "{}"));
        JSONObject previous = object(storage.getString("alarms", "{}"));
        JSONObject next = new JSONObject();
        long now = System.currentTimeMillis();
        if (settings.optBoolean("enabled") && canNotify(context)) {
            JSONArray all = new JSONArray(storage.getString("rounds", "[]"));
            ArrayList<JSONObject> future = new ArrayList<>();
            for (int i = 0; i < all.length(); i++) if (all.getJSONObject(i).optLong("deadline") > now) future.add(all.getJSONObject(i));
            Collections.sort(future, (a, b) -> Long.compare(a.optLong("deadline"), b.optLong("deadline")));
            for (int i = 0; i < Math.min(4, future.size()); i++) {
                JSONObject round = future.get(i);
                int planLead = i == 0 ? settings.optInt("plan") : 0;
                for (int j = 0; j < OFFSETS.length; j++) {
                    if (contains(settings.optJSONArray("offsets"), OFFSETS[j]) && OFFSETS[j] != planLead) add(next, round, j, OFFSETS[j], now, storage, previous);
                }
                if (planLead > 0) add(next, round, 4, planLead, now, storage, previous);
            }
        }
        if (!storage.edit().putString("alarms", next.toString()).commit()) throw new IllegalStateException("Could not persist scheduled alarms");
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        if (manager == null) return;
        Iterator<String> old = previous.keys();
        while (old.hasNext()) {
            String key = old.next();
            if (!next.has(key)) manager.cancel(alarmIntent(context, Integer.parseInt(key), 0));
        }
        Iterator<String> scheduled = next.keys();
        while (scheduled.hasNext()) {
            String key = scheduled.next();
            long fire = next.getJSONObject(key).getLong("fire");
            PendingIntent intent = alarmIntent(context, Integer.parseInt(key), fire);
            long wake = Math.max(fire, now + 1000);
            if (exact(context)) {
                try { manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, wake, intent); continue; }
                catch (SecurityException revoked) { /* permission can change while the app is scheduling */ }
            }
            manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, wake, intent);
        }
    }
    private static boolean contains(JSONArray offsets, int value) {
        if (offsets == null) return false;
        for (int j = 0; j < offsets.length(); j++) if (offsets.optInt(j) == value) return true;
        return false;
    }
    private static void add(JSONObject map, JSONObject round, int slot, int offset, long now, SharedPreferences storage, JSONObject previous) throws Exception {
        int id = round.getInt("id"), key = FIRST + id * 10 + slot;
        long deadline = round.getLong("deadline"), fire = deadline - offset * 60_000L;
        JSONObject existing = previous.optJSONObject(Integer.toString(key));
        // A pending inexact alarm may be delayed by Doze. A refresh must not discard it immediately.
        boolean recentPending = existing != null && existing.optLong("fire") == fire && now - fire < 30 * 60_000;
        if ((fire <= now && !recentPending) || storage.getLong("fired-" + key, 0) == fire) return;
        map.put(Integer.toString(key), new JSONObject().put("round", id).put("fire", fire).put("deadline", deadline).put("plan", slot == 4));
    }
    private static PendingIntent alarmIntent(Context context, int id, long fire) {
        Intent intent = new Intent(context, DeadlineReceiver.class).setAction(FIRE).putExtra("id", id).putExtra("fire", fire);
        return PendingIntent.getBroadcast(context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    static synchronized void deliver(Context context, Intent intent) {
        int id = intent.getIntExtra("id", 0);
        long fire = intent.getLongExtra("fire", 0), now = System.currentTimeMillis();
        SharedPreferences storage = prefs(context);
        JSONObject alarm = object(storage.getString("alarms", "{}")).optJSONObject(Integer.toString(id));
        if (!enabled(context) || !canNotify(context) || alarm == null || alarm.optLong("fire") != fire
            || storage.getLong("fired-" + id, 0) == fire || now + 2000 < fire || now >= alarm.optLong("deadline")) return;
        boolean ar = "ar".equals(object(storage.getString("settings", "{}")).optString("lang"));
        String title = alarm.optBoolean("plan") ? (ar ? "يا زول، راجع خطة الجولة" : "Review your gameweek plan")
            : (ar ? "يا زول، الديدلاين قرّب!" : "Deadline approaching!");
        DateFormat formatter = DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT, ar ? new Locale("ar", "EG") : Locale.UK);
        String time = formatter.format(new Date(alarm.optLong("deadline")));
        String body = (ar ? "ديدلاين الجولة " : "Gameweek ") + alarm.optInt("round") + (ar ? " · " : " deadline · ") + time;
        Intent app = new Intent(context, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open = PendingIntent.getActivity(context, id, app, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(new NotificationChannel(CHANNEL, "ZolFPL · Deadlines", NotificationManager.IMPORTANCE_HIGH));
        try {
            manager.notify(id, new NotificationCompat.Builder(context, CHANNEL).setSmallIcon(R.drawable.ic_stat_zolfpl)
                .setContentTitle(title).setContentText(body).setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setAutoCancel(true).setPriority(NotificationCompat.PRIORITY_HIGH).setContentIntent(open).build());
            storage.edit().putLong("fired-" + id, fire).apply();
        } catch (SecurityException revoked) { /* notifications cannot be posted after permission is revoked */ }
    }
}
