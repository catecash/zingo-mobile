# Catecash 1.4 release notes

Version 1.4, build 348, updates the existing Catecash iOS app and adds its first Apple Watch companion. The production iOS bundle ID remains `com.catecash.wallet`. The Watch bundle ID is `com.catecash.wallet.watchkitapp`.

## App changes

- View CATE-20 balances, transfer tokens, and create a fixed-supply token on supported Catecash networks.
- Browse Catecash intent swap offers and review a CATE-for-token trade before submission.
- See the paired iPhone wallet's CATE balance on Apple Watch.
- Use the revised Send flow and wallet screens. The retired Solana/Catecoin SPL swap is absent from the release navigation.

## Mainnet service

The Mainnet wallet gateway is `https://wallet.catecash.com:443`. The public token relay and intent DEX routes are available at `https://relay.catecash.com`. The relay is configured to accept intent records from block 80,311. At the release submission checkpoint, the relay tip had not reached that block and `/dex/offers` returned an empty list. A funded Mainnet swap had not been completed.

An accepted sell intent is a relay accounting rule. Through its expiry, a competing same-ticker inscription can confirm and consume a native CATE fee, while the relay ignores its token transfer. The wallet warns before such a transfer.

## App Store submission

The signed IPA was built locally from mobile `dev` commit `1fecb392b759129942bbfc263e7bdc3abb1807bd`. Its SHA-256 is `9b200302d165d9b685ccfd11b39024156eeef2b4eb6c3cc856ab0c5bb4949714`. Xcode uploaded build 348 to the existing App Store Connect app on December 17, 2026. Apple accepted iOS 1.4 and its embedded Watch app for review at 2:39 p.m. Pacific, submission `bb25a656-9e40-47e5-854f-13ca000b09a2`. The status was **Waiting for Review** when recorded. App Store Connect is set to release version 1.4 automatically after approval.

The submitted page has fresh Mainnet iPhone Receive and Server screenshots and a Watch balance screenshot. Its two iPad screenshots are older captures. Fresh iPad, Swap, and token creation captures were withheld because their simulator views were incomplete or showed connection and capture artifacts. Replace them with clean captures in a later listing update.

The local Mainnet vault wallet was copied into the ignored project wallet directory for sync. The copy reached block 80,286 and showed 4,999.99664 spendable CATE in Ironwood. The sync was stopped when its Nym proxy used substantial CPU. The original vault wallet stayed unchanged. No Mainnet test transaction or funded swap was sent during this release pass.
