# MemoCare

> **Care, remembered.** — Medicines, memories, games, safety, and emergency help.

MemoCare is an accessible, offline-capable memory, medication, safety, and daily-assistance Progressive Web App (PWA) built as a non-commercial India student beta for older adults, people with cognitive impairment, caregivers, and families. It is a **daily care-support tool**—not a hospital, clinic, doctor, pharmacy, medical device, or emergency-response service.

---

## Core Features

### Patient & Caregiver Panels
- **Separate Patient and Caregiver onboarding & roles:** Distinct consent flows at first launch; patients default to **Simplified View** while caregivers get full scheduling, Familiar Voice, escalation, and linking controls.
- **Smart "Next Action" Card:** Surfaces one clear priority action right now (due medicine, meal/hydration, check-in, or family call).
- **Familiar Voice & "Ask Me Again":**
  - Caregivers can record or upload up to 20 short family voice clips (`medication`, `meal`, `hydration`, `routine`, `checkin`, `evening`, `general`) with speaker consent confirmation.
  - Reminders and Next Action cards play in a loved one's recorded voice instead of a robotic tone, with speech synthesis fallback.
  - **"Ask me again"** answers repetitive daily questions (*"Did I take my medicine?"*, *"Did I eat?"*, *"Did I drink water?"*, *"What is next today?"*) directly from logged events, falling back to calling family rather than guessing.
  - **One soft caregiver signal per hour:** Repeated questions above the configured threshold send a single gentle caregiver notice instead of noisy alert spam.
- **Evening Calm Mode:** Simplifies the patient home view during caregiver-configured evening hours to one clear **"Call family"** action, a familiar voice note, and comforting family context.
- **Caregiver Escalation Rules:** Single cooldown-guarded notices if medicines are missed repeatedly, a requested check-in goes unconfirmed past timeout, or Emergency Help is opened.

### Daily Care, Safety & Tools
- **Medications & Adherence:** Schedule CRUD, duplicate warnings, food timing, dose statuses (`taken`, `skipped`, `missed`, `postponed`), undo, 7-day adherence summary, packaging photos, and medical disclaimers.
- **Today's Plan & Memory Journal:** Guided step-by-step routines, appointments, reminders, meal/hydration quick logs, and a searchable Memory Journal with photos, tags, mood, and audio notes.
- **Important People & Face Recognition:** Family contact cards with live camera capture/upload, quality feedback, voice notes, and local `face-api.js` recognition using models in `models/`.
- **Safe Places & Safety Zone Monitoring:** Interactive Leaflet + OpenStreetMap view with saved addresses, directions links, configurable geofence radius (50–10,000 m), local zone alert, and fallback tile provider.
- **Emergency & Regional Numbers:** Emergency confirmation flow, Medical Information Card, "I'm lost" location sharing, **Settings → Regional emergency numbers** (general helpline, ambulance, and police numbers that update the Emergency panel and sync automatically), plus SMS/WhatsApp fallback when offline or unlinked.
- **Memory Games & MemoCare AI:** Built-in Memory Pairs, Sequence Recall, and Word Recall games inside the SPA (plus standalone arcade activities in `games/`), and optional **Puter.js** AI assistance with strict non-medical boundaries.
- **Real-Time Device Linking & Push Alerts:** 6-character room-code pairing (`js/sync.js` via Firebase Firestore `careRooms/{roomId}`) with explicit patient-caregiver linking consent, live caregiver alarm overlays, and optional iOS/desktop Lock Screen Web Push via `api/alert.js`.
- **Accessibility & Multilingual Support:** Light, Dark, High Contrast, Large Text, Large Buttons, Reduced Motion, and Simplified modes; English (`en-IN`), Hindi (`hi-IN`), and RTL Urdu (`ur-PK`); keyboard `Enter`/`Escape` navigation; and on-device JSON export/import/delete-all controls.

---

## Project Structure

- `index.html`, `sw.js`, `manifest.webmanifest` — Main SPA shell, Service Worker (`memocare-shell-v32`), and PWA manifest
- `js/` — ES module app logic (`app.js`, `storage.js`, `sync.js`, `auth.js`, `alerts.js`, `familiar-voice.js`, `escalation.js`, `medications.js`, `assistance.js`, `maps.js`, `recognition.js`, `games.js`, `ai.js`, `voice.js`, `legal.js`, `router.js`, `utils.js`, `accessibility.js`, `i18n.js`, `notifications.js`)
- `css/` — Theme tokens (`tokens.css` using `#FFF8F2`, `#174F9D`, `#0B376F`, `#2F5F9D`, `#263238`), shared UI (`components.css`), and page layouts (`pages.css`)
- `api/alert.js` — Serverless Web Push endpoint (`web-push`) for Vercel with push-host allowlisting
- `config/auth-config.js` — Public Firebase web client configuration
- `locales/` — `en.json`, `hi.json`, `ur.json` translations
- `models/` & `icons/` — Local face recognition weights and PWA icons
- `terms.html`, `privacy.html`, `cookies.html`, `disclaimer.html` — Standalone legal and safety pages (also routed inside the SPA at `#terms`, `#privacy`, `#cookies`, `#disclaimer`)
- `scripts/check-static.mjs` & `tests/` — Static verification and Node built-in unit tests

---

## Local Development

Serve the repository over HTTP/HTTPS (browser camera, microphone, geolocation, notifications, and ES modules do not work reliably over `file://`):

```bash
git clone https://github.com/Atharv-1709/memocare-new.git
cd memocare-new
npm install
npx serve .
```

Or with Python:

```bash
python3 -m http.server 4173
```

Then open `http://localhost:4173` (or the port printed by `serve`).

---

## Deployment & Configuration

### Static Hosting (Vercel / Cloudflare Pages / GitHub Pages)
- Output directory: `.` (no build step required for frontend assets).
- Cloudflare Pages config is in `wrangler.jsonc`; security headers are defined in `_headers`.
- HTTPS is required in production for Service Workers, Web Push, microphone, camera, and geolocation.

### Firebase Setup (`config/auth-config.js`)
1. Only place **public** Firebase Web SDK client identifiers in `config/auth-config.js`—never commit Admin SDK credentials, service-account JSON, or private keys.
2. In **Google Cloud Console → Credentials**, restrict your Firebase Web API key to your production and local HTTP referrers.
3. In **Firebase Console → Firestore Database → Rules**, disable `list` on `careRooms` (`allow list: if false;`) and lock down `careRooms/{roomId}` and `alerts` rules before wide public launch.

### Lock Screen Web Push (`api/alert.js` on Vercel)
1. Deploy on Vercel so `/api/alert` runs as a serverless function using `web-push`.
2. Add environment variables in Vercel Project Settings:
   - `VAPID_PUBLIC_KEY`
   - `VAPID_PRIVATE_KEY`
   - `VAPID_SUBJECT` (e.g., `mailto:atharvaggarwal11@gmail.com`)
3. For live production, replace the open `Access-Control-Allow-Origin: *` header in `api/alert.js` with your exact deployment origin and verify caller auth before sending push notifications.
4. On iPhone/iPad, users must first tap **Share → Add to Home Screen** in Safari and open MemoCare from the Home Screen icon to enable Lock Screen notifications.

---

## Quality Checks & Tests

Run static verification across all HTML, JS, manifest, and locale files:

```bash
npm run check
```

Run the core feature unit tests:

```bash
node --test tests/critical-features.test.js tests/familiar-voice.test.js tests/escalation.test.js tests/legal-and-consent.test.js tests/web-push.test.js
```

*(Note: `npm test` runs `tests/*.test.js`; older legacy dispenser/storage/i18n test files from an earlier hardware prototype phase are still in `tests/` and fail where dispenser modules were removed.)*

---

## Legal, Privacy & Operator Details (India Beta)

MemoCare is a student/non-commercial beta care-support tool for India:
- **No analytics or advertising cookies:** Uses only essential browser storage (`localStorage`, `sessionStorage`, and Service Worker Cache Storage) and does not sell user data.
- **Medical & Emergency Disclaimer:** Always follow a qualified doctor's advice and medicine labels. In an emergency in India, call **112** (or local ambulance/police) or go to the nearest hospital immediately.
- **Operator & DPDPA Contact:** Atharv Aggarwal, Delhi, India — [atharvaggarwal11@gmail.com](mailto:atharvaggarwal11@gmail.com).
