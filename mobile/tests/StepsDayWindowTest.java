package com.doctorcoach.mobile;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

public final class StepsDayWindowTest {
    private static int assertions;
    private static void check(boolean condition) {
        assertions++;
        if (!condition) throw new AssertionError("civil day assertion " + assertions);
    }
    private static void expect(String zone, String label, String start, String end) {
        var w = StepsDayWindow.forDate(LocalDate.parse(label), ZoneId.of(zone));
        check(w != null);
        check(w.start.equals(Instant.parse(start)));
        check(w.end.equals(Instant.parse(end)));
    }
    public static void main(String[] args) {
        expect("America/Santiago", "2025-09-06", "2025-09-06T04:00:00Z", "2025-09-07T04:00:00Z");
        expect("America/Santiago", "2025-09-07", "2025-09-07T04:00:00Z", "2025-09-08T03:00:00Z");
        expect("America/Santiago", "2025-09-08", "2025-09-08T03:00:00Z", "2025-09-09T03:00:00Z");
        expect("America/Havana", "2025-11-02", "2025-11-02T04:00:00Z", "2025-11-03T05:00:00Z");
        expect("Pacific/Apia", "2011-12-29", "2011-12-29T10:00:00Z", "2011-12-30T10:00:00Z");
        check(StepsDayWindow.forDate(LocalDate.parse("2011-12-30"), ZoneId.of("Pacific/Apia")) == null);
        expect("Pacific/Apia", "2011-12-31", "2011-12-30T10:00:00Z", "2011-12-31T10:00:00Z");
        expect("Asia/Jerusalem", "2026-03-27", "2026-03-26T22:00:00Z", "2026-03-27T21:00:00Z");
        expect("Asia/Jerusalem", "2026-10-25", "2026-10-24T21:00:00Z", "2026-10-25T22:00:00Z");
        System.out.println("Synthetic JVM civil day windows: " + assertions + " assertions passed");
    }
}
