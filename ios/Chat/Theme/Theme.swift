// Provisional visual tokens for the iOS client. Replace with approved values from STYLE.md once finalized.

import SwiftUI

public enum Theme {
    // Provisional neutral palette — uses semantic system colors so light and dark modes maintain high contrast.
    public static let pageBackground = Color(.systemBackground)
    public static let surfaceBackground = Color(.secondarySystemBackground)
    public static let elevatedSurface = Color(.tertiarySystemBackground)
    public static let border = Color(.separator)

    public static let accent = Color.accentColor
    public static let devAccent = Color(red: 0.953, green: 0.510, blue: 0.114) // #f3821d from STYLE.md

    public static let primaryText = Color.primary
    public static let secondaryText = Color.secondary
    public static let destructive = Color.red

    public static let reactionActiveFill = Color.accentColor.opacity(0.16)
    public static let reactionActiveBorder = Color.accentColor
    public static let reactionIdleFill = Color(.secondarySystemBackground)
    public static let reactionIdleBorder = Color(.separator)

    public static let highlightFlash = Color.accentColor.opacity(0.18)
    /// Red for the "New" unread divider and thread unread pills (#d92d4b, as on the web).
    public static let unread = Color(red: 0.851, green: 0.176, blue: 0.294)

    // Shape radii (concentric family, provisional until STYLE.md visual approval)
    public static let cardRadius: CGFloat = 12
    public static let innerRadius: CGFloat = 8
    public static let pillRadius: CGFloat = 999

    public static let quickReactions: [String] = ["👍", "👀", "🎉", "❤️", "🔥", "😂"]
}
