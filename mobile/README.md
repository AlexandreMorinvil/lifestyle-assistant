# Lifestyle Assistant — Android Tablet App (Capacitor)

This folder wraps the offline-first web client (`../public`) into a native Android APK using **Capacitor**, keeping the Node.js server completely zero-dependency.

## Prerequisites

* **Node.js 24+** for the Capacitor CLI. Use `nvm use` inside `mobile/` with a compatible version manager.
  The server still supports Node 22.13+.
* **Android Studio 2026.1.4+**, or the command-line tools, with the toolchain below
* **Tailscale** installed and signed in on your Android tablet (same tailnet as your GCP server)

### Toolchain

These are the versions CI builds with (`.github/workflows/android.yml`). Other versions may work, but these are
known to.

| Tool | Version | Where it is set |
| --- | --- | --- |
| JDK | 21 (Temurin) | Your machine (`JAVA_HOME`); Android Studio's bundled JDK 21 also works |
| Android SDK platform | 37 (`platforms;android-37.0`, build tools `37.0.0`); `minSdkVersion` 26 | `android/variables.gradle` |
| Android Gradle Plugin | 9.4.1 | `android/build.gradle` |
| Gradle | 9.9.4, downloaded by the wrapper | `android/gradle/wrapper/gradle-wrapper.properties` |
| Capacitor | 9 | `package.json` (the lockfile pins the exact versions) |

The app's `versionName` and `versionCode` are written by `npm run sync-version` in the project root, from the root
`package.json` (2.1.0 becomes `versionCode` 20100). Do not edit them in `android/app/build.gradle`.

## First-Time Setup

The native Android project (`mobile/android/`) is already committed, so you only need to install the Capacitor
packages and copy the web assets into it. Run these commands from the `mobile/` folder:

```powershell
cd mobile
npm.cmd ci
npm.cmd run cap:sync
```

*(In bash/macOS/Linux, use `npm` instead of `npm.cmd`. `npm run cap:add:android` is only needed if you delete
`mobile/android/` and want to regenerate it; the custom Java sources under `app/src/main/java/` would then need to be restored.)*

The release and debug deploy scripts in `mobile/scripts/` (`deploy-android*.bat`, `deploy-android.ps1`) are Windows-only; on other platforms
use Option 2 or Option 3 below.

## Building & Installing on Your Tablet

### Option 1: One-Click Deploy Script (Fastest)

Connect your Android phone or tablet via USB (with **USB debugging** enabled) and either:
* Double-click `mobile/scripts/deploy-android.bat` (or run `npm.cmd run deploy:android` in `mobile/`) for a **debug** build, or
* Double-click `mobile/scripts/deploy-android-release.bat` (or run `npm.cmd run deploy:android:release` in `mobile/`) for a signed **release** build (see **Release Signing Setup** below).

You can also pass flags directly to `mobile\scripts\deploy-android.ps1`:
* `-Release` — build and install the signed production APK (`assembleRelease`).
* `-BuildOnly` — sync and build the APK without requiring ADB (useful to copy the APK over USB MTP manually).
* `-All` — install & launch on every connected Android device at once.
* `-Device <serial>` — target a specific device serial.
* `-SkipBuild` — reinstall the existing APK without rebuilding.
* `-NoLaunch` — install without auto-opening the app.

### Release Signing Setup (One-Time, Required for Release Builds)

1. Generate a signing keystore from `mobile/android/`:
   ```powershell
   cd mobile\android
   keytool -genkey -v -keystore release-keystore.jks -alias lifestyle-assistant -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Copy `mobile/android/keystore.properties.example` to `mobile/android/keystore.properties` (git-ignored) and fill in your passwords and alias.
3. Run `mobile\scripts\deploy-android-release.bat` (or `.\mobile\scripts\deploy-android.ps1 -Release -BuildOnly` to produce `mobile\android\app\build\outputs\apk\release\app-release.apk` and copy it over USB manually).

> **Switching from Debug to Release:** Sync/back up your data first, then uninstall the debug build once—Android won't overwrite a debug-signed app with a release-signed one (`INSTALL_FAILED_UPDATE_INCOMPATIBLE`). Keep `release-keystore.jks` safe so all future release builds upgrade cleanly in place.

### Option 2: Via Android Studio

```powershell
npm.cmd run cap:open
```

1. Connect your Android tablet via USB (with **USB debugging** enabled) or pair over Wi-Fi debugging.
2. Wait for Gradle sync to finish, select your tablet in the device dropdown, and click **Run ▶** (or **Build → Build Bundle(s) / APK(s) → Build APK(s)** to copy the `.apk` to your tablet).

### Option 3: Command-line APK Build

```powershell
cd mobile/android
.\gradlew.bat assembleDebug    # -> app/build/outputs/apk/debug/app-debug.apk
.\gradlew.bat assembleRelease  # -> app/build/outputs/apk/release/app-release.apk
```

## Syncing After Web UI Updates

Whenever files in `../public/` change, refresh the Android bundle with:

```powershell
cd mobile
npm.cmd run cap:sync
```

## Connecting the Tablet App to Your Server

1. Turn **Tailscale** ON on your tablet.
2. Open **Lifestyle Assistant** on the tablet and go to **Settings → Backend connection**.
3. Enter your private server URL (for example `https://lifestyle-assistant.<your-tailnet>.ts.net`).
4. If you configured `API_TOKEN` on your server, paste the same token into **API Bearer Token**.
5. Tap **Test connection**, then **Save & sync**.

### Using Plain HTTP over Tailscale (Option B in the deployment guide)

If your server uses plain `http://` instead of `tailscale serve` HTTPS:
1. Set `"androidScheme": "http"` and `"allowMixedContent": true` in `capacitor.config.json`.
2. Add `android:usesCleartextTraffic="true"` to `<application>` in `android/app/src/main/AndroidManifest.xml`.
3. Run `npm.cmd run cap:sync`.

> **Recommended:** Use `tailscale serve` (Option A in [docs/deployment.md](../docs/deployment.md)) so the server uses real HTTPS with zero cleartext exceptions needed.

## Native layer

The minimum device version is Android 8.0 (API 26). The Android sources live under
`android/app/src/main/java/com/lifestyleassistant/app/`.

| Component | Responsibility |
| --- | --- |
| MainActivity | Hosts the WebView, registers `SleepReminderPlugin`, `PedometerPlugin` and `BodyPlugin`, and forwards notification tap actions. |
| SleepReminderPlugin | Receives the schedule, recent entries and connection settings. Reports permission and alarm status, runs test reminders and hands pending events to the WebView. |
| SleepReminderStore | Keeps those settings, alarm times, logged nights, morning wakes and pending events in private SharedPreferences. |
| ReminderTimes | Converts the local clocks from `public/shared/reminders.js` into alarm instants in the current time zone. Before noon the night key is yesterday. |
| SleepReminderScheduler | Creates notification channels and sets or cancels AlarmManager alarms. Reconciles the running service with the guard window and any logged wake. |
| SleepReminderReceiver | Handles alarms, including snooze and delayed tests. Checks for a bedtime locally and, when configured, on the server. |
| SleepReminderBootReceiver | Restores Sleep alarms and (when explicitly enabled) passive step counting after boot, app replacement, clock or zone changes and grants of exact alarm access. |
| BedtimeAlertActivity | Shows a gentle vibration and the bedtime actions. Logging opens the web confirmation flow. Snoozing sets a one-off ten-minute alarm. |
| SleepGuardService | Runs during the guard window, observes screen and unlock events and performs network I/O on a single worker. |
| SleepGuardActivity | Shows the overnight reminder when the screen lights up or the device unlocks. It closes at screen-off. |
| SleepGuardRules | Decides whether a completed session changes bedtime, adds an interruption to the next morning or does nothing. |
| `pedometer.PedometerPlugin` | Opt-in automatic daily step counting bridge (`com.lifestyleassistant.app.pedometer`): sensor capability detection, lifecycle controls, durable SQLite snapshot handoff, day-clear and epoch-transfer mirroring. |
| `pedometer.StepTrackingService` | Health foreground service (`foregroundServiceType="health"`, zero location permissions) supporting hardware step counter (zero CPU WakeLock) and software accelerometer fallbacks, strictly gated on explicit user opt-in. |
| `pedometer.PedometerDbHelper` | Local SQLite database (`pedometer.db`) storing hourly/minute buckets and durable pending-handoff snapshots until the WebView commits them to IndexedDB. |
| `body.BodyPlugin` | Bridge of the Body category: starts and stops scale sessions, asks for the Bluetooth permission and saves exported files. Sessions end when the app leaves the foreground. |
| `body.ScaleSession` | One Bluetooth session: finds the scale, connects, subscribes and passes its packets to the WebView. It never sends a command. |
| `body.ScaleProfile` | What identifies a scale and what to listen to. Sent by the web client's scale driver, so a similar scale needs no Java (see [docs/body.md](../docs/body.md)). |

The WebView resolves objectives, modes and lead times once, then sends four wall clocks on configuration or data
changes. Wind-down and bedtime alarms skip logged nights. The bedtime alarm stays quiet when the screen is off.
Guard start and stop alarms run even after bedtime is logged. Each daily alarm schedules its next occurrence
when it fires. Local times in a daylight-saving gap move forward by the gap, and repeated times use the first
occurrence. Guard windows include their start and exclude their end.

### Permissions

- Internet access connects to the configured server. Boot reception restores alarms.
- Notifications and vibration support reminders and the ongoing guard indicator. Without overlay access the
  bedtime alert falls back to a notification, and the guard skips its full-screen activity.
- Exact alarm access allows precise scheduling. Otherwise alarms may run late. The optional battery exemption
  can reduce delays while idle.
- Foreground service and special-use foreground service permissions allow screen monitoring during the guard
  window. A logged morning wake stops monitoring.
- Physical activity (`ACTIVITY_RECOGNITION`) and health foreground service (`FOREGROUND_SERVICE_HEALTH`) are used
  only when the user explicitly opts in to automatic daily step counting in Move, which never uses location.
- Nearby devices (`BLUETOOTH_SCAN`, declared `neverForLocation`, and `BLUETOOTH_CONNECT`) are asked the first time the
  user measures with a Bluetooth scale in Body. Android 11 and older ask for location instead, because they require it
  to find any Bluetooth device; those permissions are limited to these versions (`maxSdkVersion="30"`). The app never
  reads the location.

### Sleep Guard writes and offline recovery

A session needs a logged bedtime, cached locally or read from the server. An unlock starting between five
minutes before bedtime and one hour after it can move bedtime forward to screen-off. Later sessions, including
locked peeks lasting at least two seconds, add minutes and a note to the morning. An unlock counts for at least
one minute. Other sessions do nothing.

The service sends a field-level `PATCH /api/v1/entries/{dateKey}` with screen-off time as UTC
`clientUpdatedAt`. For interruptions it first reads the morning. A 404 means an empty entry. Other failed reads
defer the addition to the web client. **Known limitation** — the read and write are separate. Concurrent edits
to the same minutes or note can overwrite one another, including when replaying against stale offline data.

The device keeps the latest 50 events. On launch or resume, successful writes trigger a sync. If a PATCH failed
or its response was lost, the client reuses the exact fields. If the read failed, the client adds the duration to
its local morning. Later interruptions for that morning wait behind pending ones. The normal IndexedDB outbox
uses the event ID and original edit time. The plugin removes only acknowledged events after handoff. With no
known bedtime and no server connection, there is no event to replay.

### Checking changes

Run `npm test` at the repository root and `./gradlew testDebugUnitTest lintDebug assembleDebug` in
`mobile/android` after syncing. Both suites read `tests/fixtures/reminders/*.json` and `tests/fixtures/move/*.json`. JavaScript verifies the
resolved clocks, and JUnit uses those same clocks as the bridge input. Both compare alarm times and guard
decisions. The lint baseline records existing warnings, including English UI strings and legacy resources.
Run `./gradlew :app:connectedDebugAndroidTest` on an emulator or test device for launch and PATCH checks.

Before shipping an upgrade, check notifications, exact alarms, the full-screen bedtime alert, a short guard
window, alarm restoration after reboot and sync against the configured server on a physical device.
