# CATE-20 iOS Devnet GUI test, 2026-12-06

**Result:** Devnet token creation and token transfer completed. The tests used the dedicated project wallet on an iPhone 17 Pro simulator running iOS 26.3.1. The [GUI test source](../ios/ZingoUITests/ZingoUITests.swift) contains the import, creation, and transfer cases.

The import case restored the local ignored Devnet wallet through the app and found its index 0 address, `yPvGkHo36P4Nn5vjxv5sM3jP3rngvHiSH3v`. The app then showed **Synced** and **1.0 CATE** before creation. Recovery material entered through the simulator pasteboard and was cleared after import.

- `testImportExistingDevnetSeed` passed in 28.961 seconds.
- `testCreateFixedSupplyTokenOnDevnet` passed in 25.362 seconds. The app submitted ticker `IOSDVQ`; the relay indexed 42,000,000,000 tokens at eight decimals. [Creation transaction](https://scan-devnet.catecash.com/api/tx/ff14a3278a6f2f32500455c15373738476c1c5750154277bea2b491fefa7a9c5).
- `testSendTokenToDevnetReceiver` passed in 33.743 seconds. The app submitted a transfer of 1 IOSDVQ to the wallet's index 1 address, `yPbmJugVN3jtgNQWMmGHWnCoTnRiHMo14mZ`. The relay showed sender nonce 1, 41,999,999,999 IOSDVQ remaining at index 0, and [1 IOSDVQ at index 1](https://relay-devnet.catecash.com/balance/yPbmJugVN3jtgNQWMmGHWnCoTnRiHMo14mZ). [Transfer transaction](https://scan-devnet.catecash.com/api/tx/4f5582824393a465611198c37e3e8d0ac1b23cc7ee225049080fb5ceefdcc21e).

`bundle exec pod install` completed with 92 pods using the project's Ruby 3.3 environment. `xcodebuild build-for-testing` passed with the `Zingo` scheme, Release configuration, and `CODE_SIGNING_ALLOWED=NO`. Each focused case ran with `xcodebuild test-without-building -xctestrun ... -only-testing:ZingoUITests/<case>`. The temporary test run configuration held only network, ticker, public address, birthday, and opt-in settings; it was removed after testing. `git diff --check` passed. The creation and transfer transactions had 30 and 6 confirmations, respectively, at the final explorer check.

The public [Devnet relay status](https://relay-devnet.catecash.com/status) reported a caught-up index with no sync error, and balance responses reported protocol version 3. The public status has no build ID, so the deployed commit could not be verified. Read-only SSH with the documented service account was denied. Automatic approval review rejected a root SSH retry as an unrequested privilege escalation. A Mixnet Doctor headline did not render during a diagnostic retry; the final GUI transfer submitted and confirmed on chain.
