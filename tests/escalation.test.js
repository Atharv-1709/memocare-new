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

const { store } = await import("../js/storage.js");
const {
  evaluateMissedMedicineEscalation,
  evaluateUnconfirmedCheckInEscalation,
  notifyEmergencyHelpOpened,
  requestPatientCheckIn
} = await import("../js/escalation.js");
const { todayKey } = await import("../js/utils.js");

test("missed medicine twice triggers a single caregiver escalation notice", () => {
  store.reset();
  const now = new Date(2026, 11, 10, 18, 0, 0);
  const today = todayKey(now);

  store.update((d) => {
    d.profile.patientName = "Amma";
    d.settings.caregiverAlerts.multipleMissed = 2;
    d.doseHistory.push(
      { id: "d1", medicationId: "m1", medicationName: "Aspirin", status: "missed", date: today, scheduledTime: "08:00", timestamp: now.toISOString() },
      { id: "d2", medicationId: "m2", medicationName: "Metformin", status: "missed", date: today, scheduledTime: "13:00", timestamp: now.toISOString() }
    );
  });

  const first = evaluateMissedMedicineEscalation(now);
  assert.ok(first);
  assert.equal(first.rule, "missed-medicine");
  assert.match(first.message, /missed 2 medicines today/);

  // Re-evaluating within cooldown does not spam another alert
  const duplicate = evaluateMissedMedicineEscalation(new Date(now.getTime() + 60_000));
  assert.equal(duplicate, null);
  assert.equal(store.data.softSignals.length, 1);
});

test("unconfirmed check-in triggers 'No response after 30 minutes. Please check in.' and clears when confirmed", () => {
  store.reset();
  const start = new Date(2026, 11, 10, 15, 0, 0);
  requestPatientCheckIn("Please confirm you are okay.", start);

  // Before 30 min -> no escalation
  const early = evaluateUnconfirmedCheckInEscalation(new Date(start.getTime() + 20 * 60_000));
  assert.equal(early, null);

  // At 31 min -> triggers exact escalation message once
  const after30 = evaluateUnconfirmedCheckInEscalation(new Date(start.getTime() + 31 * 60_000));
  assert.ok(after30);
  assert.equal(after30.rule, "unconfirmed-checkin");
  assert.equal(after30.message, "No response after 30 minutes. Please check in.");

  // Re-evaluating for same pending check-in does not duplicate
  assert.equal(evaluateUnconfirmedCheckInEscalation(new Date(start.getTime() + 45 * 60_000)), null);
  assert.equal(store.data.softSignals.length, 1);

  // If patient confirms a new check-in within 30 min, pendingCheckIn clears
  const start2 = new Date(2026, 11, 10, 17, 0, 0);
  requestPatientCheckIn("Evening check-in", start2);
  store.update((d) => {
    d.checkIns.push({ id: "c1", type: "okay", title: "I'm okay", timestamp: new Date(start2.getTime() + 5 * 60_000).toISOString() });
  });
  assert.equal(evaluateUnconfirmedCheckInEscalation(new Date(start2.getTime() + 35 * 60_000)), null);
  assert.equal(store.data.pendingCheckIn, null);
});

test("opening Emergency Help notifies caregiver once per cooldown window", () => {
  store.reset();
  const now = new Date(2026, 11, 10, 19, 0, 0);
  store.update((d) => {
    d.profile.patientName = "Amma";
  });

  const sig = notifyEmergencyHelpOpened(now);
  assert.ok(sig);
  assert.equal(sig.rule, "emergency-opened");
  assert.match(sig.message, /opened Emergency Help/);

  // Re-opening 2 minutes later does not spam
  assert.equal(notifyEmergencyHelpOpened(new Date(now.getTime() + 2 * 60_000)), null);
  assert.equal(store.data.softSignals.length, 1);
});

