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
globalThis.document ??= {
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  dispatchEvent: () => {}
};

const { store } = await import("../js/storage.js");
const { medicationPage, handleMedicationAction } = await import("../js/medications.js");
const { syncLinkCardMarkup, peoplePage, todayPage, handleAssistanceAction } = await import("../js/assistance.js");
const { placesPage, handleMapAction } = await import("../js/maps.js");
const { recognitionPage } = await import("../js/recognition.js");
const { handleEscalationAction } = await import("../js/escalation.js");
const { handleFamiliarVoiceAction } = await import("../js/familiar-voice.js");

function fakeTarget(attrs) {
  return {
    type: "button",
    checked: false,
    value: "",
    dataset: { ...attrs },
    closest(selector) {
      const match = selector.match(/^\[([^=\]]+)(?:="([^"]+)")?\]$/);
      if (!match) return null;
      const attr = match[1].replace(/^data-/, "").replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      if (!(attr in attrs)) return null;
      if (match[2] && attrs[attr] !== match[2]) return null;
      return { dataset: { ...attrs }, type: "button", checked: false, value: "" };
    }
  };
}

test("patients cannot see or trigger medication add/edit/delete controls", () => {
  store.reset();
  store.update((d) => { d.profile.role = "patient"; });

  const patientHtml = medicationPage();
  assert.doesNotMatch(patientHtml, /data-med-action="add"/);

  let openedForm = false;
  const handled = handleMedicationAction(fakeTarget({ medAction: "add" }), {
    openForm: () => { openedForm = true; },
    confirm: () => { openedForm = true; },
    refresh: () => {}
  });
  assert.equal(handled, true);
  assert.equal(openedForm, false);

  store.update((d) => { d.profile.role = "caregiver"; });
  const caregiverHtml = medicationPage();
  assert.match(caregiverHtml, /data-med-action="add"/);
});

test("patients cannot generate or disconnect from sync rooms", async () => {
  store.reset();
  store.update((d) => { d.profile.role = "patient"; });

  const patientCard = syncLinkCardMarkup("patient");
  assert.doesNotMatch(patientCard, /data-sync-action="create"/);
  assert.doesNotMatch(patientCard, /data-sync-action="leave"/);

  let confirmed = false;
  const helpers = {
    openForm: () => { confirmed = true; },
    confirm: () => { confirmed = true; },
    refresh: () => {}
  };
  assert.equal(await handleAssistanceAction(fakeTarget({ syncAction: "leave" }), helpers), true);
  assert.equal(await handleAssistanceAction(fakeTarget({ syncAction: "create" }), helpers), true);
  assert.equal(confirmed, false);
});

test("patients cannot add/edit/delete people, routines, places, face enrollments, voice clips, or escalation checks", async () => {
  store.reset();
  store.update((d) => { d.profile.role = "patient"; });

  assert.doesNotMatch(peoplePage(), /data-person-action="add"/);
  assert.doesNotMatch(todayPage(), /data-routine-action="add"/);
  assert.doesNotMatch(placesPage(), /data-place-action="add"/);
  assert.doesNotMatch(recognitionPage(), /data-face-action="enroll"/);

  let mutated = false;
  const helpers = {
    openForm: () => { mutated = true; },
    confirm: () => { mutated = true; },
    refresh: () => {}
  };

  assert.equal(await handleAssistanceAction(fakeTarget({ personAction: "add" }), helpers), true);
  assert.equal(await handleAssistanceAction(fakeTarget({ routineAction: "add" }), helpers), true);
  assert.equal(await handleAssistanceAction(fakeTarget({ planAction: "add" }), helpers), true);
  assert.equal(await handleMapAction(fakeTarget({ placeAction: "add" }), helpers), true);
  assert.equal(await handleFamiliarVoiceAction(fakeTarget({ fvAction: "open-recorder" }), helpers), true);
  assert.equal(handleEscalationAction(fakeTarget({ escalationAction: "request-checkin" }), helpers), true);
  assert.equal(mutated, false);
});
