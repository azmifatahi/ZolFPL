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
import java.util.HashSet;
import java.util.Set;
import java.util.Date;
import java.util.Iterator;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

final class DeadlineAlarms {
    static final String FIRE = "com.zolfpl.app.DEADLINE_FIRE";
    private static final String CHANNEL = "zolfpl-deadline-v1";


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
        for (int offset : DeadlineSchedule.OFFSETS) if (contains(offsets, offset)) validated.put(offset);
        int plan = requested.optInt("plan", 0);
        if (plan != 30 && plan != 60 && plan != 180) plan = 0;
        JSONObject settings = new JSONObject().put("enabled", requested.optBoolean("enabled"))
            .put("lang", lang).put("offsets", validated).put("plan", plan);
        if (!prefs(context).edit().putString("settings", settings.toString()).commit()) throw new IllegalStateException("Could not persist reminders");
        updateRounds(context, requested.optJSONArray("events"), requested.optLong("captured"));
        reconcile(context, false);
        DeadlineRefreshWorker.configure(context, settings.optBoolean("enabled"));
    }
    static synchronized void updateRounds(Context context, JSONArray rounds, long captured) throws Exception {
        SharedPreferences storage = prefs(context);
        long now = System.currentTimeMillis();
        long previous = storage.getLong("captured", 0);
        if (rounds == null || captured <= 0 || captured > now + 120_000
            || (previous <= now + 120_000 && captured < previous)) return;
        JSONArray filtered = new JSONArray();
        for (int i = 0; i < Math.min(38, rounds.length()); i++) {
            JSONObject round = rounds.optJSONObject(i);
            if (round == null) continue;
            int id = round.optInt("id"); long deadline = round.optLong("deadline");
            if (id >= 1 && id <= 38 && deadline > 0 && deadline < now + 370L * 86400_000) {
                filtered.put(new JSONObject().put("id", id).put("deadline", deadline));
            }
        }
        if (filtered.length() == 0 && rounds.length() != 0) return;
        if (!storage.edit().putString("rounds", filtered.toString()).putLong("captured", captured).commit()) throw new IllegalStateException("Could not persist deadline data");
    }
    static synchronized void reconcile(Context context, boolean force) throws Exception {
        SharedPreferences storage = prefs(context);
        JSONObject settings = object(storage.getString("settings", "{}"));
        JSONObject previous = object(storage.getString("alarms", "{}"));
        JSONObject next = new JSONObject();
        long now = System.currentTimeMillis();
        if (settings.optBoolean("enabled") && canNotify(context)) {
            JSONArray all = new JSONArray(storage.getString("rounds", "[]"));
            ArrayList<DeadlineSchedule.Round> rounds = new ArrayList<>();
            for (int i = 0; i < all.length(); i++) {
                JSONObject round = all.getJSONObject(i);
                rounds.add(new DeadlineSchedule.Round(round.getInt("id"), round.getLong("deadline")));
            }
            Set<Integer> offsets = new HashSet<>();
            for (int offset : DeadlineSchedule.OFFSETS) if (contains(settings.optJSONArray("offsets"), offset)) offsets.add(offset);
            for (DeadlineSchedule.Alarm alarm : DeadlineSchedule.upcoming(rounds, offsets, settings.optInt("plan"), now)) {
                String key = Integer.toString(alarm.id);
                JSONObject old = previous.optJSONObject(key);
                if (!DeadlineSchedule.keep(alarm, now, old == null ? 0 : old.optLong("fire"), storage.getLong("fired-" + key, 0))) continue;
                next.put(key, new JSONObject().put("round", alarm.round.id).put("fire", alarm.fire)
                    .put("deadline", alarm.round.deadline).put("plan", alarm.plan));
            }
        }
        boolean exact = exact(context);
        boolean rearm = force || exact != storage.getBoolean("exact", false);
        if (!storage.edit().putString("alarms", next.toString()).putBoolean("exact", exact).commit()) {
            throw new IllegalStateException("Could not persist scheduled alarms");
        }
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
            JSONObject previousAlarm = previous.optJSONObject(key);
            if (!rearm && previousAlarm != null && previousAlarm.optLong("fire") == fire) continue;
            PendingIntent intent = alarmIntent(context, Integer.parseInt(key), fire);
            long wake = Math.max(fire, now + 1000);
            if (exact) {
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
    private static PendingIntent alarmIntent(Context context, int id, long fire) {
        Intent intent = new Intent(context, DeadlineReceiver.class).setAction(FIRE).putExtra("id", id).putExtra("fire", fire);
        return PendingIntent.getBroadcast(context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    static synchronized void deliver(Context context, Intent intent) {
        int id = intent.getIntExtra("id", 0);
        long fire = intent.getLongExtra("fire", 0), now = System.currentTimeMillis();
        SharedPreferences storage = prefs(context);
        JSONObject alarm = object(storage.getString("alarms", "{}")).optJSONObject(Integer.toString(id));
        if (!enabled(context) || !canNotify(context) || alarm == null || !DeadlineSchedule.due(now, fire,
            alarm.optLong("fire"), alarm.optLong("deadline"), storage.getLong("fired-" + id, 0))) return;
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
            storage.edit().putLong("fired-" + id, fire).commit();
        } catch (SecurityException revoked) { /* notifications cannot be posted after permission is revoked */ }
    }
}
