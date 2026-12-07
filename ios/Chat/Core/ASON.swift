// Parse and serialize ASON (A Saner Object Notation) for wire requests and local cache.

import Foundation

public enum ASONValue: Equatable, Sendable {
    case null
    case undefined
    case bool(Bool)
    case int(Int64)
    case double(Double)
    case string(String)
    case array([ASONValue])
    case object([(String, ASONValue)])

    public static func == (lhs: ASONValue, rhs: ASONValue) -> Bool {
        switch (lhs, rhs) {
        case (.null, .null), (.undefined, .undefined):
            return true
        case let (.bool(a), .bool(b)):
            return a == b
        case let (.int(a), .int(b)):
            return a == b
        case let (.double(a), .double(b)):
            return (a.isNaN && b.isNaN) || a == b
        case let (.int(a), .double(b)):
            return Double(a) == b
        case let (.double(a), .int(b)):
            return a == Double(b)
        case let (.string(a), .string(b)):
            return a == b
        case let (.array(a), .array(b)):
            return a == b
        case let (.object(a), .object(b)):
            guard a.count == b.count else { return false }
            let mapA = Dictionary(a, uniquingKeysWith: { _, latest in latest })
            let mapB = Dictionary(b, uniquingKeysWith: { _, latest in latest })
            return mapA == mapB
        default:
            return false
        }
    }
}

public struct ASONError: Error, LocalizedError, Equatable, Sendable {
    public let message: String
    public let line: Int
    public let column: Int

    public var errorDescription: String? {
        "\(message) at \(line):\(column)"
    }
}

public enum ASON {
    public static func parse(_ text: String) throws -> ASONValue {
        var parser = ASONParser(text)
        let value = try parser.parseRoot()
        return value
    }

    public static func parse(_ data: Data) throws -> ASONValue {
        guard let text = String(data: data, encoding: .utf8) else {
            throw ASONError(message: "Invalid UTF-8 input", line: 1, column: 1)
        }
        return try parse(text)
    }

    public static func stringify(_ value: ASONValue, pretty: Bool = false) -> String {
        var out = ""
        writeASON(value, to: &out, pretty: pretty, depth: 0)
        return out
    }

    public static func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        let value = try parse(data)
        let jsonData = value.toJSONData()
        return try JSONDecoder().decode(type, from: jsonData)
    }

    public static func decode<T: Decodable>(_ type: T.Type, from text: String) throws -> T {
        let value = try parse(text)
        let jsonData = value.toJSONData()
        return try JSONDecoder().decode(type, from: jsonData)
    }

    public static func encode<T: Encodable>(_ value: T, pretty: Bool = false) throws -> Data {
        let jsonData = try JSONEncoder().encode(value)
        // JSON is a strict subset of ASON, so parsing JSON produces an exact ASONValue tree.
        let asonValue = try parse(jsonData)
        let text = stringify(asonValue, pretty: pretty)
        return Data(text.utf8)
    }

    private static func isIdentifierKey(_ key: String) -> Bool {
        guard let first = key.unicodeScalars.first else { return false }
        if isIdentStart(first) {
            return key.unicodeScalars.dropFirst().allSatisfy(isIdentContinue)
        }
        // Non-negative canonical integers (0 or [1-9][0-9]*)
        if key == "0" { return true }
        if first >= "1" && first <= "9" {
            return key.unicodeScalars.allSatisfy { $0 >= "0" && $0 <= "9" }
        }
        return false
    }

    private static func quoteKey(_ key: String) -> String {
        isIdentifierKey(key) ? key : quoteString(key)
    }

    private static func quoteString(_ s: String) -> String {
        var out = "'"
        for scalar in s.unicodeScalars {
            switch scalar.value {
            case 0x27: out += "\\'"
            case 0x5C: out += "\\\\"
            case 0x08: out += "\\b"
            case 0x0C: out += "\\f"
            case 0x0A: out += "\\n"
            case 0x0D: out += "\\r"
            case 0x09: out += "\\t"
            case 0x00..<0x20, 0x7F, 0x2028, 0x2029:
                out += String(format: "\\u%04x", scalar.value)
            default:
                out.unicodeScalars.append(scalar)
            }
        }
        out += "'"
        return out
    }

    private static func writeASON(_ value: ASONValue, to out: inout String, pretty: Bool, depth: Int) {
        switch value {
        case .null:
            out += "null"
        case .undefined:
            out += "undefined"
        case .bool(let b):
            out += b ? "true" : "false"
        case .int(let n):
            out += String(n)
        case .double(let d):
            if d.isNaN {
                out += "NaN"
            } else if d.isInfinite {
                out += d.sign == .minus ? "-Infinity" : "Infinity"
            } else if d == 0 && d.sign == .minus {
                out += "-0"
            } else {
                out += String(d)
            }
        case .string(let s):
            out += quoteString(s)
        case .array(let items):
            if items.isEmpty {
                out += "[]"
                return
            }
            if !pretty {
                out += "["
                for (index, item) in items.enumerated() {
                    if index > 0 { out += ", " }
                    writeASON(item, to: &out, pretty: false, depth: depth + 1)
                }
                out += "]"
            } else {
                let indent = String(repeating: "\t", count: depth + 1)
                let closeIndent = String(repeating: "\t", count: depth)
                out += "[\n"
                for (index, item) in items.enumerated() {
                    out += indent
                    writeASON(item, to: &out, pretty: true, depth: depth + 1)
                    if index < items.count - 1 { out += "," }
                    out += "\n"
                }
                out += closeIndent + "]"
            }
        case .object(let entries):
            if entries.isEmpty {
                out += "{}"
                return
            }
            if !pretty {
                out += "{ "
                for (index, (k, v)) in entries.enumerated() {
                    if index > 0 { out += ", " }
                    out += quoteKey(k) + ": "
                    writeASON(v, to: &out, pretty: false, depth: depth + 1)
                }
                out += " }"
            } else {
                let indent = String(repeating: "\t", count: depth + 1)
                let closeIndent = String(repeating: "\t", count: depth)
                out += "{\n"
                for (index, (k, v)) in entries.enumerated() {
                    out += indent + quoteKey(k) + ": "
                    writeASON(v, to: &out, pretty: true, depth: depth + 1)
                    if index < entries.count - 1 { out += "," }
                    out += "\n"
                }
                out += closeIndent + "}"
            }
        }
    }
}

extension ASONValue {
    public func toJSONData() -> Data {
        var out = ""
        writeJSON(self, to: &out)
        return Data(out.utf8)
    }

    private func writeJSON(_ value: ASONValue, to out: inout String) {
        switch value {
        case .null, .undefined:
            out += "null"
        case .bool(let b):
            out += b ? "true" : "false"
        case .int(let n):
            out += String(n)
        case .double(let d):
            if d.isNaN || d.isInfinite {
                out += "null"
            } else if d == 0 {
                out += "0"
            } else {
                out += String(d)
            }
        case .string(let s):
            writeJSONString(s, to: &out)
        case .array(let items):
            out += "["
            for (index, item) in items.enumerated() {
                if index > 0 { out += "," }
                writeJSON(item, to: &out)
            }
            out += "]"
        case .object(let entries):
            out += "{"
            var wroteAny = false
            for (k, v) in entries {
                if case .undefined = v { continue }
                if wroteAny { out += "," }
                wroteAny = true
                writeJSONString(k, to: &out)
                out += ":"
                writeJSON(v, to: &out)
            }
            out += "}"
        }
    }

    private func writeJSONString(_ s: String, to out: inout String) {
        out += "\""
        for scalar in s.unicodeScalars {
            switch scalar.value {
            case 0x22: out += "\\\""
            case 0x5C: out += "\\\\"
            case 0x08: out += "\\b"
            case 0x0C: out += "\\f"
            case 0x0A: out += "\\n"
            case 0x0D: out += "\\r"
            case 0x09: out += "\\t"
            case 0x00..<0x20:
                out += String(format: "\\u%04x", scalar.value)
            default:
                out.unicodeScalars.append(scalar)
            }
        }
        out += "\""
    }
}

private func isIdentStart(_ s: UnicodeScalar) -> Bool {
    s == "$" || s == "_" || s.properties.isXIDStart
}

private func isIdentContinue(_ s: UnicodeScalar) -> Bool {
    s == "$" || s == "_" || s.value == 0x200C || s.value == 0x200D || s.properties.isXIDContinue
}

private struct ASONParser {
    private let scalars: [UnicodeScalar]
    private var pos: Int = 0

    init(_ text: String) {
        self.scalars = Array(text.unicodeScalars)
        // Strip leading UTF-8 BOM if present.
        if self.scalars.first?.value == 0xFEFF {
            self.pos = 1
        }
    }

    mutating func parseRoot() throws -> ASONValue {
        try skipWhite()
        if pos >= scalars.count {
            throw error("Unexpected end of input")
        }
        let value = try parseValue()
        try skipWhite()
        if pos < scalars.count {
            throw error("Unexpected trailing content")
        }
        return value
    }

    private func location(at index: Int) -> (Int, Int) {
        var line = 1
        var col = 1
        let clamped = min(index, scalars.count)
        for i in 0..<clamped {
            if scalars[i] == "\n" {
                line += 1
                col = 1
            } else {
                col += 1
            }
        }
        return (line, col)
    }

    private func error(_ message: String, at index: Int? = nil) -> ASONError {
        let (line, col) = location(at: index ?? pos)
        return ASONError(message: message, line: line, column: col)
    }

    private func peek(_ offset: Int = 0) -> UnicodeScalar? {
        let idx = pos + offset
        return idx < scalars.count ? scalars[idx] : nil
    }

    private mutating func skipWhite() throws {
        while let c = peek() {
            if c.properties.isWhitespace || c.value == 0xFEFF {
                pos += 1
                continue
            }
            if c == "/", let next = peek(1) {
                if next == "/" {
                    pos += 2
                    while let ch = peek(), ch != "\n" && ch != "\r" {
                        pos += 1
                    }
                    continue
                }
                if next == "*" {
                    let start = pos
                    pos += 2
                    var closed = false
                    while pos + 1 < scalars.count {
                        if scalars[pos] == "*" && scalars[pos + 1] == "/" {
                            pos += 2
                            closed = true
                            break
                        }
                        pos += 1
                    }
                    if !closed {
                        throw error("Unterminated block comment", at: start)
                    }
                    continue
                }
            }
            break
        }
    }

    private mutating func parseValue() throws -> ASONValue {
        try skipWhite()
        guard let c = peek() else {
            throw error("Expected a value")
        }
        switch c {
        case "{":
            return try parseObject()
        case "[":
            return try parseArray()
        case "'", "\"", "`":
            return .string(try parseString(quote: c))
        case "t":
            try expectKeyword("true")
            return .bool(true)
        case "f":
            try expectKeyword("false")
            return .bool(false)
        case "n":
            try expectKeyword("null")
            return .null
        case "u":
            try expectKeyword("undefined")
            return .undefined
        case "N":
            try expectKeyword("NaN")
            return .double(.nan)
        case "I":
            try expectKeyword("Infinity")
            return .double(.infinity)
        case "+", "-":
            if peek(1) == "I" {
                pos += 1
                try expectKeyword("Infinity")
                return .double(c == "-" ? -.infinity : .infinity)
            }
            if peek(1) == "N" {
                pos += 1
                try expectKeyword("NaN")
                return .double(.nan)
            }
            return try parseNumber()
        case "0"..."9", ".":
            return try parseNumber()
        default:
            throw error("Unexpected character '\(c)'")
        }
    }

    private mutating func expectKeyword(_ word: String) throws {
        let wordScalars = Array(word.unicodeScalars)
        guard pos + wordScalars.count <= scalars.count else {
            throw error("Expected '\(word)'")
        }
        for i in 0..<wordScalars.count {
            if scalars[pos + i] != wordScalars[i] {
                throw error("Expected '\(word)'")
            }
        }
        if let after = peek(wordScalars.count), isIdentContinue(after) {
            throw error("Unexpected token near '\(word)'")
        }
        pos += wordScalars.count
    }

    private mutating func parseObject() throws -> ASONValue {
        pos += 1 // '{'
        var entries: [(String, ASONValue)] = []
        while true {
            try skipWhite()
            if peek() == "}" {
                pos += 1
                return .object(entries)
            }
            let key = try parseKey()
            try skipWhite()
            guard peek() == ":" else {
                throw error("Expected ':' after object key")
            }
            pos += 1
            let value = try parseValue()
            entries.append((key, value))
            try skipWhite()
            if peek() == "}" {
                pos += 1
                return .object(entries)
            }
            guard peek() == "," else {
                throw error("Expected ',' or '}'")
            }
            pos += 1
        }
    }

    private mutating func parseArray() throws -> ASONValue {
        pos += 1 // '['
        var items: [ASONValue] = []
        while true {
            try skipWhite()
            if peek() == "]" {
                pos += 1
                return .array(items)
            }
            items.append(try parseValue())
            try skipWhite()
            if peek() == "]" {
                pos += 1
                return .array(items)
            }
            guard peek() == "," else {
                throw error("Expected ',' or ']'")
            }
            pos += 1
        }
    }

    private mutating func parseKey() throws -> String {
        try skipWhite()
        guard let c = peek() else {
            throw error("Expected object key")
        }
        if c == "'" || c == "\"" {
            return try parseString(quote: c)
        }
        // Integer key: 0 or [1-9][0-9]*
        if c >= "0" && c <= "9" {
            let start = pos
            if c == "0" {
                pos += 1
                if let next = peek(), next >= "0" && next <= "9" {
                    throw error("Leading zeros are not allowed in integer keys", at: start)
                }
                return "0"
            }
            while let d = peek(), d >= "0" && d <= "9" {
                pos += 1
            }
            return String(String.UnicodeScalarView(scalars[start..<pos]))
        }
        // Identifier key
        var keyScalars: [UnicodeScalar] = []
        let start = pos
        while let ch = peek() {
            if ch == "\\" && peek(1) == "u" {
                pos += 2
                let decoded = try parseUnicodeEscape()
                keyScalars.append(decoded)
            } else if keyScalars.isEmpty ? isIdentStart(ch) : isIdentContinue(ch) {
                keyScalars.append(ch)
                pos += 1
            } else {
                break
            }
        }
        guard !keyScalars.isEmpty else {
            throw error("Expected object key", at: start)
        }
        return String(String.UnicodeScalarView(keyScalars))
    }

    private mutating func parseString(quote: UnicodeScalar) throws -> String {
        let start = pos
        pos += 1 // opening quote
        var out: [UnicodeScalar] = []
        while let c = peek() {
            if c == quote {
                pos += 1
                return String(String.UnicodeScalarView(out))
            }
            if c == "\n" || c == "\r" {
                if quote != "`" {
                    throw error("Unterminated string", at: start)
                }
                if c == "\r" && peek(1) == "\n" {
                    pos += 2
                    out.append("\n")
                } else {
                    pos += 1
                    out.append("\n")
                }
                continue
            }
            if c == "\\" {
                pos += 1
                guard let esc = peek() else {
                    throw error("Unterminated escape sequence")
                }
                switch esc {
                case "n":
                    out.append("\n")
                    pos += 1
                case "r":
                    out.append("\r")
                    pos += 1
                case "t":
                    out.append("\t")
                    pos += 1
                case "b":
                    out.append(UnicodeScalar(0x08)!)
                    pos += 1
                case "f":
                    out.append(UnicodeScalar(0x0C)!)
                    pos += 1
                case "v":
                    out.append(UnicodeScalar(0x0B)!)
                    pos += 1
                case "0":
                    if let next = peek(1), next >= "0" && next <= "9" {
                        throw error("Octal escapes are not allowed")
                    }
                    out.append(UnicodeScalar(0)!)
                    pos += 1
                case "1"..."9":
                    throw error("Octal escapes are not allowed")
                case "\n":
                    pos += 1
                case "\r":
                    pos += (peek(1) == "\n") ? 2 : 1
                case "x":
                    pos += 1
                    let val = try parseHexDigits(count: 2)
                    guard let sc = UnicodeScalar(val) else { throw error("Invalid hex escape") }
                    out.append(sc)
                case "u":
                    pos += 1
                    let sc = try parseUnicodeEscape()
                    out.append(sc)
                default:
                    out.append(esc)
                    pos += 1
                }
                continue
            }
            out.append(c)
            pos += 1
        }
        throw error("Unterminated string", at: start)
    }

    private mutating func parseUnicodeEscape() throws -> UnicodeScalar {
        if peek() == "{" {
            pos += 1
            var value: UInt32 = 0
            var digits = 0
            while let c = peek(), c != "}" {
                guard let d = hexValue(c) else { throw error("Invalid unicode escape") }
                value = value &* 16 &+ d
                digits += 1
                if value > 0x10FFFF { throw error("Unicode escape out of range") }
                pos += 1
            }
            guard digits > 0, peek() == "}" else { throw error("Unterminated unicode escape") }
            pos += 1
            guard let sc = UnicodeScalar(value) else { throw error("Invalid unicode scalar") }
            return sc
        }
        let codeUnit = try parseHexDigits(count: 4)
        // Handle UTF-16 surrogate pairs
        if codeUnit >= 0xD800 && codeUnit <= 0xDBFF {
            if peek() == "\\" && peek(1) == "u" {
                pos += 2
                let low = try parseHexDigits(count: 4)
                if low >= 0xDC00 && low <= 0xDFFF {
                    let combined = 0x10000 + ((codeUnit - 0xD800) << 10) + (low - 0xDC00)
                    if let sc = UnicodeScalar(combined) {
                        return sc
                    }
                }
                throw error("Invalid surrogate pair")
            }
            throw error("Lone high surrogate")
        }
        guard let sc = UnicodeScalar(codeUnit) else {
            throw error("Invalid unicode scalar")
        }
        return sc
    }

    private mutating func parseHexDigits(count: Int) throws -> UInt32 {
        var value: UInt32 = 0
        for _ in 0..<count {
            guard let c = peek(), let d = hexValue(c) else {
                throw error("Expected hex digit")
            }
            value = value * 16 + d
            pos += 1
        }
        return value
    }

    private func hexValue(_ c: UnicodeScalar) -> UInt32? {
        switch c.value {
        case 0x30...0x39: return c.value - 0x30
        case 0x41...0x46: return c.value - 0x41 + 10
        case 0x61...0x66: return c.value - 0x61 + 10
        default: return nil
        }
    }

    private mutating func parseNumber() throws -> ASONValue {
        let start = pos
        var sign: Int64 = 1
        var hasNegativeSign = false
        if peek() == "+" {
            pos += 1
        } else if peek() == "-" {
            sign = -1
            hasNegativeSign = true
            pos += 1
        }

        // Radix literals: 0x, 0o, 0b
        if peek() == "0", let radixChar = peek(1) {
            let radix: Int?
            switch radixChar {
            case "x", "X": radix = 16
            case "o", "O": radix = 8
            case "b", "B": radix = 2
            default: radix = nil
            }
            if let radix {
                pos += 2
                let digitsStart = pos
                var cleaned = ""
                while let c = peek() {
                    if c == "_" {
                        pos += 1
                        continue
                    }
                    if isDigit(c, radix: radix) {
                        cleaned.unicodeScalars.append(c)
                        pos += 1
                    } else {
                        break
                    }
                }
                guard !cleaned.isEmpty else {
                    throw error("Invalid radix number", at: digitsStart)
                }
                if peek() == "n" {
                    pos += 1
                }
                if let intVal = Int64(cleaned, radix: radix) {
                    return .int(sign * intVal)
                }
                throw error("Integer overflow", at: start)
            }
            if let next = peek(1), (next >= "0" && next <= "9") || next == "_" {
                throw error("Leading zeros are not allowed", at: start)
            }
        }

        var raw = hasNegativeSign ? "-" : ""
        var isFloat = false
        var hasDigits = false

        while let c = peek() {
            if c == "_" {
                pos += 1
                continue
            }
            if c >= "0" && c <= "9" {
                raw.unicodeScalars.append(c)
                hasDigits = true
                pos += 1
            } else {
                break
            }
        }

        if peek() == "." {
            isFloat = true
            raw += "."
            pos += 1
            while let c = peek() {
                if c == "_" {
                    pos += 1
                    continue
                }
                if c >= "0" && c <= "9" {
                    raw.unicodeScalars.append(c)
                    hasDigits = true
                    pos += 1
                } else {
                    break
                }
            }
        }

        guard hasDigits else {
            throw error("Invalid number", at: start)
        }

        if peek() == "e" || peek() == "E" {
            isFloat = true
            raw += "e"
            pos += 1
            if let expSign = peek(), expSign == "+" || expSign == "-" {
                raw.unicodeScalars.append(expSign)
                pos += 1
            }
            var hasExpDigits = false
            while let c = peek() {
                if c == "_" {
                    pos += 1
                    continue
                }
                if c >= "0" && c <= "9" {
                    raw.unicodeScalars.append(c)
                    hasExpDigits = true
                    pos += 1
                } else {
                    break
                }
            }
            guard hasExpDigits else {
                throw error("Invalid exponent", at: start)
            }
        }

        if !isFloat && peek() == "n" {
            pos += 1
            guard let intVal = Int64(raw) else {
                throw error("BigInt out of Int64 range", at: start)
            }
            return .int(intVal)
        }

        if !isFloat {
            if raw == "-0" {
                return .double(-0.0)
            }
            if let intVal = Int64(raw) {
                return .int(intVal)
            }
        }

        guard let doubleVal = Double(raw) else {
            throw error("Invalid number", at: start)
        }
        return .double(doubleVal)
    }

    private func isDigit(_ c: UnicodeScalar, radix: Int) -> Bool {
        switch radix {
        case 2: return c == "0" || c == "1"
        case 8: return c >= "0" && c <= "7"
        case 16: return hexValue(c) != nil
        default: return false
        }
    }
}
