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
const { termsPage, privacyPage, disclaimerPage } = await import("../js/legal.js");
const { renderAuth } = await import("../js/auth.js");
const { medicationPage, todayMedicationTimeline } = await import("../js/medications.js");
const { emergencyPage } = await import("../js/assistance.js");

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
