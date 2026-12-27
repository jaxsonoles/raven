# TestFlight setup: Expo SDK 58 from Linux to one iPhone

Last checked: 2026-12-15. Every claim links the official page it came from. Expo
now labels its services "Expo Build / Expo Submit / Expo Update (formerly EAS ...)"
on its [pricing page](https://expo.dev/pricing); the CLI is still `eas`.

## Raven: the short version

`app/app.json` and `app/eas.json` are already set up (bundle id
`com.jaxsonoles.raven`, camera and photo permissions, export-compliance flag,
build numbers). If you fork this, use your own bundle id, Expo `projectId` and
`ascAppId`. `npx expo-doctor` passes. What's left needs your Apple login:

```sh
cd raven/app   # from wherever you cloned the repo
eas whoami            # the Expo account that will own the app; `eas login` to switch
eas init              # creates the project and writes its id to app.json; commit that
eas update:configure  # optional: lets JS-only changes skip a new build
eas build --platform ios --profile production --auto-submit   # asks for your Apple login the first time
```

Then in App Store Connect > TestFlight, add yourself to an internal group and
install from the TestFlight app. With Tailscale on, run `python -m raven pair`
on the server and scan the second code with the iPhone camera.

## 0. What you need

- A paid Apple Developer Program membership ($99/yr). Required to build for the
  App Store ([Expo: Create your first build](https://docs.expo.dev/build/setup/)).
- A free Expo account. Builds are available on the Free plan
  ([Expo: Create your first build](https://docs.expo.dev/build/setup/)).
- No Mac. Each iOS build runs on a fresh macOS VM on Expo's servers with Xcode and
  Fastlane installed; your machine only runs EAS CLI and uploads the project
  ([Expo: iOS build process](https://docs.expo.dev/build-reference/ios-builds/)).
- Node 22.13+ (SDK 58 is React Native 0.88, minimum Node 22.13.x; the app needs
  iOS 16.4+, and Expo's builders use Xcode 26.4+)
  ([Expo: SDK reference v58](https://docs.expo.dev/versions/latest/)).
- The iPhone has the TestFlight app installed and is signed in with the Apple
  Account that will be the tester
  ([Apple: Add internal testers](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/)).

## 1. Command sequence

```sh
# one-time tooling
npm install --global eas-cli          # or: npx eas-cli@latest <cmd>
eas login
eas whoami

# in the app directory
eas init                               # create or link the EAS project (writes projectId)
eas build:configure                    # creates eas.json
npx expo install expo-updates          # for OTA JS updates (section 10)
eas update:configure                   # writes runtimeVersion and updates.url

# first iOS store build + upload to TestFlight in one go
eas build --platform ios --profile production --auto-submit

# ...or as two steps
eas build --platform ios --profile production
eas submit --platform ios --latest --groups "Me" --what-to-test "First build"

# JS-only change later, no new binary
eas update --channel production --message "Fix X" --environment production
```

Sources: `npm install`/`eas login`/`eas build:configure`
([Expo: Create your first build](https://docs.expo.dev/build/setup/));
`eas init`, `--auto-submit`, `--latest`, `--groups`, `--what-to-test`
([Expo: EAS CLI reference](https://docs.expo.dev/eas/cli/));
`eas submit --platform ios` and `--groups ... --what-to-test`
([Expo: Submit to TestFlight](https://docs.expo.dev/submit/testflight/));
`expo-updates`, `eas update:configure`, `eas update ... --environment`
([Expo: Get started with EAS Update](https://docs.expo.dev/eas-update/getting-started/)).

Shortcut: `npx testflight` creates credentials, runs a production build and
submits it for internal testing in one command
([Expo: Submit to TestFlight](https://docs.expo.dev/submit/testflight/)).
The explicit steps above are easier to debug.

## 2. Bundle identifier and app config

Set a bundle id in `app.json`. You make it up, but it must be unique on the App
Store ([Expo: app config `ios.bundleIdentifier`](https://docs.expo.dev/versions/latest/config/app/);
[Expo: Submit to iOS stores](https://docs.expo.dev/submit/ios/)). Changing it
later means a different app in App Store Connect, so pick it once.

```json
{
  "expo": {
    "name": "Raven",
    "version": "1.0.0",
    "ios": {
      "bundleIdentifier": "com.example.raven",
      "config": { "usesNonExemptEncryption": false },
      "infoPlist": {
        "NSLocalNetworkUsageDescription": "Raven connects to your home server on this network."
      }
    },
    "plugins": [
      ["expo-camera", {
        "cameraPermission": "Raven uses the camera to photograph meals and progress.",
        "microphonePermission": false
      }],
      ["expo-image-picker", {
        "photosPermission": "Raven lets you pick photos of meals and progress."
      }]
    ]
  }
}
```

Build numbers: let EAS manage them so every upload is unique. Set
`cli.appVersionSource: "remote"` and `autoIncrement: true` on the production
profile; the app-config `buildNumber` is then ignored
([Expo: App version management](https://docs.expo.dev/build-reference/app-versions/)).

```json
{
  "cli": { "appVersionSource": "remote" },
  "build": {
    "production": { "autoIncrement": true, "channel": "production" }
  },
  "submit": {
    "production": { "ios": { "ascAppId": "1234567890" } }
  }
}
```

`channel` on a build profile is what EAS Update targets
([Expo: Get started with EAS Update](https://docs.expo.dev/eas-update/getting-started/)).
`autoIncrement` is not supported with the `nativeVersion` runtime policy; use
`appVersion` or `fingerprint`
([Expo: App version management](https://docs.expo.dev/build-reference/app-versions/)).

Note on `microphonePermission: false`: the Expo docs show the plugin keys
`cameraPermission`, `microphonePermission`, `recordAudioAndroid`
([Expo: Camera](https://docs.expo.dev/versions/latest/sdk/camera/)); passing
`false` to omit the mic string is not confirmed on the page I read. If you
don't record video with sound, verify the generated Info.plist in the build log.

## 3. Credentials (certificate, provisioning profile)

On the first `eas build --platform ios`, sign in with your Apple Developer
account when prompted and EAS CLI creates the distribution certificate and
provisioning profile and stores them on Expo's servers
([Expo: Create your first build](https://docs.expo.dev/build/setup/);
[Expo: iOS build process](https://docs.expo.dev/build-reference/ios-builds/)).

Facts worth knowing
([Expo: App credentials](https://docs.expo.dev/app-signing/app-credentials/)):

- Distribution certificate: account-wide, max 3 per account.
- Provisioning profile: per app, expires after 12 months; the next
  `eas build -p ios` makes a new one.
- Push key (APNs): account-wide, max 2, does not expire.
- `eas credentials` inspects or clears them. Clearing there removes them from
  Expo only, not from Apple.

Capabilities in `ios.entitlements` are synced to the Apple Developer portal on
each build; after a capability change, profiles are regenerated
([Expo: iOS capabilities](https://docs.expo.dev/build-reference/ios-capabilities/)).

## 4. App Store Connect app record and API key

**App record.** `ascAppId` is the numeric "Apple ID" under App Store Connect >
Apps > your app > App Information > General Information
([Expo: Submit to iOS stores](https://docs.expo.dev/submit/ios/)). The eas.json
reference says setting `ascAppId` "results in skipping the app creation step",
and lists `appName`, `sku`, `language`, `companyName` for that step
([Expo: eas.json reference](https://docs.expo.dev/eas/json/)), which implies
`eas submit` will create the record if you omit it. To be safe, create the app
yourself in App Store Connect (New App, pick the bundle id) and paste its id
into `ascAppId`.

**API key (so submit never asks for Apple ID / 2FA).** Easiest path: run
`eas credentials --platform ios`, choose the `production` profile, then
"App Store Connect: Manage your API Key" > "Set up your project to use an API Key
for Expo Submit" ([Expo: Submit to iOS stores](https://docs.expo.dev/submit/ios/)).

Bring your own key instead
([Apple: App Store Connect API](https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api/)):

- Team key: Users and Access > Integrations > Team Keys > Generate. Account
  Holder or Admin only, and the Account Holder must first request API access.
- Individual key: your name > Edit Profile > Individual API Key > Generate.
  One active per user.
- The `.p8` file downloads once. Keep it out of git.

Then in eas.json `submit.production.ios`: `ascApiKeyPath`, `ascApiKeyId`, and
`ascApiKeyIssuerId` (omit the issuer for an individual key)
([Expo: Submit to iOS stores](https://docs.expo.dev/submit/ios/);
[Expo: eas.json reference](https://docs.expo.dev/eas/json/)).
For non-interactive runs set `EXPO_TOKEN`; `--non-interactive` fails if no key
is assigned ([Expo: Submit to iOS stores](https://docs.expo.dev/submit/ios/)).

## 5. Internal testers (one person)

- Internal testers must be App Store Connect users on your team; up to 100
  ([Apple: TestFlight overview](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/);
  [Apple: Add internal testers](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/)).
  As the Account Holder you already qualify.
- Create the group once: Apps > your app > TestFlight > "+" next to Internal
  Testing > name it (e.g. `Me`) > optionally "Enable automatic distribution" >
  Invite Testers > tick yourself
  ([Apple: Add internal testers](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/)).
- Internal testing needs no Beta App Review; builds appear after processing,
  usually 5-10 minutes; `--groups` accepts only internal group names
  ([Expo: Submit to TestFlight](https://docs.expo.dev/submit/testflight/)).
- The tester gets an email and installs from the TestFlight app
  ([Apple: Add internal testers](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/)).
- External testers (people not on your team, up to 10,000) need Beta App Review
  on the first build of each version
  ([Expo: Submit to TestFlight](https://docs.expo.dev/submit/testflight/)).

## 6. The 90-day expiry

A TestFlight build is testable for up to 90 days from upload; after that it
stops working for testers, even if you also submitted it to the App Store
([Apple: TestFlight overview](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/);
[Expo: Submit to TestFlight](https://docs.expo.dev/submit/testflight/)).

Consequence for a personal app: EAS Update can change JS for months, but the
binary underneath still dies at day 90. Put a calendar reminder at ~day 80 and
run `eas build --platform ios --auto-submit` again. That costs one of the
monthly free builds (section 9).

## 7. Export compliance flag

Every version upload asks encryption questions unless the Info.plist answers
them. Set `ITSAppUsesNonExemptEncryption` to `NO` if the app, including linked
libraries, uses no encryption or only exempt encryption; HTTPS through the OS
(URLSession) is typically exempt, proprietary encryption is not
([Apple: Complying with encryption export regulations](https://developer.apple.com/documentation/security/complying-with-encryption-export-regulations)).

In Expo: `ios.config.usesNonExemptEncryption: false` sets that key in the built
Info.plist ([Expo: app config](https://docs.expo.dev/versions/latest/config/app/)).
Apple also notes that apps using exempt encryption may owe a year-end
self-classification report to the U.S. government (BIS)
([Apple: Complying with encryption export regulations](https://developer.apple.com/documentation/security/complying-with-encryption-export-regulations)).
For a TestFlight-only personal app that is not distributed on the App Store this
rarely matters, but the flag removes the per-build prompt.

## 8. Privacy strings (camera, photos, local network)

A missing usage string means the permission request fails. Permission changes
need a new binary, not an update
([Expo: EAS Update introduction](https://docs.expo.dev/eas-update/introduction/)),
so add every string you might need before the first build.

| Need | Info.plist key | Set it with |
|---|---|---|
| Camera | `NSCameraUsageDescription` | `expo-camera` plugin `cameraPermission` ([Expo: Camera](https://docs.expo.dev/versions/latest/sdk/camera/)) or `expo-image-picker` `cameraPermission` |
| Mic (video with sound) | `NSMicrophoneUsageDescription` | `microphonePermission` on either plugin |
| Photo library | `NSPhotoLibraryUsageDescription` | `expo-image-picker` plugin `photosPermission` ([Expo: ImagePicker](https://docs.expo.dev/versions/latest/sdk/imagepicker/)) |
| Local network | `NSLocalNetworkUsageDescription` | `ios.infoPlist` (no plugin) ([Expo: app config `ios.infoPlist`](https://docs.expo.dev/versions/latest/config/app/)) |

Local network details from
[Apple TN3179](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy):

- Any outgoing TCP connection to a local-network address (Wi-Fi/Ethernet subnet,
  e.g. `http://192.168.1.10:8000`) triggers the Local Network prompt, through
  every API including URLSession, so React Native `fetch` to a LAN IP counts.
- Resolving `.local` names and all Bonjour operations also need it; Bonjour also
  needs `NSBonjourServices`.
- VPN interfaces are not "local network". Reaching the server over a VPN
  address (e.g. a Tailscale IP) does not need the permission; reaching it by
  LAN IP on home Wi-Fi does.
- The first request may be denied before the user answers the prompt; retry.
- Reset for testing by deleting the app.

## 9. EAS free tier limits

From the [Expo pricing page](https://expo.dev/pricing), Free plan:

- Builds: 15 iOS and 15 Android; quotas reset monthly and Free accounts
  cannot incur overages ([Expo: Plans and billing](https://docs.expo.dev/billing/plans/)).
- Queue: low priority, waits can exceed 90 minutes at peak.
- Build timeout: 45 minutes.
- Updates: 1,000 monthly active users, no overage on Free.
- Submit: allowed to both stores; no quota listed.

For one user, the real constraints are queue time and the 15 iOS builds/month.
Use `eas update` for JS changes to save builds.

## 10. EAS Update for JS-only changes

- Can update: JS, styling, images. Cannot: native code or native dependencies,
  permissions, Expo SDK version
  ([Expo: EAS Update introduction](https://docs.expo.dev/eas-update/introduction/)).
- Publish: `eas update --channel production --message "..." --environment production`;
  `--environment` is required on SDK 55+
  ([Expo: Get started with EAS Update](https://docs.expo.dev/eas-update/getting-started/)).
- Release builds download in the background and apply on next launch; force-quit
  and reopen up to twice to see it
  ([Expo: Get started with EAS Update](https://docs.expo.dev/eas-update/getting-started/)).
- `runtimeVersion` decides which builds accept an update. `fingerprint` changes
  automatically when anything native changes (safest, more rebuilds);
  `appVersion` follows `version` and breaks if you forget to bump after a native
  change. Whenever native code changes, build first, then publish updates
  ([Expo: Runtime versions](https://docs.expo.dev/eas-update/runtime-versions/)).

Rule of thumb: added a package with native code, a permission string, a plugin,
or bumped SDK? `eas build`. Only changed `.ts/.tsx` or assets? `eas update`.

## 11. Claude subscription via `claude -p` vs an API key

**Question:** may one person power their own private app by calling `claude -p`
on their own server, logged in with their own Claude subscription, instead of
using an Anthropic API key? What changes if other people use the app?

### What the official sources say

- Claude Code on Free/Pro/Max/Ultra is governed by the Consumer Terms; Team,
  Enterprise and API use by the Commercial Terms
  ([Claude Code: Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)).
- OAuth (subscription login) "is intended exclusively for purchasers of" those
  plans and "designed to support ordinary use of Claude Code and other native
  Anthropic applications". "Developers building products or services that
  interact with Claude's capabilities, including those using the Agent SDK,
  should use API key authentication". Anthropic does not permit developers "to
  route requests through Free, Pro, Max, or Ultra plan credentials on behalf of
  their users", and reserves the right to enforce without notice
  ([Claude Code: Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)).
- Advertised Pro/Max/Ultra limits "assume ordinary, individual usage of Claude
  Code and the Agent SDK"
  ([Claude Code: Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)).
- Anthropic documents `claude setup-token`, a one-year OAuth token that
  "authenticates with your Claude subscription", for "CI pipelines, scripts, or
  other environments where interactive browser login isn't available"
  ([Claude Code: Authentication](https://code.claude.com/docs/en/authentication)).
- `claude -p` is documented as "the Agent SDK via the CLI"
  ([Claude Code: Run programmatically](https://code.claude.com/docs/en/headless)),
  and the Agent SDK overview says use of the SDK is governed by the Commercial
  Terms and that third-party developers may not offer claude.ai login or rate
  limits in their products
  ([Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview)).
- Consumer Terms: no access "through automated or non-human means" except via
  an API key "or where we otherwise explicitly permit it"; you may not share
  credentials or "make your Account available to anyone else"
  ([Anthropic Consumer Terms](https://www.anthropic.com/legal/consumer-terms)).
- `claude --bare -p` does not use the subscription at all; it needs
  `ANTHROPIC_API_KEY` or `apiKeyHelper`
  ([Claude Code: Run programmatically](https://code.claude.com/docs/en/headless)).
  If `ANTHROPIC_API_KEY` is set, `-p` always uses it over the subscription
  ([Claude Code: Authentication](https://code.claude.com/docs/en/authentication)).

### Answer: you alone

Running the unmodified `claude` binary on your own server, signed in with your
own subscription (or a `setup-token` token), for a private app only you use,
fits the documented intent: Anthropic explicitly provides subscription tokens
for scripts, and nobody else's requests pass through your credentials. No
source names "a personal app backend" as allowed or forbidden, so this is a
reading, not an explicit grant. Two caveats from the sources: the volume must
stay "ordinary, individual usage" (you share the plan's limits with your normal
Claude use), and the Agent SDK page frames programmatic products as API-key /
Commercial Terms territory. If the app becomes a real product, or you want
certainty, switch to an API key or ask Anthropic sales, which the compliance
page offers for "questions about permitted authentication methods"
([Claude Code: Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)).

### Answer: if other people use the app

It is no longer allowed on your subscription. Their requests would be "routed
through" your plan credentials "on behalf of" users, which the Claude Code terms
forbid, and the Consumer Terms forbid making your account available to anyone
else ([Claude Code: Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance);
[Anthropic Consumer Terms](https://www.anthropic.com/legal/consumer-terms)).
The options are:

1. An Anthropic API key from the [Claude Console](https://platform.claude.com/),
   billed to you under the Commercial Terms. Keeping the key on your server for
   your own authorized users is allowed as long as you don't resell or
   intermediate it
   ([Claude Code: Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)).
2. Each user signs in with their own Anthropic credentials through Anthropic's
   own flow; you may not collect or store their claude.ai tokens
   ([Claude Code: Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)).

For Raven: if friends get TestFlight builds (external testing, section 5),
the backend must move to an API key at the same time.

## Unverified or inferred in this doc

- `eas submit` auto-creating the App Store Connect app is inferred from the
  `ascAppId` field description, not stated outright.
- `microphonePermission: false` to drop the mic string is not on the page read.
- Free-plan "15 builds" is from the pricing page; "monthly" reset is from the
  billing plans page.
