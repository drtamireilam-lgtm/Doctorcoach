import Foundation

@main
struct StepsDayWindowsTest {
    static func main() throws {
        let iso = ISO8601DateFormatter()
        func instant(_ value: String) -> Date {
            guard let date = iso.date(from: value) else { fatalError("fixture date") }
            return date
        }
        var assertions = 0
        func check(_ condition: Bool) {
            assertions += 1
            precondition(condition, "civil day assertion \(assertions)")
        }
        func windows(_ zone: String, _ now: String) throws -> [StepsDayWindows.Window] {
            try StepsDayWindows.recent(now: instant(now), zone: TimeZone(identifier: zone)!)
        }
        func expect(_ days: [StepsDayWindows.Window], _ start: String, _ end: String) {
            let first = instant(start), last = instant(end)
            check(days.filter { $0.start == first && $0.end == last }.count == 1)
        }
        let gap = try windows("America/Santiago", "2025-09-10T12:00:00Z")
        check(gap.count == 7)
        expect(gap, "2025-09-06T04:00:00Z", "2025-09-07T04:00:00Z")
        expect(gap, "2025-09-07T04:00:00Z", "2025-09-08T03:00:00Z")
        expect(gap, "2025-09-08T03:00:00Z", "2025-09-09T03:00:00Z")
        let atGap = try windows("America/Santiago", "2025-09-07T04:00:00Z")
        check(atGap.count == 7)
        check(atGap.last!.start == instant("2025-09-07T04:00:00Z"))
        let fold = try windows("America/Havana", "2025-11-03T12:00:00Z")
        expect(fold, "2025-11-02T04:00:00Z", "2025-11-03T05:00:00Z")
        let skipped = try windows("Pacific/Apia", "2011-12-31T12:00:00Z")
        check(skipped.count == 6)
        expect(skipped, "2011-12-29T10:00:00Z", "2011-12-30T10:00:00Z")
        expect(skipped, "2011-12-30T10:00:00Z", "2011-12-31T10:00:00Z")
        check(Set(skipped.map { $0.start }).count == skipped.count)
        check(skipped.allSatisfy { $0.start < $0.end })
        expect(try windows("Asia/Jerusalem", "2026-03-28T12:00:00Z"), "2026-03-26T22:00:00Z", "2026-03-27T21:00:00Z")
        expect(try windows("Asia/Jerusalem", "2026-10-26T12:00:00Z"), "2026-10-24T21:00:00Z", "2026-10-25T22:00:00Z")
        print("Synthetic Swift civil day windows: \(assertions) assertions passed")
    }
}
