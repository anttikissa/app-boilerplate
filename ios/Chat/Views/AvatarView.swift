// A round profile photo, or the user's initials on a color picked from the username when there is none.
// The color matches the web client (src/avatar.ts) for the same username.

import SwiftUI

public struct AvatarView: View {
    let user: User
    /// The server origin that serves /files/<file>.
    let fileBase: URL?
    var size: CGFloat = 32
    /// Shows the large photo, for avatars bigger than the small photo covers.
    var large = false

    private static let colors: [Color] = [
        0xc2410c, 0x0f766e, 0x7c3aed, 0xbe123c, 0x1d4ed8, 0x15803d, 0xa21caf, 0x0e7490,
    ].map { Color(red: Double($0 >> 16 & 0xff) / 255, green: Double($0 >> 8 & 0xff) / 255, blue: Double($0 & 0xff) / 255) }

    /// The same index as the web client: a 31-based hash of the username's UTF-16 code units.
    static func colorIndex(_ username: String) -> Int {
        var n: UInt32 = 0
        for unit in username.utf16 { n = n &* 31 &+ UInt32(unit) }
        return Int(n % UInt32(colors.count))
    }

    /// The first letters of the first two words of the shown name.
    static func initials(_ name: String) -> String {
        name.split(whereSeparator: \.isWhitespace).prefix(2).compactMap { $0.first.map { String($0).uppercased() } }.joined()
    }

    public var body: some View {
        Group {
            if let photo = large ? (user.photoLarge ?? user.photo) : user.photo, let fileBase {
                AsyncImage(url: fileBase.appendingPathComponent("files/\(photo)")) { image in
                    image.resizable().scaledToFill()
                } placeholder: {
                    Theme.surfaceBackground
                }
            } else {
                Self.colors[Self.colorIndex(user.username)]
                    .overlay(
                        Text(Self.initials(user.name))
                            .font(.system(size: size * 0.4, weight: .semibold))
                            .foregroundStyle(.white)
                    )
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .accessibilityHidden(true)
    }
}
