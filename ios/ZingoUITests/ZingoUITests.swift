import XCTest

/// Creates a fixed supply Devnet token through the app.
final class Cate20CreateTokenUITests: XCTestCase {
    private var ticker = ""

    override func setUpWithError() throws {
        continueAfterFailure = false
        guard ProcessInfo.processInfo.environment["CATE20_LIVE_UI_TEST"] == "1" else {
            throw XCTSkip("Funded Devnet GUI transaction test was not explicitly staged")
        }
        ticker = try XCTUnwrap(ProcessInfo.processInfo.environment["CATE20_UI_TICKER"])
        XCTAssertNotNil(ticker.range(of: "^[A-Z]{1,8}$", options: .regularExpression))
    }

    @MainActor
    func testCreateFixedSupplyTokenOnDevnet() throws {
        let app = XCUIApplication()
        app.launch()
        let syncLine = app.buttons["header.syncline"]
        XCTAssertTrue(syncLine.waitForExistence(timeout: 30))
        expectation(for: NSPredicate(format: "label BEGINSWITH %@", "Synced"), evaluatedWith: syncLine)
        waitForExpectations(timeout: 180)

        let createTab = app.descendants(matching: .any)["tab.createtoken"]
        XCTAssertTrue(createTab.waitForExistence(timeout: 90), "A loaded Catecash wallet should show Create Token")
        createTab.tap()

        let board = app.descendants(matching: .any)["cate20.create.ticker"]
        XCTAssertTrue(board.waitForExistence(timeout: 30))
        XCTAssertTrue(board.label.hasPrefix("Devnet ticker board."), "Only submit this test on Devnet")

        for letter in ticker {
            let key = app.buttons["cate20.create.key.\(letter)"]
            XCTAssertTrue(key.waitForExistence(timeout: 10))
            key.tap()
        }

        let available = NSPredicate(format: "label CONTAINS %@", "Selected ticker \(ticker). available")
        expectation(for: available, evaluatedWith: board)
        waitForExpectations(timeout: 90)

        let review = app.buttons["cate20.create.review"]
        XCTAssertTrue(review.isEnabled)
        review.tap()
        XCTAssertTrue(app.staticTexts["42,000,000,000 tokens"].waitForExistence(timeout: 20))

        let submit = app.buttons["cate20.create.submit"]
        XCTAssertTrue(submit.waitForExistence(timeout: 20))
        XCTAssertTrue(submit.isEnabled, "The Devnet wallet must have confirmed CATE for the fee")
        submit.tap()
        XCTAssertTrue(app.staticTexts["Creation submitted"].waitForExistence(timeout: 120))
    }
}

/// Sends a Devnet token to a second address in the fixture.
final class Cate20TransferUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
        guard ProcessInfo.processInfo.environment["CATE20_LIVE_UI_TRANSFER_TEST"] == "1" else {
            throw XCTSkip("Funded Devnet token transfer was not explicitly staged")
        }
    }

    @MainActor
    func testSendTokenToDevnetReceiver() throws {
        let environment = ProcessInfo.processInfo.environment
        let ticker = try XCTUnwrap(environment["CATE20_UI_TICKER"])
        let recipient = try XCTUnwrap(environment["CATE20_UI_RECIPIENT"])
        XCTAssertNotNil(ticker.range(of: "^[A-Z]{1,8}$", options: .regularExpression))
        XCTAssertTrue(recipient.hasPrefix("y"), "Only send this test to a Devnet address")

        let app = XCUIApplication()
        app.launch()
        let syncLine = app.buttons["header.syncline"]
        XCTAssertTrue(syncLine.waitForExistence(timeout: 30))
        expectation(for: NSPredicate(format: "label BEGINSWITH %@", "Synced"), evaluatedWith: syncLine)
        waitForExpectations(timeout: 180)
        let createTab = app.descendants(matching: .any)["tab.createtoken"]
        XCTAssertTrue(createTab.waitForExistence(timeout: 90))
        createTab.tap()
        let board = app.descendants(matching: .any)["cate20.create.ticker"]
        XCTAssertTrue(board.waitForExistence(timeout: 30))
        XCTAssertTrue(board.label.hasPrefix("Devnet ticker board."), "Only submit on Devnet")
        let sendTab = app.descendants(matching: .any)["tab.send"]
        XCTAssertTrue(sendTab.waitForExistence(timeout: 90))
        sendTab.tap()

        let asset = app.descendants(matching: .any)["home.asset.\(ticker)"]
        XCTAssertTrue(asset.waitForExistence(timeout: 45), "The confirmed token should be available to send")
        asset.tap()

        let recipientField = app.descendants(matching: .any)["send.cate20.recipient"]
        XCTAssertTrue(recipientField.waitForExistence(timeout: 30))
        recipientField.tap()
        recipientField.typeText(recipient)

        let amountField = app.descendants(matching: .any)["send.cate20.amount"]
        amountField.tap()
        amountField.typeText("1")

        let review = app.buttons["send.cate20.review"]
        XCTAssertTrue(review.isEnabled)
        review.tap()
        let confirm = app.alerts.buttons["Send"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 20))
        confirm.tap()
        let outcome = app.staticTexts.matching(NSPredicate(
            format: "label BEGINSWITH %@ OR label BEGINSWITH %@ OR label == %@",
            "Submitted transaction ", "Error:", "Sends travel the NYM mixnet. Waiting for it."
        )).firstMatch
        XCTAssertTrue(outcome.waitForExistence(timeout: 45), "The transfer should return a send result")
        XCTAssertTrue(outcome.label.hasPrefix("Submitted transaction "),
                      "Transfer rejected: \(outcome.label.prefix(180))")
    }
}

/// Imports the Devnet fixture through the simulator pasteboard without test arguments or source literals.
final class Cate20DevnetSeedImportUITests: XCTestCase {
    @MainActor
    func testImportExistingDevnetSeed() throws {
        let environment = ProcessInfo.processInfo.environment
        guard environment["CATE20_LIVE_DEVNET_IMPORT_TEST"] == "1" else {
            throw XCTSkip("Existing Devnet seed import was not explicitly staged")
        }
        let expectedAddress = try XCTUnwrap(environment["CATE20_UI_EXPECTED_ADDRESS"])
        XCTAssertTrue(expectedAddress.hasPrefix("y"))
        let birthday = try XCTUnwrap(environment["CATE20_UI_BIRTHDAY"])
        XCTAssertNotNil(Int(birthday))

        let app = XCUIApplication()
        app.launch()
        let restore = app.descendants(matching: .any)["loadingapp.restorewalletseedufvk"]
        XCTAssertTrue(restore.waitForExistence(timeout: 90), "Use a clean simulator for the restore test")
        let server = app.descendants(matching: .any)["loadingapp.server"]
        XCTAssertTrue(server.waitForExistence(timeout: 20))
        server.tap()
        let devnet = app.descendants(matching: .any)["server.net.catecash-devnet"]
        XCTAssertTrue(devnet.waitForExistence(timeout: 20))
        devnet.tap()
        let done = app.descendants(matching: .any)["server.done"]
        XCTAssertTrue(done.waitForExistence(timeout: 20))
        done.tap()
        restore.tap()

        let seedInput = app.descendants(matching: .any)["import.seedufvkinput"]
        XCTAssertTrue(seedInput.waitForExistence(timeout: 20))
        seedInput.tap()
        seedInput.press(forDuration: 1.2)
        let paste = app.menuItems["Paste"]
        XCTAssertTrue(paste.waitForExistence(timeout: 10))
        paste.tap()
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let allowPaste = springboard.alerts.buttons["Allow Paste"]
        if allowPaste.waitForExistence(timeout: 3) {
            allowPaste.tap()
        }
        let birthdayInput = app.descendants(matching: .any)["import.birthdayinput"]
        XCTAssertTrue(birthdayInput.waitForExistence(timeout: 10))
        birthdayInput.tap()
        birthdayInput.typeText(birthday)
        let importButton = app.descendants(matching: .any)["import.button.ok"]
        XCTAssertTrue(importButton.isEnabled)
        importButton.tap()
        let finishImport = app.descendants(matching: .any)["namewallet.go"]
        XCTAssertTrue(finishImport.waitForExistence(timeout: 20))
        finishImport.tap()

        let receiveTab = app.descendants(matching: .any)["tab.receive"]
        XCTAssertTrue(receiveTab.waitForExistence(timeout: 120), "The restored Devnet wallet should open")
        receiveTab.tap()
        let addresses = app.descendants(matching: .any)["receive.addresses"]
        XCTAssertTrue(addresses.waitForExistence(timeout: 30))
        addresses.tap()
        let expectedRow = app.descendants(matching: .any)["addresslist.row.\(expectedAddress)"]
        XCTAssertTrue(expectedRow.waitForExistence(timeout: 30),
                      "The restored wallet should derive the existing public Devnet address")
    }
}
