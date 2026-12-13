// Client-side form validation matching shared/rules.ts.

import Foundation

public enum Validation {
    public static func usernameProblem(_ raw: String) -> String? {
        let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.isEmpty { return "Enter a username." }
        let pattern = #"^[\p{L}\p{M}\p{N}_.-]{1,20}[\p{L}\p{M}\p{N}_-]$"#
        if s.range(of: pattern, options: .regularExpression) == nil {
            return "Use 2 to 21 letters, digits, underscores, periods or dashes, not ending with a period."
        }
        if s.lowercased().hasPrefix("deleted-") { return "This username is reserved." }
        return nil
    }

    public static func passwordProblem(_ s: String) -> String? {
        if s.isEmpty { return "Enter a password." }
        if s.count < 8 { return "Use at least 8 characters." }
        if s.count > 200 { return "Use at most 200 characters." }
        return nil
    }

    public static func channelNameProblem(_ raw: String) -> String? {
        let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.isEmpty { return "Enter a channel name." }
        let pattern = #"^[\p{Ll}\p{Lo}\p{Lm}\p{M}\p{N}_-]{1,80}$"#
        if s.range(of: pattern, options: .regularExpression) == nil {
            return "Use up to 80 lowercase letters, digits, dashes, or underscores."
        }
        return nil
    }

    public static func messageProblem(_ s: String) -> String? {
        if s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return "Write a message."
        }
        if s.count > 4000 {
            return "Keep messages under 4000 characters."
        }
        return nil
    }

    public static let maxProfileFields = 20

    public static func displayNameProblem(_ raw: String) -> String? {
        let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.count > 80 { return "Keep the name under 80 characters." }
        return nil
    }

    public static func titleProblem(_ raw: String) -> String? {
        let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.count > 120 { return "Keep the title under 120 characters." }
        return nil
    }

    public static func timezoneProblem(_ raw: String) -> String? {
        let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.isEmpty { return nil }
        if s.count > 80 || TimeZone(identifier: s) == nil {
            return "Enter a valid IANA time zone such as Europe/Helsinki."
        }
        return nil
    }

    public static func profileFieldLabelProblem(_ raw: String) -> String? {
        let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.isEmpty { return "Enter a label." }
        if s.count > 60 { return "Keep labels under 60 characters." }
        return nil
    }

    public static func profileFieldValueProblem(_ raw: String) -> String? {
        let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.isEmpty { return "Enter a value." }
        if s.count > 300 { return "Keep values under 300 characters." }
        return nil
    }
}
