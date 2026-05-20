# Feasibility and Architectural Analysis: Digital Will Mobile Application

Building a mobile application for **Digital Will (secure zero-knowledge vault)** is an excellent step. Given that a digital will handles critical, highly personal, and time-sensitive assets, a native or hybrid mobile application offers substantial advantages over a web-only application. 

This document breaks down the advantages, technical obstacles, and direct solutions specifically tailored to your current codebase architecture (which uses **Firebase**, **Web Crypto API AES-GCM**, and **Cloudinary**).

---

## 🚀 The Mobile Advantage (Why Build a Mobile App?)

While a web dashboard works well on desktops and tablets, a mobile application unlocks several critical features that are perfect for a secure digital vault:

```mermaid
graph TD
    A[Digital Will Mobile App] --> B[Biometric Enclave Integration]
    A --> C[Reliable Push Notifications]
    A --> D[Premium Offline Capabilities]
    A --> E[Native Hardware Recording]
    
    B --> B1["Fingerprint / Face ID Unlocking<br>(Hardware-level protection)"]
    C --> C1["Dead Man's Switch Check-ins<br>(Highly reliable via FCM)"]
    D --> D1["Zero-knowledge offline caching<br>of encrypted files/metadata"]
    E --> E1["Standardized MP4/AAC audio/video<br>recording via native APIs"]
```

### 1. Hardware-Level Biometrics (Touch ID / Face ID)
* **The Web Limit:** On the web, users must type their Master Password every time they unlock the vault because keeping the decrypted key in `sessionStorage` or `localStorage` is vulnerable to Cross-Site Scripting (XSS).
* **The Mobile Solution:** On mobile, you can use the secure hardware enclave (**iOS Secure Enclave / Android KeyStore**). Users can store their derived cryptographic key securely, protected by biometric authentication. Unlocking the vault is as simple as scanning their face or fingerprint, but maintains a **zero-knowledge** architecture.

### 2. Reliable Push Notifications for "Dead Man's Switch"
* **The Web Limit:** Mobile web browsers (especially iOS Safari) severely restrict background processes and background notifications.
* **The Mobile Solution:** A mobile app can integrate **Firebase Cloud Messaging (FCM)** to send high-priority local and push notifications. This is critical for check-in notifications (e.g., *"We haven't heard from you. Click here to check-in and prevent your Digital Will from being released to nominees"*).

### 3. Native Media Studio & Document Scanning
* **The Web Limit:** Web document upload uses standard input tags. Web audio/video recording relies on `MediaRecorder`, which suffers from browser discrepancies (e.g., Safari only outputs `.mp4`/`.aac` or `.caf`, while Chrome outputs `.webm`).
* **The Mobile Solution:** Native app packages can easily trigger high-quality document scanning (using native cameras/ML tools) and reliable, highly compressed media recording directly into standard formats (.mp4, .m4a), ensuring they upload smoothly to Cloudinary and play back flawlessly.

---

## ⚡ Technical Obstacles & Solutions

Porting your current web codebase to mobile presents four main technical challenges. Below is how you can solve each of them.

### Obstacle 1: Cryptographic Compatibility (Most Critical)
Your web app's security hinges on `crypto.js`, which uses the browser's standard **Web Crypto API** (`crypto.subtle`). It utilizes:
1. **PBKDF2 Key Derivation** (100,000 iterations, SHA-256, static salt `"LegacyVault_Secure_Salt_2026"`).
2. **AES-GCM 256-bit Encryption** (using a random 12-byte IV).
3. **Base64 Encoding** of the IV and ciphertext.

> [!WARNING]
> Native iOS and Android runtimes **do not have a window.crypto.subtle object**. If you try to run your existing `crypto.js` in a native React Native or Flutter environment, it will fail.

#### The Solutions:
* **If using Capacitor/Cordova (Hybrid Wrapper):** The app runs inside a mobile WebView. The Web Crypto API is fully supported out of the box in modern WebViews. You can reuse `crypto.js` without modifying a single line of crypto logic!
* **If rewriting in React Native:** Use a highly optimized native C++ binding library like `react-native-quick-crypto` or standard `expo-crypto`. You must configure them to match your exact parameters:
  ```javascript
  // Example matching parameters in React Native
  import crypto from 'react-native-quick-crypto';
  
  const salt = "LegacyVault_Secure_Salt_2026";
  const derivedKey = crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256');
  // Then use derivedKey with aes-256-gcm
  ```
* **If rewriting in Flutter:** Use the `cryptography` package or `pointycastle`.
* **Important:** Regardless of the framework, write an integration test suite confirming that a string encrypted by `crypto.js` on Web decypts perfectly on Mobile, and vice versa.

---

### Obstacle 2: Direct Cloudinary REST Uploads
Your web dashboard uploads attachments directly to Cloudinary using an unsigned upload preset (`digital_will_uploads`):
```javascript
const uploadUrl = `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`;
```

> [!IMPORTANT]
> Because mobile apps can be decompiled and reverse-engineered, using unsigned upload presets directly from mobile presents a security risk. Malicious users could extract your Cloudinary `cloudName` and `upload_preset` and flood your storage.

#### The Solution:
Use **Firebase Cloud Functions** as a secure middleman. 
1. The mobile client requests a signed upload URL or secure signature from a Firebase Cloud Function.
2. The Cloud Function authenticates the user's Firebase UID and returns the signature.
3. The mobile client uploads the file securely to Cloudinary using the signature, keeping your API secrets completely hidden.
4. This serverless function can also be used to handle **secure deletions** from Cloudinary (which currently prints a console warning because Web clients cannot securely carry API secrets).

---

### Obstacle 3: PDF Document Rendering & Sandboxed File Systems
Your web dashboard allows users to preview and force-download documents (especially PDFs) via dynamic DOM linking and `fl_attachment` transforms.
* **The Mobile Limit:** Mobile operating systems are sandboxed. Injected `<a>` tags with `download` attributes will not automatically save files to a user's device folder, and viewing multi-page PDFs inside WebViews can be buggy.

#### The Solution:
* **Hybrid (Capacitor/WebView):** Use native community plugins like `@capacitor/filesystem` and `@capacitor/browser`. Download the decrypted file using the plugin and save it securely to the local `Documents` folder, then trigger the OS's native "Share Sheet" or file opener.
* **Native (React Native/Flutter):** Use dedicated native viewer packages like `react-native-pdf` or `flutter_pdfview` which provide premium, hardware-accelerated document viewing experiences.

---

### Obstacle 4: App Store Guidelines (Apple/Google Review)
Because a digital will manages sensitive personal data, assets, and legal designations, app store reviewers will audit your app meticulously under **App Store Review Guidelines 5.1.1 (Data Collection and Storage)**.

> [!CAUTION]
> If reviewers see references to "encryption keys", "passwords", and "recovery secrets", they will audit the app for strict security. If they believe the app collects financial credentials, they may ask for certifications or legal entity filings.

#### The Solution:
1. **Zero-Knowledge Documentation:** Explicitly state in your App Store submission that the backend has *zero knowledge* of user data, that all data is encrypted on-device before sync, and that the developer cannot read or recover any contents.
2. **Account Deletion:** You must provide a button inside the app settings to allow users to completely delete their account and wipe their data (which deletes their record array in Firestore and calls `delete()` on their Firebase Auth profile).

---

## 🛠️ Architectural Pathways: Which Approach to Choose?

Depending on your budget, timeline, and tech experience, you have three clear pathways to build the mobile app:

| Criteria | 🌐 Progressive Web App (PWA) | ⚡ Capacitor Wrapper (Hybrid) | ⚛️ React Native / Flutter (Native UI) |
| :--- | :--- | :--- | :--- |
| **Code Reuse** | **100%** (uses your current HTML/CSS/JS) | **90%** (uses existing web files + native wrappers) | **30%** (shares Firebase config/logic, but UI is rebuilt) |
| **Biometrics** | ❌ Hard (No native keychain access) |  **Easy** (via `@capacitor-community/face-id`) |  **Native** (via `expo-local-authentication`) |
| **Push Notifications**| ⚠️ Spotty (restricted on iOS) |  **Highly Reliable** (via Firebase plugin) |  **Highly Reliable** (Native Firebase FCM) |
| **App Store Ready**| ❌ No (lives in browser) |  **Yes** (produces actual `.ipa`/`.apk` binaries) |  **Yes** (industry standard for app stores) |
| **Development Time** | 1-2 days | 1-2 weeks | 1-2 months |

### Recommendation: The Phase-by-Phase Roadmap

To test the waters quickly without writing an entirely new app, we recommend a phased approach:

1. **Phase 1: Capacitor Wrapper (Quick Win)**
   * Keep your current responsive CSS styles (which already render beautifully on mobile screen widths).
   * Integrate **Capacitor** into your project directory.
   * Reuse your `crypto.js`, Firestore hooks, and HTML views.
   * Add the Capacitor plugins for **Biometrics** and **FCM Push Notifications**. This gives you an App Store-ready binary in days.
2. **Phase 2: React Native / Expo (Premium Experience)**
   * Once you validate user demand, rebuild the frontend with React Native.
   * Recreate your glassmorphic dark-mode design system with React Native styles.
   * Re-implement your PBKDF2/AES-GCM engine in javascript to match `crypto.js` output.
   * This provides a breathtakingly fast, premium, and native experience that will feel incredibly secure.

---

## 🔐 Future Security Blueprint: Biometric Vault Unlock Flow
Below is the secure data flow proposed for your mobile application, showing how Biometrics and Zero-Knowledge work together:

```
[User scans Face ID]
         │
         ▼
[iOS Secure Enclave / Android KeyStore releases the secure key]
         │
         ▼
[Key decrypted locally in app's secure sandbox memory]
         │
         ▼
[AES-GCM decrypted records displayed in UI] 
*(Master password is NEVER stored in plain text anywhere)*
```

This guarantees absolute protection, extreme ease of use, and keeps you compliant with both secure cryptography and app store guidelines!
