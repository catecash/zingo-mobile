# CATE-20 Devnet DEX live rejection checks (deprecated), 2026-12-07

The checklist and seller rejection evidence were migrated to the [Catecash Roadmap](https://github.com/orgs/catecash/projects/1). The [iOS DEX native call exposure item](https://github.com/orgs/catecash/projects/1?pane=issue&itemId=331684294) is the current record.

## Altered seller offer

The Release iOS simulator test sent a signed offer with `payout_zat` increased by one after wallet signing. The local one-shot test harness stored the live DEX response in `Documents/dex-live-rejection.json`, then cleared its mutation flag. The saved response was:

```json
{"path":"/offers","httpStatus":400,"body":{"error":"intent_offer_mismatch"}}
```

The response file's SHA-256 was `fe73f46318dd9058bf9f4e8c0be0060a12a5c50dca3fe6c0af7a8a24d906daeb`. The flag file contained `none` after the rejection. The simulator was `Catecash Devnet CATE20 GUI` (`BACDAB2D-3FAB-4373-98F7-443FCD4C9DA3`, iPhone 17 Pro, iOS 26.3.1). The accepted intent ID was `cd8e03807e8a865c2f6d104a6d475063b4ab0c1c379a471af94fbdbb775eb36c`.

The XCUITest `Cate20DexLiveUITests.testRetryAcceptedSellerOffer` asserted that the app displayed “The DEX rejected the trade request.” It also asserted that “Your signed offer is open on the DEX.” was absent after the rejection. The run printed `CATE20_OFFER_REJECTION_VISIBLE` and passed with one test and zero failures. The result bundle is `/private/tmp/cate20-live-offer-one-shot.xcresult`; the command log is `/private/tmp/cate20-live-offer-one-shot.log`. The test then retried the unchanged offer after the flag cleared and displayed the offer-open message.

This run used temporary, uncommitted test edits in the local `source/zingo-mobile` dev checkout at `edce28c62091e9f7e8f0c986785292ff50234e8c`. The result verifies the live simulator flow under that test harness. It does not establish a clean PR-branch build. The DEX offer state was not independently sampled at the instant of rejection; the DEX response and app assertion establish the rejection and closed UI state.
