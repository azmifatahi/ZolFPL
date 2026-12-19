package com.zolfpl.app;

import static org.junit.Assert.*;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.junit.Test;

public final class DeadlineScheduleTest {
    private static final long MIN = 60_000L, NOW = 1_800_000_000_000L, END = NOW + 1500 * MIN;
    private static final Set<Integer> OFFSETS = new HashSet<>(Arrays.asList(1440, 180, 30));
    private static List<DeadlineSchedule.Alarm> one(long deadline, int plan) {
        return DeadlineSchedule.upcoming(Arrays.asList(new DeadlineSchedule.Round(19, deadline)), OFFSETS, plan, NOW);
    }
    @Test public void schedulesRequiredOffsetsAndDeduplicatesPlanAlert() {
        List<DeadlineSchedule.Alarm> alarms = one(END, 180);
        assertEquals(3, alarms.size());
        assertEquals(END - 1440 * MIN, alarms.get(0).fire);
        assertEquals(END - 180 * MIN, alarms.get(1).fire);
        assertEquals(END - 30 * MIN, alarms.get(2).fire);
        assertTrue(alarms.get(1).plan);
        assertEquals(alarms.get(1).id, one(END, 0).get(1).id);
        assertEquals(4, one(END, 60).size());
    }
    @Test public void supersededAndAlreadyDeliveredAlarmsCannotFire() {
        DeadlineSchedule.Alarm old = one(END, 0).get(2);
        DeadlineSchedule.Alarm updated = one(END + 12 * MIN, 0).get(2);
        assertEquals(old.id, updated.id);
        assertEquals(old.fire + 12 * MIN, updated.fire);
        assertFalse(DeadlineSchedule.due(old.fire, old.fire, updated.fire, updated.round.deadline, 0));
        assertTrue(DeadlineSchedule.due(updated.fire, updated.fire, updated.fire, updated.round.deadline, 0));
        assertFalse(DeadlineSchedule.due(updated.fire, updated.fire, updated.fire, updated.round.deadline, updated.fire));
    }
    @Test public void pendingInexactAlarmSurvivesRefreshButNotPastGraceOrDeadline() {
        DeadlineSchedule.Alarm a = one(END, 0).get(0);
        assertTrue(DeadlineSchedule.keep(a, a.fire + 2 * MIN, a.fire, 0));
        assertFalse(DeadlineSchedule.keep(a, a.fire + 2 * MIN, 0, 0));
        assertFalse(DeadlineSchedule.keep(a, a.fire + 2 * MIN, a.fire, a.fire));
        assertFalse(DeadlineSchedule.keep(a, a.fire + 35 * MIN, a.fire, 0));
        assertFalse(DeadlineSchedule.due(END, a.fire, a.fire, END, 0));
    }
}
