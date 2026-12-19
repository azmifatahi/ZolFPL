package com.zolfpl.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

public final class DeadlineReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        try {
            if (DeadlineAlarms.FIRE.equals(intent.getAction())) DeadlineAlarms.deliver(context, intent);
            else DeadlineAlarms.reconcile(context, true);
        } catch (Exception error) { Log.w("ZolFPL", "Deadline reschedule unavailable", error); }
    }
}
