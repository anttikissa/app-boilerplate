// Verify ASON parsing, serialization, and Codable round-trips match shared/ason.ts behavior.

import XCTest
@testable import Chat

final class ASONTests: XCTestCase {
    func testParsesAsonSyntaxAndComments() throws {
        let input = """
        // Leading comment
        {
            name: 'builds',
            count: 1_000,
            active: true,
            tags: ['ios', "web", `line1
        line2`,], // trailing comma
            /* block comment */
            nested: { 0: 'zero', 'a-b': null, hex: 0xFF, },
        }
        """
        let value = try ASON.parse(input)
        guard case .object(let entries) = value else {
            return XCTFail("Expected object")
        }
        let dict = Dictionary(uniqueKeysWithValues: entries)
        XCTAssertEqual(dict["name"], .string("builds"))
        XCTAssertEqual(dict["count"], .int(1000))
        XCTAssertEqual(dict["active"], .bool(true))
        XCTAssertEqual(dict["tags"], .array([.string("ios"), .string("web"), .string("line1\nline2")]))
    }

    func testRoundTripsCodableModelsThroughAson() throws {
        let msg = Message(
            id: "m1j1x80302",
            channelId: "c1j1x80301",
            author: User(id: "u1j1x80301", username: "bob"),
            text: "It's live! 👍\nSecond line",
            createdAt: "2026-12-07T12:07:00Z",
            threadId: "m1j1x80300",
            alsoSend: true,
            threadParent: ThreadParent(
                id: "m1j1x80300",
                author: User(id: "u1j1x80300", username: "alice"),
                excerpt: "Build 418 passed..."
            ),
            reactions: [Reaction(emoji: "👍", count: 2, mine: true)]
        )

        let encoded = try ASON.encode(msg)
        let text = try XCTUnwrap(String(data: encoded, encoding: .utf8))
        XCTAssertTrue(text.contains("channelId: 'c1j1x80301'"))

        let decoded = try ASON.decode(Message.self, from: encoded)
        XCTAssertEqual(decoded, msg)
    }

    func testDecodesStandardJsonAndSharedFixture() throws {
        let json = """
        {
          "channels": [
            {
              "id": "c1j1x80301",
              "name": "builds",
              "createdAt": "2026-12-07T12:00:00Z",
              "memberCount": 3,
              "joined": true
            }
          ]
        }
        """
        let decoded = try ASON.decode(ChannelsResponse.self, from: json)
        XCTAssertEqual(decoded.channels.count, 1)
        XCTAssertEqual(decoded.channels[0].name, "builds")
        XCTAssertTrue(decoded.channels[0].joined)
    }

    func testCrockfordNonceAndLenientNormalization() {
        let nonce = Crockford.randomNonce(length: 8)
        XCTAssertEqual(nonce.count, 8)
        XCTAssertNil(Validation.channelNameProblem(nonce))
        XCTAssertEqual(Crockford.normalize("K7-oI L2"), "k70112")
    }

    func testTimeFormattingRespects12And24HourSetting() {
        let utc = TimeZone(secondsFromGMT: 0)!
        XCTAssertEqual(TimeFormatting.messageTime("2026-12-07T14:02:00Z", use24Hour: true, timeZone: utc), "14:02")
        XCTAssertEqual(TimeFormatting.messageTime("2026-12-07T14:02:00Z", use24Hour: false, timeZone: utc), "2:02 PM")
    }

    func testSSEParserDispatchesHelloAndChangeAcrossBlankLineDelimiters() {
        let stream = """
        retry: 2000\n\
        event: hello\n\
        data: {"version":"abc1234","seq":7}\n\
        \n\
        : ping\n\
        \n\
        id: 8\n\
        data: {"seq":8,"type":"message","message":{"id":"m1","channelId":"c1","author":{"id":"u1","username":"alice"},"text":"hi","createdAt":"2026-12-07T12:00:00Z","threadId":null,"alsoSend":false,"threadParent":null,"thread":null,"reactions":[]}}\n\
        \n
        """
        var parser = SSEParser()
        var events: [SSEEvent] = []
        for b in stream.utf8 {
            if let ev = parser.feed(b) {
                events.append(ev)
            }
        }
        XCTAssertEqual(events.count, 2)
        if case .hello(let hello) = events[0] {
            XCTAssertEqual(hello.version, "abc1234")
            XCTAssertEqual(hello.seq, 7)
        } else {
            XCTFail("Expected hello event first")
        }
        if case .change(let change) = events[1] {
            XCTAssertEqual(change.seq, 8)
        } else {
            XCTFail("Expected change event second")
        }
    }

    func testBuildURLDoesNotDoubleEncodeEmojiPathSegments() throws {
        let base = try XCTUnwrap(URL(string: "http://127.0.0.1:4040"))
        let encodedEmoji = LiveChatAPI.encodePathSegment("👍")
        let url = try XCTUnwrap(LiveChatAPI.buildURL(baseURL: base, path: "/api/messages/m1/reactions/\(encodedEmoji)"))
        XCTAssertEqual(url.absoluteString, "http://127.0.0.1:4040/api/messages/m1/reactions/%F0%9F%91%8D")
    }
}
