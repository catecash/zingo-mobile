# CATE-20 iOS Devnet Step 3 evidence, 2026-12-08

This file records the funded seller and buyer app runs for the [iOS DEX native call project item](https://github.com/orgs/catecash/projects/1?pane=issue&itemId=331684294). The project item tracks the remaining work. The test wallet files and signing material stayed in ignored local storage.

## Runs and app screens

All three focused tests used the `Zingo` Release iOS simulator build. Each Xcode result reported one passed test and zero failures.

| Case | Simulator | Result bundle | Log | Screen evidence |
| --- | --- | --- | --- | --- |
| `Cate20DexLiveUITests.testFreshSellerOfferRejectionWithDexSnapshot` | Seller `BACDAB2D-3FAB-4373-98F7-443FCD4C9DA3` | `/private/tmp/cate20-offer-paused-snapshot-20261208-r4.xcresult` | `/private/tmp/cate20-offer-paused-snapshot-20261208-r4.log` | The app showed “The DEX rejected the trade request.” The test checked that the offer-open message was absent before retry. The unchanged retry then showed “Your signed offer is open on the DEX.” |
| `Cate20DexLiveUITests.testBuyerRejectsDexFillThroughProxy` | Buyer `78357811-AA82-4DF1-A942-CA4A1EF12DDA` | `/private/tmp/cate20-buyer-distinct-rejection-20261208-r2.xcresult` | `/private/tmp/cate20-buyer-distinct-rejection-20261208-r2.test.log` | The app showed “The DEX rejected the trade request.” The test checked that neither the buyer status nor “Trade complete” appeared. |
| `Cate20DexLiveUITests.testBuyerSubmitsUnalteredOpenOffer` | Same buyer simulator | `/private/tmp/cate20-buyer-unaltered-fill-20261208-r3.xcresult` | `/private/tmp/cate20-buyer-unaltered-fill-20261208-r3.test.log` | The app showed “Fill broadcast; waiting for confirmation.” |

`xcrun xcresulttool export attachments` produced empty manifests for all three result bundles. These runs have no saved screenshots. The table uses XCUITest screen checks and log markers as the screen record. No trade was rerun to create screenshots.

## Offer and response timeline

The seller intent and offer ID was `8bee9a97fd53e3f9718d29f777a1e6ce4e8f4d17ea145d4d6dc3de6338f6228a`. The accepted Devnet intent offered one IOSDVQ base unit for 1,000 catemoto and expired at height 60,000.

| UTC time | Observed result |
| --- | --- |
| 2026-12-08 23:10:03 | Seller app saved `POST /offers` HTTP 400 `intent_offer_mismatch` in `Documents/dex-live-rejection.json`. Its one-use flag changed to `none`. |
| 2026-12-08 23:10:10 | During the pause before retry, `GET /dex/offers/{id}` returned HTTP 200 `awaiting_signature`. The offer-open message was absent. |
| 2026-12-08 23:10:48 | The unchanged seller retry opened the offer. `GET /dex/offers/{id}` returned HTTP 200 `open`. |
| 2026-12-09 00:21:10.691 | The controlled buyer test proxy changed `rawHex` to `zz` and forwarded `POST /dex/offers/{id}/fill` to the live Devnet DEX. The upstream returned HTTP 400 `invalid_raw_transaction`. The one-use buyer flag changed to `none`. The proxy saved the response metadata at `/private/tmp/cate20-buyer-distinct-rejection-20261208-r2.proxy-evidence.json`. |
| 2026-12-09 00:47:05 | A DEX query returned HTTP 200 `open` with no fill transaction ID. The buyer public CATE balance was 6,000 catemoto in the pre-rejection and pre-valid-fill snapshots. |
| 2026-12-09 01:00:16 | The buyer app submitted an unchanged fill. Its saved `Documents/dex-live-response.json` records HTTP 200 `broadcast` and transaction [`79996da8bdf137e7c4390219197a42818260a5af41832f0904766d10abfc0e97`](https://scan-devnet.catecash.com/api/tx/79996da8bdf137e7c4390219197a42818260a5af41832f0904766d10abfc0e97). The r3 test passed. |
| 2026-12-09 01:30 | The explorer reported at least 56 confirmations for that fill. `GET /dex/offers/{id}/status` returned `complete`. Relay `GET /intent/{id}` returned `filled` with the same fill transaction ID. Relay `/status` had scanned to its tip with no sync error. |

The rejection and the valid fill were separate requests. The DEX returned 400 for the rejected request, kept the offer open through the later status check, and recorded the fill ID only after the valid request. The buyer balance and explorer transaction list were unchanged between rejection and the valid fill. Those records support that the rejected request produced no broadcast transaction.

## Chain, relay, and balances

The confirmed fill spent seller intent outputs `8bee9a97…f6228a:1` (2,000 catemoto) and `:2` (5,000), plus buyer funding output `f8465bf0d8257917b6659bf5deeb5ff1e60e427a214795e1ee41a22d3cbfbe2e:0` (5,000). It paid 8,000 catemoto to seller address `yPbmJugVN3jtgNQWMmGHWnCoTnRiHMo14mZ`. The output includes the 7,000 seller inputs and the exact 1,000-catemoto price. The transaction fee was 4,000 catemoto. The relay attributed one IOSDVQ base unit to buyer `yPgMJDFwuwJnF4EtmA3qxB7oP6ED5CYzBkC` and linked the fill to this intent.

| Address and asset | Before buyer rejection | Before valid fill | After valid fill |
| --- | ---: | ---: | ---: |
| Buyer `yPgMJDF…5CYzBkC`, CATE catemoto | 6,000 | 6,000 | 1,000 |
| Buyer `yPgMJDF…5CYzBkC`, IOSDVQ base units | Earlier project record: 2 | 2 inferred from unchanged balance and no intervening fill | 3 |
| Seller offer address `yPbmJug…14mZ`, CATE catemoto | The offer held two inputs totaling 7,000 | Same two offer inputs | 8,000 |
| Seller offer address `yPbmJug…14mZ`, IOSDVQ base units | No timestamped snapshot saved | No timestamped snapshot saved | 200,000,000 |
| Seller funding address `yPvGkHo…vHiSH3v`, CATE catemoto | No timestamped snapshot saved | No timestamped snapshot saved | 99,905,000 |

The buyer's public explorer transaction list added only the later valid fill during this interval. The seller's index 0 address lists buyer funding transaction `f8465bf0…cbfbe2e` as its latest transaction. That funding spent `cdd742e0…8a073ff:2` worth 99,902,000 catemoto. It returned 99,894,000 change to the seller and sent 5,000 to the buyer, leaving a 3,000-catemoto funding fee. The seller offer address's two 7,000-catemoto outputs became the valid fill's 8,000-catemoto payout. No timestamped seller balance snapshot was retained for the rejection instant, so the seller-side comparison uses the exact chain inputs and output.

## Reproduce the read-only checks

The result files and simulator app data are local artifacts. The public transaction and status URLs remain available after a workspace cleanup.

```sh
xcrun xcresulttool get test-results summary --path /private/tmp/cate20-offer-paused-snapshot-20261208-r4.xcresult --format json
xcrun xcresulttool get test-results summary --path /private/tmp/cate20-buyer-distinct-rejection-20261208-r2.xcresult --format json
xcrun xcresulttool get test-results summary --path /private/tmp/cate20-buyer-unaltered-fill-20261208-r3.xcresult --format json
rg 'CATE20_OFFER_REJECTION_VISIBLE|CATE20_DEX_AT_REJECTION|CATE20_DEX_AFTER_RETRY' /private/tmp/cate20-offer-paused-snapshot-20261208-r4.log
rg 'CATE20_BUYER_DEX_REJECTION_VISIBLE' /private/tmp/cate20-buyer-distinct-rejection-20261208-r2.test.log
rg 'CATE20_BUYER_UNALTERED_SUBMITTED' /private/tmp/cate20-buyer-unaltered-fill-20261208-r3.test.log
cat /private/tmp/cate20-buyer-distinct-rejection-20261208-r2.proxy-evidence.json
curl -fsS https://relay-devnet.catecash.com/dex/offers/8bee9a97fd53e3f9718d29f777a1e6ce4e8f4d17ea145d4d6dc3de6338f6228a/status
curl -fsS https://relay-devnet.catecash.com/intent/8bee9a97fd53e3f9718d29f777a1e6ce4e8f4d17ea145d4d6dc3de6338f6228a
curl -fsS https://relay-devnet.catecash.com/status
curl -fsS https://scan-devnet.catecash.com/api/tx/79996da8bdf137e7c4390219197a42818260a5af41832f0904766d10abfc0e97
curl -fsS https://scan-devnet.catecash.com/api/address/yPgMJDFwuwJnF4EtmA3qxB7oP6ED5CYzBkC
curl -fsS https://scan-devnet.catecash.com/api/address/yPbmJugVN3jtgNQWMmGHWnCoTnRiHMo14mZ
```

The `GET /dex/offers/{id}/status` endpoint refreshes chain and relay accounting. A plain `GET /dex/offers/{id}` can show the stored `broadcast` row until that refresh runs. The historical pre-retry and post-rejection `open` checks are recorded in the local logs and project item.

The high-level project item remains In Progress for the remaining code and test changes.
