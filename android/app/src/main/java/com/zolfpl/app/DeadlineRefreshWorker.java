package com.zolfpl.app;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.text.SimpleDateFormat;
import java.util.TimeZone;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/** Keeps only public deadlines fresh in the background. Does not run the assistant. */
public final class DeadlineRefreshWorker extends Worker {
    private static final String NAME = "zolfpl-deadline-refresh-v1";
    public DeadlineRefreshWorker(@NonNull Context context, @NonNull WorkerParameters params) { super(context, params); }
    static void configure(Context context, boolean enabled) {
        WorkManager manager = WorkManager.getInstance(context);
        if (!enabled) { manager.cancelUniqueWork(NAME); return; }
        PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(DeadlineRefreshWorker.class, 3, TimeUnit.HOURS)
            .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setInitialDelay(30, TimeUnit.MINUTES).setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.MINUTES).build();
        manager.enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, request);
    }
    @NonNull @Override public Result doWork() {
        Context context = getApplicationContext();
        if (!DeadlineAlarms.enabled(context) || !DeadlineAlarms.canNotify(context)) return Result.success();
        try {
            PublicFpl.DeadlineSnapshot snapshot = PublicFpl.deadlines();
            SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
            format.setLenient(false); format.setTimeZone(TimeZone.getTimeZone("UTC"));
            JSONArray parsed = new JSONArray();
            for (int i = 0; i < snapshot.events.length(); i++) {
                JSONObject event = snapshot.events.optJSONObject(i);
                if (event == null || event.optBoolean("finished")) continue;
                try {
                    long deadline = format.parse(event.getString("deadline_time")).getTime();
                    parsed.put(new JSONObject().put("id", event.getInt("id")).put("deadline", deadline));
                } catch (Exception invalid) { /* ignore timings the provider did not publish */ }
            }
            if (isStopped() || !DeadlineAlarms.enabled(context)) return Result.success();
            DeadlineAlarms.updateRounds(context, parsed, snapshot.updated);
            DeadlineAlarms.reconcile(context, false);
            return Result.success();
        } catch (PublicFpl.Failure e) {
            return (e.retryMs > 30 * 60_000 || e.status == 403 || e.status == 429 || getRunAttemptCount() > 0) ? Result.success() : Result.retry();
        } catch (Exception e) { return getRunAttemptCount() > 0 ? Result.success() : Result.retry(); }
    }
}
