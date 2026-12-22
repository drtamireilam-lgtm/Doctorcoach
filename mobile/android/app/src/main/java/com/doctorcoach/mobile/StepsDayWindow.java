package com.doctorcoach.mobile;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

/** Calendar policy shared by the real native reader and host JVM tests. */
final class StepsDayWindow {
    final Instant start;
    final Instant end;

    private StepsDayWindow(Instant start, Instant end) {
        this.start = start;
        this.end = end;
    }

    static StepsDayWindow forDate(LocalDate day, ZoneId zone) {
        // atStartOfDay chooses the earliest valid instant (midnight can
        // be skipped). A whole missing civil label normalizes to tomorrow,
        // which must not produce a duplicate or a synthetic zero.
        var beginning = day.atStartOfDay(zone);
        if (!beginning.toLocalDate().equals(day)) return null;
        var start = beginning.toInstant();
        var end = day.plusDays(1).atStartOfDay(zone).toInstant();
        if (!start.isBefore(end)) throw new IllegalStateException("Invalid civil day");
        return new StepsDayWindow(start, end);
    }
}
