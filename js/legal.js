export function termsPage() {
  return `
    <section class="page-section legal-page">
      <div class="page-intro">
        <div>
          <p class="eyebrow">India beta · Legal</p>
          <h2>Terms &amp; Conditions (Terms of Use)</h2>
          <p>Beta draft: These legal pages are drafts for a student/non-commercial India beta and should be reviewed by a qualified lawyer before public launch.</p>
        </div>
        <div class="page-actions">
          <button class="button button-secondary" type="button" data-route-action="home">Back to Home</button>
        </div>
      </div>
      <article class="card legal-card">
        <p class="legal-highlight"><strong>By using MemoCare, you agree to use it only as a supportive care tool.</strong> MemoCare may help show reminders, saved information, caregiver check-ins and emergency-related options, but it does not guarantee that any medicine will be taken, emergency will be detected, caregiver will respond, or help will arrive. If there is a medical emergency, call local emergency services or go to the nearest hospital immediately.</p>

        <h3>1. Acceptance of terms</h3>
        <p>By opening or using MemoCare, you agree to these Terms of Use. If you do not agree, please stop using MemoCare.</p>

        <h3>2. Who may use MemoCare</h3>
        <p>MemoCare is intended for users in India as a student/non-commercial beta care-support tool. Users should be adults, or have a parent, guardian, or authorized caregiver helping them set up and manage their care information.</p>

        <h3>3. Patient and caregiver accounts</h3>
        <p>Both patients and caregivers can create guest profiles or sign-in accounts. Each person should keep their own role accurate and use their own device or account responsibly.</p>

        <h3>4. Caregiver responsibilities</h3>
        <p>Caregivers may link to and view a patient’s care information only with the patient’s clear consent or appropriate legal authority. Caregivers must check medicine schedules, routines, and safety directly rather than relying solely on MemoCare.</p>

        <h3>5. Permitted use</h3>
        <p>You may use MemoCare for personal, family, and non-commercial daily care support such as reminders, memory prompts, routines, safe places, and check-ins.</p>

        <h3>6. Prohibited use</h3>
        <p>You must not misuse MemoCare, attempt unauthorized access to another person’s sync room or account, upload harmful code, impersonate a medical professional, or use MemoCare for unlawful or commercial resale purposes.</p>

        <h3>7. Beta status and possible errors</h3>
        <p>MemoCare is currently a student/non-commercial beta prototype. Features may change, pause, or experience bugs, delays, or data loss.</p>

        <h3>8. No medical advice</h3>
        <p>MemoCare is not a hospital, clinic, doctor, pharmacy, or medical device. It does not diagnose, treat, prescribe, or replace professional medical advice. Always follow your doctor’s advice and medicine labels.</p>

        <h3>9. Emergency limitations</h3>
        <p>MemoCare is not an emergency or ambulance service. It cannot directly dispatch emergency responders or guarantee that alerts, notifications, or messages will be received. If there is a medical emergency, call local emergency services (such as 112 in India) or go to the nearest hospital immediately.</p>

        <h3>10. User content and uploaded information</h3>
        <p>You are responsible for the text, photos, contacts, and voice recordings you add. Only record or upload photos, phone numbers, or voice clips with the speaker’s and subject’s permission.</p>

        <h3>11. Account security</h3>
        <p>Keep your device, sync room codes, and sign-in credentials private. Anyone with your 6-character sync code or unlocked device may see linked care data.</p>

        <h3>12. Suspension or removal</h3>
        <p>During the beta, the student/non-commercial team may modify, suspend, or remove access or features if needed for safety, maintenance, or misuse prevention.</p>

        <h3>13. Limitation of liability</h3>
        <p>To the extent permitted under Indian law, the MemoCare student/non-commercial beta team provides the app “as is” without warranties and is not liable for missed doses, delayed alerts, service interruptions, or outcomes arising from reliance on the app.</p>

        <h3>14. Changes to the service</h3>
        <p>We may update MemoCare and these Terms during the beta. Continued use after updates means you accept the updated Terms.</p>

        <h3>15. Governing law: India</h3>
        <p>These Terms of Use are governed by the laws of India.</p>

        <h3>16. Business / Operator Details &amp; Contact</h3>
        <p><strong>Operator:</strong> [INSERT STUDENT TEAM OR LEGAL NAME] · <strong>Location:</strong> [INSERT CITY, STATE, INDIA] · <strong>Support Email:</strong> [INSERT SUPPORT EMAIL]. For support or data deletion requests, visit <a href="#settings" data-route-link="settings">Settings / Support</a> or review our <a href="#cookies" data-route-link="cookies">Cookie Policy</a> and <a href="#refund" data-route-link="refund">Refund Policy</a>.</p>
      </article>
    </section>
  `;
}

export function privacyPage() {
  return `
    <section class="page-section legal-page">
      <div class="page-intro">
        <div>
          <p class="eyebrow">India beta · Privacy</p>
          <h2>Privacy Policy</h2>
          <p>Beta draft: These legal pages are drafts for a student/non-commercial India beta and should be reviewed by a qualified lawyer before public launch.</p>
        </div>
        <div class="page-actions">
          <button class="button button-secondary" type="button" data-route-action="home">Back to Home</button>
        </div>
      </div>
      <article class="card legal-card">
        <p class="legal-highlight"><strong>MemoCare collects care-related information only to provide reminders, saved information, check-ins, alerts, linked-patient support, safety features and account syncing.</strong> Do not sell user data — MemoCare never sells your personal or care data.</p>

        <h3>1. What information MemoCare collects</h3>
        <p>MemoCare only stores what you choose to enter into the app for daily care support.</p>

        <h3>2. Account information</h3>
        <p>In guest mode, no cloud account is created. If you sign in with Firebase authentication (email, Google, or phone OTP), basic sign-in identifiers are processed by Firebase to authenticate your session.</p>

        <h3>3. Patient and caregiver profile information</h3>
        <p>Names, chosen role (patient or caregiver), preferred language, and optional caregiver welcome note.</p>

        <h3>4. Medication schedules and care routines</h3>
        <p>Medicine names, dosages, timings, food instructions, daily routines, appointments, and reminders you add. MemoCare should not be used to store highly sensitive medical documents unless the product clearly asks for them and explains why.</p>

        <h3>5. Memories, photos, people and safe places</h3>
        <p>Memory notes, family/contact names, phone numbers, photos, recorded familiar voice clips, and saved safe place addresses. Patients and caregivers should only add information they have the right and consent to add.</p>

        <h3>6. Check-ins, alerts and adherence information</h3>
        <p>Dose taken/skipped/missed logs, meal/water logs, “I am okay” check-ins, repeated-question soft signals, and escalation notices.</p>

        <h3>7. Emergency contact information</h3>
        <p>Emergency contact name/phone number and regional emergency number that you configure locally for quick calling or message handoff.</p>

        <h3>8. Device, usage and technical information</h3>
        <p>Accessibility preferences (text size, contrast, simplified view), browser push subscription tokens (only if you explicitly enable Lock Screen push), and optional foreground GPS coordinates only when you request location or open Safe Places.</p>

        <h3>9. How information is used</h3>
        <p>Information is used strictly to render schedules, play reminders/familiar voice clips, answer “Ask me again” questions from your logs, show safe places, and deliver alerts to a linked caregiver.</p>

        <h3>10. How caregiver-patient linking works</h3>
        <p>Linking uses a 6-character room code stored in Firebase Firestore when configured. Only devices with that room code and patient/authorized consent should link.</p>

        <h3>11. Offline access</h3>
        <p>Your profile and care data are stored locally in your browser (<code>localStorage</code>) and app-shell assets are cached by the service worker so core views work offline.</p>

        <h3>12. Cloud sign-in and syncing</h3>
        <p>Cloud sign-in and room syncing use configured Firebase services when online. If you remain in unlinked guest mode, data stays on your device.</p>

        <h3>13. Data sharing</h3>
        <p>We do not sell user data or share it with advertisers or data brokers. Data is shared only with your linked caregiver room, optional push/alert endpoint you configure, or AI helper (Puter.js) only when you explicitly submit an AI prompt.</p>

        <h3>14. Data retention</h3>
        <p>Local data remains in your browser until you delete or reset it. Synced room data remains until disconnected or cleared.</p>

        <h3>15. User controls</h3>
        <p>In Settings, you can export a JSON copy of your data, manage caregiver visibility switches, disable location/notifications, or delete all on-device data at any time.</p>

        <h3>16. Consent and account deletion</h3>
        <p>Users should be able to request account deletion and data removal. You can erase all local data immediately from <a href="#settings" data-route-link="settings">Settings → Delete all MemoCare data</a>, disconnect sync rooms, and contact the beta team for cloud account/room removal.</p>

        <h3>17. Security</h3>
        <p>We use browser-level storage, HTTPS transport where hosted, and avoid storing admin keys in frontend code. However, no beta web app can guarantee absolute security, so avoid sharing devices unlocked.</p>

        <h3>18. Children and vulnerable users</h3>
        <p>For elderly or memory-care users, an authorized family member or legal guardian should help review privacy settings and consent choices.</p>

        <h3>19. India-only beta</h3>
        <p>This beta is designed and operated for users in India only.</p>

        <h3>20. Operator, DPDPA Grievance Contact &amp; Rights</h3>
        <p><strong>Data Fiduciary / Beta Operator:</strong> [INSERT STUDENT TEAM OR LEGAL NAME], [INSERT CITY, STATE, INDIA]. <strong>Grievance &amp; Privacy Contact (DPDPA 2023):</strong> [INSERT GRIEVANCE OFFICER NAME &amp; EMAIL]. To ask privacy questions, withdraw consent, or request account/room deletion, open <a href="#settings" data-route-link="settings">Settings / Support</a>.</p>
      </article>
    </section>
  `;
}

export function disclaimerPage() {
  return `
    <section class="page-section legal-page">
      <div class="page-intro">
        <div>
          <p class="eyebrow">India beta · Safety</p>
          <h2>Medical &amp; Emergency Disclaimer</h2>
          <p>Beta draft: These legal pages are drafts for a student/non-commercial India beta and should be reviewed by a qualified lawyer before public launch.</p>
        </div>
        <div class="page-actions">
          <button class="button button-secondary" type="button" data-route-action="home">Back to Home</button>
        </div>
      </div>
      <article class="card legal-card">
        <p class="legal-highlight"><strong>MemoCare does not provide medical advice, diagnosis, treatment, prescriptions or emergency response.</strong> If the user may be in danger, do not rely on MemoCare. Call emergency services, contact a doctor, call family or go to the nearest hospital.</p>

        <h3>1. MemoCare is a support tool only</h3>
        <p>MemoCare is a non-commercial student beta companion designed to organize daily reminders, familiar voice prompts, memories, and caregiver check-ins.</p>

        <h3>2. Not medical advice</h3>
        <p>Nothing in MemoCare is medical advice. Always consult a qualified doctor or pharmacist before starting, stopping, or changing any medicine or care routine.</p>

        <h3>3. Not an emergency service</h3>
        <p>MemoCare is not an ambulance, hospital, or 24/7 monitoring center. MemoCare cannot call an ambulance automatically or guarantee that help will arrive.</p>

        <h3>4. Medication reminder limitations</h3>
        <p>Medicine reminders and adherence information may be incomplete, delayed, incorrect or missed. Browser tab suspension, muted audio, battery saver mode, or manual logging mistakes can affect reminders.</p>

        <h3>5. Caregiver alert limitations</h3>
        <p>Caregiver alerts may not be delivered immediately due to phone settings, network issues, device battery, app permissions or other technical problems.</p>

        <h3>6. Offline and connectivity limitations</h3>
        <p>While saved local schedules remain viewable offline, real-time caregiver sync, maps tiles, cloud sign-in, and remote push notifications require an active internet connection.</p>

        <h3>7. AI or smart feature limitations</h3>
        <p>Optional AI assistance, face matching, and voice recognition are assistive conveniences only. They can misread speech, miss faces, or produce inaccurate responses and must never be used for medical decisions.</p>

        <h3>8. Emergency instructions</h3>
        <p>If there is any immediate danger, chest pain, breathing trouble, severe injury, or sudden confusion, call your local emergency number (e.g., <strong>112</strong> in India) or go to the nearest hospital right away.</p>

        <h3>9. User responsibility</h3>
        <p>Patients (with caregiver support where needed) and caregivers remain responsible for verifying dosages against medicine labels and maintaining direct human supervision when required.</p>

        <h3>10. Operator &amp; Contact</h3>
        <p><strong>Operator:</strong> [INSERT STUDENT TEAM OR LEGAL NAME], [INSERT CITY, STATE, INDIA] · <strong>Support Email:</strong> [INSERT SUPPORT EMAIL]. For questions about these safety limits, visit <a href="#settings" data-route-link="settings">Settings / Support</a> or review our <a href="#terms" data-route-link="terms">Terms &amp; Conditions</a>, <a href="#privacy" data-route-link="privacy">Privacy Policy</a>, <a href="#cookies" data-route-link="cookies">Cookie Policy</a>, and <a href="#refund" data-route-link="refund">Refund Policy</a>.</p>
      </article>
    </section>
  `;
}

export function cookiesPage() {
  return `
    <section class="page-section legal-page">
      <div class="page-intro">
        <div>
          <p class="eyebrow">India beta · Cookies &amp; Storage</p>
          <h2>Cookie Policy</h2>
          <p>Beta draft: Drafted for a student/non-commercial India beta and should be reviewed by a qualified lawyer before public launch.</p>
        </div>
        <div class="page-actions">
          <button class="button button-secondary" type="button" data-route-action="home">Back to Home</button>
        </div>
      </div>
      <article class="card legal-card">
        <p class="legal-highlight"><strong>No analytics or advertising cookies:</strong> MemoCare sets zero first-party HTTP cookies, ad trackers, or behavioural analytics scripts.</p>

        <h3>1. What storage MemoCare uses</h3>
        <p>To work offline and remember your schedule without logging everything to a server, MemoCare uses essential browser storage: <code>localStorage</code> for care routines, medicines, and accessibility preferences; <code>sessionStorage</code> for temporary reminder alarm state; and Service Worker Cache Storage for offline app files.</p>

        <h3>2. Optional third-party tools</h3>
        <p>Only when you actively open or enable them, Firebase (sign-in/room sync), OpenStreetMap/Leaflet (Safe Places map), and Puter.js (MemoCare AI) connect externally and may use strictly necessary technical storage under their own policies.</p>

        <h3>3. Do you need cookie consent?</h3>
        <p>Because MemoCare does not set non-essential analytics, marketing, or cross-site tracking cookies, a tracking-cookie consent banner is not currently required. If any analytics or non-essential cookies are added later, prior opt-in consent will be shown first.</p>

        <h3>4. How to clear browser storage</h3>
        <p>You can export or permanently erase all on-device data at any time in <a href="#settings" data-route-link="settings">Settings → Delete all on-device data</a> or in your browser’s site storage settings.</p>

        <h3>5. Contact</h3>
        <p><strong>Operator:</strong> [INSERT STUDENT TEAM OR LEGAL NAME], [INSERT CITY, STATE, INDIA] · <strong>Support Email:</strong> [INSERT SUPPORT EMAIL].</p>
      </article>
    </section>
  `;
}

export function refundPage() {
  return `
    <section class="page-section legal-page">
      <div class="page-intro">
        <div>
          <p class="eyebrow">India beta · Payments &amp; Refunds</p>
          <h2>Refund Policy</h2>
          <p>Beta draft: Drafted for a student/non-commercial India beta and should be reviewed by a qualified lawyer before public launch.</p>
        </div>
        <div class="page-actions">
          <button class="button button-secondary" type="button" data-route-action="home">Back to Home</button>
        </div>
      </div>
      <article class="card legal-card">
        <p class="legal-highlight"><strong>Free student/non-commercial beta:</strong> MemoCare does not charge fees, accept payments, or sell subscriptions.</p>

        <h3>1. No payments processed by MemoCare</h3>
        <p>Because MemoCare is currently free to use during the India beta, there are no paid charges or subscriptions to refund. Never enter credit card, debit card, UPI, or bank account details in MemoCare.</p>

        <h3>2. Optional third-party services</h3>
        <p>The optional MemoCare AI feature uses Puter.js under Puter’s own user-pays sign-in model, separate from MemoCare. Any charges incurred directly with external providers or telecom data plans are outside MemoCare’s billing.</p>

        <h3>3. Future commercial changes</h3>
        <p>If paid plans are ever introduced later in India, full pricing, cancellation steps, tax disclosures, and refund rules under the Indian Consumer Protection Act will be published before any charge is enabled.</p>

        <h3>4. Operator &amp; Contact</h3>
        <p><strong>Operator:</strong> [INSERT STUDENT TEAM OR LEGAL NAME], [INSERT CITY, STATE, INDIA] · <strong>Support Email:</strong> [INSERT SUPPORT EMAIL].</p>
      </article>
    </section>
  `;
}
