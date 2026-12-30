# PKM TCG Builder — Native Android Companion App (CameraX + Google ML Kit)

A lightweight native Android hybrid companion app for **PKM TCG Builder** that wraps your self-hosted web app (keeping every UI update, theme, deck builder, and Pokédex 100% synced automatically) while replacing browser camera scanning with **native Android CameraX + on-device Google ML Kit Text Recognition v2**.

## Why Native Android Scanning Is Better
- **Android CameraX + ViewPort Alignment**: Eliminates the browser 4:3 still-photo FOV mismatch and unlocks true hardware **tap-to-focus metering** + **1.5× / 2.0× / 3.0× telephoto macro zoom** (ideal for flagship sensors like Xiaomi 14).
- **On-Device Google ML Kit OCR (~30ms on NPU)**: Reads shiny/foil Pokémon names, HP, attacks, and `MEP EN 053` / `SVP EN 044` promo footers directly on your phone before sending the cropped card + ML Kit text to your server's `/api/scan` ZNCC verifier.
- **9-Pocket Binder Page Capture**: Uses `ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY` aligned 1:1 with the on-screen 3×3 grid for corner-to-corner sharpness across top-left `#1` through bottom-right `#9`.

## Install on Your Android Phone (No Android Studio Needed!)
1. Open your GitHub repo's **Releases** page → **`android-latest`**.
2. Tap **`pkm-tcg-builder-android.apk`** directly on your phone to download and install (*Allow from this source* if prompted).
3. Open **PKM TCG Builder**, enter your server URL (e.g. `https://pkm.your-domain.com`), allow Camera permission, and log in.
4. Open the **Scan** tab and tap **Scan Single Card** or **Scan 9-Pocket Binder**.

## Optional: Enable Smooth In-Place Upgrades (1-Time GitHub Secret)
By default, GitHub Actions generates a fresh signing key on each run, which requires uninstalling before installing a newer APK. To let future APKs upgrade cleanly in-place without losing your login or server URL:

1. Generate a personal keystore once (on any machine with Java or Docker):
   ```bash
   docker run --rm eclipse-temurin:17-jdk sh -c 'keytool -genkeypair -keystore /tmp/debug.keystore -storepass android -alias androiddebugkey -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=PKM TCG Builder,O=SelfHosted,C=GB" >/dev/null 2>&1 && base64 -w 0 /tmp/debug.keystore'
   ```
2. Copy the single-line base64 output.
3. In GitHub: **Settings → Secrets and variables → Actions → New repository secret**:
   - **Name:** `ANDROID_KEYSTORE_BASE64`
   - **Value:** *(paste the base64 output)*
4. Re-run **Build Android Companion APK** once (you'll do one final clean install with your new key; every update after that upgrades smoothly in-place!).
