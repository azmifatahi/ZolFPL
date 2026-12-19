package com.zolfpl.app;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Plans alarms in UTC epoch milliseconds. The receiver renders the deadline in device time. */
final class DeadlineSchedule {
    static final int FIRST = 27800;
    static final int[] OFFSETS = {1440, 180, 30};
    static final long MAX_DELAY = 30 * 60_000L;

    static final class Round {
        final int id;
        final long deadline;
        Round(int id, long deadline) { this.id = id; this.deadline = deadline; }
    }
    static final class Alarm {
        final int id;
        final Round round;
        final long fire;
        final boolean plan;
        Alarm(Round round, int slot, int offset, boolean plan) {
            this.id = FIRST + round.id * 10 + slot;
            this.round = round;
            this.fire = round.deadline - offset * 60_000L;
            this.plan = plan;
        }
    }
    static List<Alarm> upcoming(List<Round> rounds, Set<Integer> offsets, int plan, long now) {
        List<Round> future = new ArrayList<>(rounds);
        Collections.sort(future, (a, b) -> Long.compare(a.deadline, b.deadline));
        List<Alarm> alarms = new ArrayList<>();
        Set<Integer> seen = new HashSet<>();
        for (Round round : future) {
            if (round.deadline <= now || !seen.add(round.id)) continue;
            int lead = seen.size() == 1 ? plan : 0;
            for (int j = 0; j < OFFSETS.length; j++) {
                int offset = OFFSETS[j];
                if (offsets.contains(offset) || lead == offset) alarms.add(new Alarm(round, j, offset, lead == offset));
            }
            if (lead == 60) alarms.add(new Alarm(round, 3, lead, true));
            if (seen.size() >= 4) break;
        }
        return alarms;
    }
    static boolean keep(Alarm alarm, long now, long pendingFire, long deliveredFire) {
        return deliveredFire != alarm.fire && (alarm.fire > now || (pendingFire == alarm.fire && now - alarm.fire <= MAX_DELAY));
    }
    static boolean due(long now, long requestedFire, long persistedFire, long deadline, long deliveredFire) {
        return requestedFire > 0 && requestedFire == persistedFire && requestedFire != deliveredFire
            && now + 2000 >= requestedFire && now - requestedFire <= MAX_DELAY && now < deadline;
    }
}
