# Installing the Android app

The Android app is the same app as the web version, plus what only
Android allows: importing from **Health Connect** (sleep, steps, and so
on), **screen time** (which apps you used, and for how long) and
**voice logging** (say "2 coffees, meditated, went to bed at 11 pm",
check, save; it can also read the check aloud and take your answer by
voice). It is not on Google Play: you download it from this project's
page.

Requirements: Android 8 or newer. Voice logging needs Android 12 or
newer with Android's offline speech recognition.

## 1. Download

1. On your phone, open the project's **Releases** page:
   https://github.com/killian45/personal-data-analyst/releases/latest
2. Under **Assets**, tap `personal-data-analyst-<version>.apk`.
3. Optional check: the `.sha256` file next to it holds the file's
   fingerprint. On a computer, `sha256sum personal-data-analyst-<version>.apk`
   must print the same value.

## 2. Install

1. Open the downloaded file (from the notification, or Files →
   Downloads).
2. Android asks whether your browser may install apps: tap
   **Settings**, switch on **Allow from this source**, go back.
3. Tap **Install**.
4. Google Play Protect may say the app is unknown, because it is not on
   Google Play. You can ask it to scan the app; then choose
   **Install anyway**. Only do this for a file you downloaded from the
   Releases page above.
5. Afterwards you can switch **Allow from this source** off again.

## 3. Permissions (asked only when you use the feature)

All of these are read only: the app never changes anything on your
phone. They are asked for in the app, under Settings & Data → Import
data, and you can withdraw them at any time in Android's settings.

- **Health Connect** (sleep, steps, distance, exercise, heart rate):
  tap **Allow access in Health Connect** (for sleep: **Check Health
  Connect for sleep**); Android shows the list of data types; allow the
  ones you want. After that, new data is imported automatically when you
  open the app (at most once an hour); each panel can turn this off.
- **Screen time** (needs the Screen time feature, Settings & Data →
  Features): tap **Open Usage access settings**, choose Personal Data
  Analyst and switch usage access on.
- **Contacts** (Personal CRM): to import people from your phone's
  contacts (names, addresses, birthdays, notes; not phone numbers or
  e-mail addresses), Android asks once for access to contacts.

- **Microphone** (voice logging, on the Log page): Android asks
  once, the first time you tap **Log by voice**. Speech is turned into
  text on the phone by Android's offline speech recognition; the
  recording is not kept and nothing is sent anywhere. If the app says
  the offline speech pack is not installed, tap **Get the speech pack**
  (or install it in Android Settings, search "offline speech
  recognition"). Reading the check aloud uses a voice installed on the
  phone (Android Settings → Text-to-speech), never an online voice.
  Tip: long-press the app icon → **Log by voice** starts a recording
  directly.

The app also uses the internet, only for the features you switch on
(sync, YNAB). It never asks for location or camera.

## Updates

Download the newer APK from the same page and install it over the old
one: your data is kept. Android only accepts updates signed with the
same key, so an APK from anywhere else will be refused.

## Your data

Your data is stored in the app on this phone. **Uninstalling the app
deletes it.** Use sync (Settings & Data → Sync) or download backups
regularly (Settings & Data → Export & backups), especially before
changing phones.
