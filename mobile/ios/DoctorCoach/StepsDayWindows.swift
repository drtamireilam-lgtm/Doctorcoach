import Foundation

// Calendar-only policy, deliberately independent of HealthKit. Work with
// Gregorian date labels in UTC to avoid carrying a midnight gap's 01:00
// into every neighbouring day. Never emit an interval for a skipped label.
enum StepsDayWindows {
    enum Failure: Error { case invalidCalendar }
    struct Window {
        let start: Date
        let end: Date
    }

    static func recent(now: Date, zone: TimeZone) throws -> [Window] {
        var local = Calendar(identifier: .gregorian)
        local.timeZone = zone
        var labels = Calendar(identifier: .gregorian)
        labels.timeZone = TimeZone(secondsFromGMT: 0)!
        let fields: Set<Calendar.Component> = [.year, .month, .day]
        guard let today = labels.date(from: local.dateComponents(fields, from: now)) else {
            throw Failure.invalidCalendar
        }

        func beginning(_ label: Date) -> Date? {
            var noon = labels.dateComponents(fields, from: label)
            noon.hour = 12
            // Noon is only a seed for startOfDay; if the label was skipped,
            // Foundation may normalize it to a different civil date.
            guard let seed = local.date(from: noon),
                  local.dateComponents(fields, from: seed) == labels.dateComponents(fields, from: label) else {
                return nil
            }
            return local.startOfDay(for: seed)
        }

        var result: [Window] = []
        for offset in -6...0 {
            guard let label = labels.date(byAdding: .day, value: offset, to: today),
                  let following = labels.date(byAdding: .day, value: 1, to: label),
                  let afterFollowing = labels.date(byAdding: .day, value: 2, to: label) else {
                throw Failure.invalidCalendar
            }
            guard let start = beginning(label) else { continue }
            guard let end = beginning(following) ?? beginning(afterFollowing),
                  start < end, start <= now else {
                throw Failure.invalidCalendar
            }
            result.append(Window(start: start, end: end))
        }
        guard !result.isEmpty, let last = result.last, last.start <= now, now < last.end else {
            throw Failure.invalidCalendar
        }
        return result
    }
}
