# iOS Devnet trade verification · December 16, 2026

Two independent test wallets exchanged one IOSDVQ base unit for 1,000 catemoto in the iPhone 17 Pro simulator. The DEX marked the trade complete after the relay applied the fill in block 79,092. The buyer recovered the same completed trade after an app restart. Switching to the seller wallet showed the same fill ID.

## Chain evidence

- [Buyer funding](https://scan-devnet.catecash.com/tx/d65d1312cefa76029aaafcd0fa3ff376fd198784dc01377a9fcc4b041308948b) added 5,000 catemoto before the baseline at height 79,067.
- [Seller intent and offer](https://scan-devnet.catecash.com/tx/ebc182e80a7771f202beafcafadd7c55b7b956c0c47dd8426cbdfc7d418c4b8e) used nonce 13 and expiry 79,167. The app waited for confirmation and acceptance before listing. Output 1 held the 2,000-catemoto anchor. The intent returned 99,844,000 in change and paid a 4,000 fee.
- [Buyer fill](https://scan-devnet.catecash.com/tx/07e8dd6d9af7ec4488df33459ccc7eba7650d188bfe446e886fb484260bc80a0) consumed the buyer funding output at index 0. The 5,000-catemoto payout returned the anchor and a second 2,000 seller input, plus the agreed 1,000 price. The buyer paid the price and a 4,000 fee with zero change.

## Wallet totals

| Wallet | CATE before | CATE after | IOSDVQ before | IOSDVQ after |
| --- | ---: | ---: | ---: | ---: |
| Seller | 0.99873 | 0.9987 | 41,999,999,999.99999995 | 41,999,999,999.99999994 |
| Buyer | 0.00007 | 0.00002 | 0.00000005 | 0.00000006 |

The seller totals include a second address with an unchanged 4,000 catemoto and 2 IOSDVQ. Independent checks compared the input transactions, output scripts, canonical block hash, DEX status and relay balance changes. The app discarded a stale preview during a tip change.

## Coverage

The seller listed with Rust revision `49e6e591a`. The buyer confirmed with [the updated bindings](https://github.com/catecash/zingolib/releases/tag/ios-binding-361cb0d0a) at `361cb0d0a`, which count small unspent outputs in wallet totals. The final fixed footer was checked separately using synthetic reviews on iPhone SE and iPhone 17 Pro Max simulators. The review details scroll above the button on smaller screens.

Automated tests cover expiry, spent inputs, stale relay data, insufficient funding, wallet switches and reorganization. The live swap exercised successful settlement and restart. No live reorganization was induced.
