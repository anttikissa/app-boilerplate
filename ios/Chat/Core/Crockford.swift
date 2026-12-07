// Generate short Crockford base32 nonces and normalize user-entered codes leniently.

import Foundation
import Security

public enum Crockford {
    private static let alphabet: [Character] = Array("0123456789abcdefghjkmnpqrstvwxyz")

    /// Generate a lowercase Crockford base32 string of `length` random characters.
    public static func randomNonce(length: Int = 8) -> String {
        var bytes = [UInt8](repeating: 0, count: length)
        let status = SecRandomCopyBytes(kSecRandomDefault, length, &bytes)
        if status != errSecSuccess {
            for i in 0..<length {
                bytes[i] = UInt8.random(in: 0...255)
            }
        }
        return String(bytes.map { alphabet[Int($0 & 31)] })
    }

    /// Normalize a user-entered Crockford base32 code (case-insensitive, o->0, i/l->1, strip hyphens/spaces).
    public static func normalize(_ input: String) -> String {
        var result = ""
        for ch in input.lowercased() {
            switch ch {
            case "-", " ":
                continue
            case "o":
                result.append("0")
            case "i", "l":
                result.append("1")
            default:
                result.append(ch)
            }
        }
        return result
    }
}
