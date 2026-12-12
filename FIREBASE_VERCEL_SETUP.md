# DafaiBazaar — Vercel & Firebase Firestore Setup Guide

## 1. Vercel Deployment (`https://dafaibazaarhai.vercel.app`)

1. Connect your GitHub repository to Vercel (Framework Preset: **Vite**, Build Command: `npm run build`, Output Directory: `dist`).
2. `vercel.json` is already configured for clean SPA routing, PWA Service Worker headers (`/sw.js`), Web App Manifest (`/manifest.webmanifest`), and Android TWA `/.well-known/assetlinks.json`.
3. **Zero Environment Variables Required:** `src/firebase.ts` initializes Firebase directly using your `dafaibazaar` project config (`asia-south1`), so you can deploy directly to `https://dafaibazaarhai.vercel.app` without setting any environment variables. Optional runtime overrides are still respected if you ever choose to set them in Vercel later.

---

## 2. Publish Firestore Security Rules (`asia-south1`)

Because your Firestore database (`dafaibazaar` in `asia-south1`) is currently in **Production Mode**, default rules (`allow read, write: if false;`) block all client reads and writes until you publish rules.

1. Open **Firebase Console** → select project **dafaibazaar**.
2. Go to **Build → Firestore Database → Rules**.
3. Copy the full contents of `firestore.rules` from this repository and paste it into the Rules editor.
4. Click **Publish**.

Once published, all DafaiBazaar collections (`users`, `categories`, `categoryRequests`, `products`, `orders`, `bookings`, `tokens`, `ledger`, `complaints`, `masterAdminReceipts`, `auditLogs`, and `settings`) will sync and persist reliably across reloads and devices.

---

## 3. Recommended Extra Hardening in Firebase Console

1. **Authorized Domains:** Under **Firebase Console → Authentication → Settings → Authorized domains**, ensure `dafaibazaarhai.vercel.app` is listed.
2. **API Key Restrictions (Google Cloud Console):** Restrict your Firebase browser API key by HTTP referrer to `https://dafaibazaarhai.vercel.app/*` and `http://localhost:*/*`.
3. **Future Upgrade:** When you enable Firebase Auth (e.g., Anonymous or Phone Auth), tighten `allow create, update` in `firestore.rules` to also require `request.auth != null`.
