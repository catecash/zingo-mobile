# Catecash iOS release assets

The iOS target uses `ios/Zingo/Images.xcassets/AppIcon-Catecash.appiconset`. Its 1024 × 1024 source is `assets/catecash/app-icon.png`. The icon is an opaque RGB PNG and the asset catalog contains the required iPhone and iPad sizes.

The tracked screenshot set predates version 1.4. The submitted App Store page uses fresh Mainnet iPhone Receive and Server captures and a Watch balance capture. Its iPad images remain older. See [release notes](RELEASE_NOTES_1.4.md) for the submission status and screenshot limits. Keep seed phrases and viewing keys out of screenshots.

The text in `metadata/en-US` describes the Mainnet wallet and is saved in App Store Connect. `app-store-connect.md` records the remaining fields and checks. The wallet privacy policy is live at `https://catecash.com/privacy/`.

The production Xcode target uses `com.catecash.wallet`, version 1.4, build 348, and supports iPhone and iPad. The Watch companion uses `com.catecash.wallet.watchkitapp` with the same version and build. The separate Beta configuration keeps `org.catecash.devnet.beta`. Check both production targets before archiving.

The icon has a centered green shield. The tracked screenshots still show Devnet and must not replace the submitted Mainnet captures.

References: https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications and https://developer.apple.com/app-store/review/guidelines/
