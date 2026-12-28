# PKM TCG Builder — Native Android Companion App (CameraX + Google ML Kit)

A lightweight native Android hybrid companion app for **PKM TCG Builder** that wraps your self-hosted web app (keeping every UI update, theme, deck builder, and Pokédex 100% synced automatically) while replacing browser camera scanning with **native Android CameraX + on-device Google ML Kit Text Recognition v2**.

## Why Native Android Scanning Is Better
- **Android CameraX + ViewPort Alignment**: Eliminates the browser 4:3 still-photo FOV mismatch and unlocks true hardware **tap-to-focus metering** + **1.5× / 2.0× / 3.0× telephoto macro zoom** (ideal for flagship sensors like Xiaomi 14).
- **On-Device Google ML Kit OCR (~30ms on NPU)**: Reads shiny/foil Pokémon names, HP, attacks, and `MEP EN 053` / `SVP EN 044` promo footers directly on your phone before sending the cropped card + ML Kit text to your server's `/api/scan` ZNCC verifier.
- **9-Pocket Binder Page Capture**: Uses `ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY` aligned 1:1 with the on-screen frame for corner-to-corner sharpness across top-left `#1` through bottom-right `#9`.

## Install on Your Android Phone (No Android Studio Needed!)
1. Open your GitHub repository → **Actions** tab → **Build Android Companion APK**.
2. Click the latest green workflow run and download the **`pkm-tcg-builder-android-apk`** artifact (unzip to get `app-debug.apk`).
3. Copy/download `app-debug.apk` onto your Android phone and tap to install (*Allow from this source* if prompted).
4. Open **PKM TCG Builder**, enter your server URL (e.g. `https://pkm.your-domain.com`), and log in.
5. Tap the floating **Camera button** (or open `/scan` and tap **Launch Native CameraX + ML Kit Scanner**)!
   - *Tip:* Long-press the floating Camera button anytime to change your server URL.
