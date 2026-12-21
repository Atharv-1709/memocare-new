import test from "node:test";
import assert from "node:assert/strict";

const memoryStorage = new Map();
globalThis.localStorage ??= {
  getItem: (k) => memoryStorage.get(k) ?? null,
  setItem: (k, v) => memoryStorage.set(k, String(v)),
  removeItem: (k) => memoryStorage.delete(k)
};
globalThis.sessionStorage ??= {
  getItem: () => null,
  setItem: () => {}
};

const { store, validateData } = await import("../js/storage.js");
const { safeUrl, safeMediaUrl } = await import("../js/utils.js");
const { termsPage, privacyPage, cookiesPage, disclaimerPage } = await import("../js/legal.js");
const { renderAuth } = await import("../js/auth.js");
const { medicationPage, todayMedicationTimeline } = await import("../js/medications.js");
const { emergencyPage, peoplePage, memoriesPage } = await import("../js/assistance.js");

test("legal pages render required India beta sections and disclaimers", () => {
  const terms = termsPage();
  assert.match(terms, /Terms of Use/);
  assert.match(terms, /Governing law: India/);
  assert.match(terms, /By using MemoCare, you agree to use it only as a supportive care tool/);
  assert.match(terms, /Beta draft:/);

  const privacy = privacyPage();
  assert.match(privacy, /Privacy Policy/);
  assert.match(privacy, /Do not sell user data/);
  assert.match(privacy, /India-only beta/);

  const disclaimer = disclaimerPage();
  assert.match(disclaimer, /Medical &amp; Emergency Disclaimer/);
  assert.match(disclaimer, /MemoCare does not provide medical advice, diagnosis, treatment, prescriptions or emergency response/);
  assert.match(disclaimer, /Call emergency services, contact a doctor, call family or go to the nearest hospital/);
});

test("onboarding renders separate patient and caregiver consent screens", () => {
  const start = renderAuth("start");
  assert.match(start, /Are you using MemoCare as a patient or caregiver\?/);
  assert.match(start, /Terms of Use/);

  const patient = renderAuth("patient");
  assert.match(patient, /It is not a doctor or emergency service/);
  assert.match(patient, /I understand and agree/);
  assert.match(patient, /Emergency contact name/);
  assert.match(patient, /Emergency contact phone/);

  const caregiver = renderAuth("caregiver");
  assert.match(caregiver, /Only add patient information if you have permission or legal authority/);
  assert.match(caregiver, /I understand and agree/);
  assert.doesNotMatch(caregiver, /Emergency contact name/);
  assert.doesNotMatch(caregiver, /Emergency contact phone/);
});

test("medication and emergency screens show calm, non-overpromising copy and patient defaults to simplified view", () => {
  store.reset();
  const { data } = validateData({ profile: { role: "patient" } });
  assert.equal(data.settings.simplified, true);

  assert.match(medicationPage(), /MemoCare reminders are only a support tool\. Always follow your doctor’s advice and medicine label\./);
  assert.match(todayMedicationTimeline(), /There is no scheduled medicine to confirm right now\. Check Today for your next routine or appointment\./);

  const emergency = emergencyPage();
  assert.match(emergency, /MemoCare cannot call an ambulance or guarantee help will arrive/);
  assert.match(emergency, /Call family/);
  assert.match(emergency, /Show emergency contacts/);
  assert.match(emergency, /Show saved address/);
  assert.match(emergency, /I understand/);
});

test("cookie policy, operator details, media/url sanitization, and descriptive image alt text work", () => {
  const cookies = cookiesPage();
  assert.match(cookies, /Cookie Policy/);
  assert.match(cookies, /No analytics or advertising cookies/);
  assert.match(cookies, /Atharv Aggarwal/);
  assert.match(cookies, /atharvaggarwal11@gmail\.com/);

  assert.equal(safeUrl("javascript:alert(1)"), "");
  assert.equal(safeUrl("https://www.google.com/maps?q=1,2"), "https://www.google.com/maps?q=1,2");
  assert.equal(safeMediaUrl("data:text/html;base64,PHNjcmlwdD4="), "");
  assert.equal(safeMediaUrl("data:image/jpeg;base64,/9j/4AAQ=="), "data:image/jpeg;base64,/9j/4AAQ==");
  assert.equal(safeMediaUrl("data:audio/webm;codecs=opus;base64,GkXfo59="), "data:audio/webm;codecs=opus;base64,GkXfo59=");

  store.reset();
  store.update((data) => {
    data.people.push({ id: "p1", name: "Asha", relationship: "Mother", photo: "data:image/png;base64,AAAA", voiceNote: "", memories: "", identification: "", lastInteraction: "", faceDescriptor: [] });
    data.memories.push({ id: "m1", title: "Tea by the garden", date: "2026-12-01", mood: "calm", peopleTags: "", placeTags: "", text: "Evening tea", photo: "data:image/png;base64,AAAA", voiceNote: "", createdAt: "2026-12-01T10:00:00Z" });
    data.medications.push({ id: "med1", name: "Aspirin", dosage: "75mg", form: "tablet", time: "08:00", frequency: "daily", startDate: "", endDate: "", foodTiming: "after", instructions: "", color: "#4f8edc", shape: "round", photo: "data:image/png;base64,AAAA", active: true });
  });

  assert.match(peoplePage(), /alt="Photo of Asha"/);
  assert.match(memoriesPage(), /alt="Photo for memory: Tea by the garden"/);
  assert.match(medicationPage(), /alt="Aspirin photo"/);
});

test("regional emergency, ambulance, and police numbers render automatically in emergency panel", () => {
  store.reset();
  const validated = validateData({
    settings: {
      regionEmergencyNumber: "112",
      ambulanceNumber: "108",
      policeNumber: "100"
    }
  });
  assert.equal(validated.data.settings.regionEmergencyNumber, "112");
  assert.equal(validated.data.settings.ambulanceNumber, "108");
  assert.equal(validated.data.settings.policeNumber, "100");

  store.update((data) => {
    data.settings.regionEmergencyNumber = "112";
    data.settings.ambulanceNumber = "108";
    data.settings.policeNumber = "100";
  });

  const html = emergencyPage();
  assert.match(html, /href="tel:112"[^>]*>Call emergency services \(112\)/);
  assert.match(html, /href="tel:108"[^>]*>Call ambulance \(108\)/);
  assert.match(html, /href="tel:100"[^>]*>Call police \(100\)/);
});
