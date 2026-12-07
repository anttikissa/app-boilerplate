// Client-side form validation matching shared/rules.ts.

import Foundation

public enum Validation {
    public static func usernameProblem(_ raw: String) -> String? {
        let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.isEmpty { return "Enter a username." }
        let pattern = #"^[a-zA-Z0-9_]{2,20}$"#
        if s.range(of: pattern, options: .regularExpression) == nil {
            return "Use 2 to 20 letters, digits, or underscores."
        }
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
        let pattern = #"^[a-zA-Z0-9_-]{1,40}$"#
        if s.range(of: pattern, options: .regularExpression) == nil {
            return "Use up to 40 letters, digits, dashes, or underscores."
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
}
