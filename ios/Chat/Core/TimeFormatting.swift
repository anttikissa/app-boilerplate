// Parse ISO 8601 UTC timestamps and format dates according to the user's 12/24-hour preference.

import Foundation

public enum TimeFormatting {
    private static func makeISOParser(fractional: Bool) -> ISO8601DateFormatter {
        let formatter = ISO8601DateFormatter()
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        formatter.formatOptions = fractional
            ? [.withInternetDateTime, .withFractionalSeconds]
            : [.withInternetDateTime]
        return formatter
    }

    public static func parseISO8601(_ string: String) -> Date? {
        if let date = makeISOParser(fractional: true).date(from: string) {
            return date
        }
        return makeISOParser(fractional: false).date(from: string)
    }

    /// Returns true if the current device locale defaults to a 24-hour clock.
    public static func deviceUses24HourClock(locale: Locale = .current) -> Bool {
        let template = DateFormatter.dateFormat(fromTemplate: "j", options: 0, locale: locale) ?? ""
        return !template.contains("a")
    }

    /// Format a message timestamp (e.g. "14:02" or "2:02 PM").
    public static func messageTime(
        _ isoString: String,
        use24Hour: Bool,
        timeZone: TimeZone = .current
    ) -> String {
        guard let date = parseISO8601(isoString) else { return "" }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = timeZone
        formatter.dateFormat = use24Hour ? "HH:mm" : "h:mm a"
        return formatter.string(from: date)
    }

    /// When a status ends: the time today (e.g. "14:02"), else the date and time.
    public static func statusUntil(_ isoString: String, use24Hour: Bool) -> String {
        guard let date = parseISO8601(isoString) else { return "" }
        return Calendar.current.isDateInToday(date)
            ? messageTime(isoString, use24Hour: use24Hour)
            : sessionDateTime(isoString, use24Hour: use24Hour)
    }

    /// Format a session timestamp (e.g. "Dec 7, 14:02" or "Dec 7, 2:02 PM").
    public static func sessionDateTime(
        _ isoString: String,
        use24Hour: Bool,
        timeZone: TimeZone = .current
    ) -> String {
        guard let date = parseISO8601(isoString) else { return isoString }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = timeZone
        formatter.dateFormat = use24Hour ? "MMM d, HH:mm" : "MMM d, h:mm a"
        return formatter.string(from: date)
    }

    /// Format the current wall-clock time in an IANA time zone (e.g. "14:02 local time" or "2:02 PM local time").
    public static func localTime(
        in timeZoneIdentifier: String,
        at date: Date = .now,
        use24Hour: Bool
    ) -> String? {
        guard let tz = TimeZone(identifier: timeZoneIdentifier) else { return nil }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = tz
        formatter.dateFormat = use24Hour ? "HH:mm" : "h:mm a"
        return "\(formatter.string(from: date)) local time"
    }
}
