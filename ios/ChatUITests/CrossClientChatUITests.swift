// Opt-in simulator XCUITest driver for cross-client handoff verification against a live local server.
// Run via the ChatLiveUITests scheme with TEST_RUNNER_CHAT_SERVER_URL set.

import XCTest

final class CrossClientChatUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    /// Drives the real iOS app in the simulator: signs in as Bob (or configured user), joins the target channel,
    /// waits for Alice's matching message, replies specifically to that message, and reacts specifically to that message.
    @MainActor
    func testBobJoinsChannelRepliesAndReacts() throws {
        let env = ProcessInfo.processInfo.environment
        let serverURL = env["CHAT_SERVER_URL"] ?? env["TEST_RUNNER_CHAT_SERVER_URL"] ?? ""
        guard !serverURL.isEmpty else {
            XCTFail("CHAT_SERVER_URL is required when running ChatLiveUITests (pass TEST_RUNNER_CHAT_SERVER_URL=http://127.0.0.1:<port> to xcodebuild test).")
            return
        }

        let username = env["CHAT_USERNAME"] ?? "bob"
        let password = env["CHAT_PASSWORD"] ?? "local-chat-demo"
        let channelName = env["CHAT_CHANNEL"] ?? "builds"
        let expectText = env["CHAT_EXPECT_TEXT"] ?? "release"
        let replyText = env["CHAT_REPLY_TEXT"] ?? "Clear to ship from iOS."
        let reactionEmoji = env["CHAT_REACTION"] ?? "👍"

        let app = XCUIApplication()
        app.launchArguments = ["-chatResetState", "-chatServerURL", serverURL]
        app.launch()

        // 1. Sign in
        let usernameField = app.textFields["auth.username"]
        XCTAssertTrue(usernameField.waitForExistence(timeout: 10), "Sign-in screen should appear")
        usernameField.tap()
        usernameField.typeText(username)

        let passwordField = app.secureTextFields["auth.password"]
        XCTAssertTrue(passwordField.exists)
        passwordField.tap()
        passwordField.typeText(password)

        app.buttons["auth.submit"].tap()

        // Dismiss iOS system "Save Password?" sheet if shown in simulator.
        func dismissSavePasswordIfNeeded() {
            let notNow = app.buttons["Not Now"]
            if notNow.waitForExistence(timeout: 2) {
                notNow.tap()
            }
        }
        dismissSavePasswordIfNeeded()

        // 2. Navigate to the target channel and join if needed
        let targetNavBar = app.navigationBars["#\(channelName)"]
        if !targetNavBar.waitForExistence(timeout: 2) {
            if !app.navigationBars["Channels"].exists {
                dismissSavePasswordIfNeeded()
                let backButton = app.navigationBars.buttons["Channels"]
                if backButton.waitForExistence(timeout: 4) {
                    backButton.tap()
                }
                if !app.navigationBars["Channels"].waitForExistence(timeout: 3) {
                    dismissSavePasswordIfNeeded()
                    if backButton.exists {
                        backButton.tap()
                    }
                }
            }

            let joinButton = app.buttons["channel.join.\(channelName)"]
            let channelRow = app.buttons["channel.row.\(channelName)"]
            if joinButton.waitForExistence(timeout: 6) {
                joinButton.tap()
            } else {
                XCTAssertTrue(channelRow.waitForExistence(timeout: 8), "Expected #\(channelName) in channel list")
                channelRow.tap()
            }
        }

        let gateJoin = app.buttons["channel.joinGateButton"]
        if gateJoin.waitForExistence(timeout: 2) {
            gateJoin.tap()
        }

        // 3. Wait for the matched message row containing Alice's text
        let textPredicate = NSPredicate(format: "label CONTAINS[c] %@", expectText)
        let incomingText = app.staticTexts.containing(textPredicate).firstMatch
        XCTAssertTrue(incomingText.waitForExistence(timeout: 20), "Expected incoming message containing '\(expectText)'")

        let matchedRow = app.otherElements
            .matching(NSPredicate(format: "identifier BEGINSWITH 'message.row.'"))
            .containing(textPredicate)
            .firstMatch
        XCTAssertTrue(matchedRow.waitForExistence(timeout: 5), "Expected matched message container for '\(expectText)'")

        // 4. Reply specifically to the matched message
        let targetReplyButton = matchedRow.buttons
            .matching(NSPredicate(format: "identifier BEGINSWITH 'message.reply.'"))
            .firstMatch
        XCTAssertTrue(targetReplyButton.waitForExistence(timeout: 5), "Expected Reply button on matched message")
        targetReplyButton.tap()

        let composer = app.textFields["composer.input"].exists
            ? app.textFields["composer.input"]
            : app.textViews["composer.input"]
        XCTAssertTrue(composer.waitForExistence(timeout: 5), "Composer input should exist")
        composer.tap()
        composer.typeText(replyText)
        app.buttons["composer.send"].tap()

        let sentPredicate = NSPredicate(format: "label CONTAINS %@", replyText)
        XCTAssertTrue(app.staticTexts.containing(sentPredicate).firstMatch.waitForExistence(timeout: 10))

        // 5. Add a reaction specifically to the matched message (not the reply)
        let targetReactButton = matchedRow.buttons
            .matching(NSPredicate(format: "identifier BEGINSWITH 'message.react.'"))
            .firstMatch
        XCTAssertTrue(targetReactButton.waitForExistence(timeout: 5), "Expected Add reaction button on matched message")
        targetReactButton.tap()

        let emojiButton = app.buttons["reaction.pick.\(reactionEmoji)"]
        XCTAssertTrue(emojiButton.waitForExistence(timeout: 5), "Expected emoji '\(reactionEmoji)' in reaction picker")
        emojiButton.tap()

        let reactionChip = matchedRow.buttons["reaction.chip.\(reactionEmoji)"]
        XCTAssertTrue(reactionChip.waitForExistence(timeout: 8), "Expected reaction chip on matched message")
    }
}
