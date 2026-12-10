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

const { validateData, SCHEMA_VERSION, store } = await import("../js/storage.js");
const {
  answerRepeatedQuestion,
  computeNextAction,
  findVoicePrompt,
  isEveningCalmActive
} = await import("../js/familiar-voice.js");
const { todayKey } = await import("../js/utils.js");

test("schema validates Familiar Voice clips, meals, evening calm, and soft signal settings", () => {
  const { data } = validateData({
    schemaVersion: SCHEMA_VERSION,
    settings: {
      caregiverAlerts: { repeatedQuestionThreshold: 1 },
      eveningCalm: { enabled: true, startTime: "18:30", endTime: "21:00" }
    },
    voicePrompts: [
      { title: "Amma, it's time for your tablet", category: "medication", speakerName: "Priya", audioData: "data:audio/webm;base64,AAA=" },
      { title: "", category: "medication", audioData: "data:audio/webm;base64,BBB=" }
    ],
    mealLogs: [{ mealType: "lunch", label: "Lunch", date: "2026-12-10", time: "12:30" }]
  });
  assert.equal(data.settings.caregiverAlerts.repeatedQuestionThreshold, 2);
  assert.equal(data.settings.eveningCalm.startTime, "18:30");
  assert.equal(data.voicePrompts.length, 1);
  assert.equal(data.mealLogs.length, 1);
});

test("Smart Next Action prioritizes due medicine, then meal/hydration, then family", () => {
  store.reset();
  const base = new Date();
  const morning = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1, 9, 0, 0);
  const today = todayKey(morning);

  store.update((d) => {
    d.medications.push({
      id: "med-1",
      name: "Metformin",
      dosage: "500 mg",
      time: "09:00",
      frequency: "daily",
      active: true
    });
  });

  const action1 = computeNextAction(morning);
  assert.equal(action1.kind, "medication");
  assert.match(action1.title, /Take morning medicine: Metformin/);

  store.update((d) => {
    d.doseHistory.push({
      id: "dose-1",
      medicationId: "med-1",
      medicationName: "Metformin",
      status: "taken",
      date: today,
      scheduledTime: "09:00",
      timestamp: morning.toISOString()
    });
  });

  const action2 = computeNextAction(morning);
  assert.equal(action2.kind, "meal");
  assert.equal(action2.title, "Have breakfast");

  store.update((d) => {
    d.mealLogs.push({
      id: "meal-1",
      mealType: "breakfast",
      label: "Breakfast",
      date: today,
      time: "09:15",
      timestamp: morning.toISOString(),
      loggedBy: "patient"
    });
  });

  const action3 = computeNextAction(morning);
  assert.equal(action3.kind, "hydration");
  assert.equal(action3.title, "Drink water");
});

test("Ask me again answers from logged events, falls back to calling family when unsure, and emits only one soft caregiver signal per hour", () => {
  store.reset();
  const now = new Date(2026, 11, 10, 13, 0, 0);
  const today = todayKey(now);

  store.update((d) => {
    d.profile.patientName = "Amma";
    d.profile.emergencyContactId = "p-1";
    d.people.push({ id: "p-1", name: "Priya", relationship: "Daughter", phone: "+919876543210" });
    d.settings.caregiverAlerts.repeatedQuestionThreshold = 3;
    d.doseHistory.push({
      id: "dose-1",
      medicationId: "med-1",
      medicationName: "Amlodipine",
      status: "taken",
      date: today,
      scheduledTime: "09:00",
      timestamp: new Date(2026, 11, 10, 9, 5, 0).toISOString()
    });
  });

  const medRes = answerRepeatedQuestion("Did I take my medicine?", "medication", now);
  assert.equal(medRes.uncertain, false);
  assert.match(medRes.answer, /Yes, you took your .*Amlodipine/);

  const unsureRes = answerRepeatedQuestion("Did I eat?", "meal", now);
  assert.equal(unsureRes.uncertain, true);
  assert.match(unsureRes.answer, /Let me call your daughter \(Priya\)/);

  // Ask about meal 3 more times in the same hour (total 4 >= threshold 3) -> only 1 soft signal emitted
  answerRepeatedQuestion("Did I eat?", "meal", now);
  answerRepeatedQuestion("Did I eat?", "meal", now);
  answerRepeatedQuestion("Did I eat?", "meal", now);
  assert.equal(store.data.softSignals.length, 1);
  assert.equal(store.data.softSignals[0].topic, "meal");
});

test("Evening Calm Mode evaluates configured time windows accurately", () => {
  store.reset();
  store.update((d) => {
    d.settings.eveningCalm = { enabled: true, startTime: "18:00", endTime: "21:30" };
    d.voicePrompts.push({
      id: "vp-1",
      title: "I'll call you at 5",
      category: "evening",
      speakerName: "Priya",
      audioData: "data:audio/webm;base64,AAA=",
      consentConfirmed: true
    });
  });

  assert.equal(isEveningCalmActive(new Date(2026, 11, 10, 14, 0, 0)), false);
  assert.equal(isEveningCalmActive(new Date(2026, 11, 10, 19, 30, 0)), true);
  assert.equal(findVoicePrompt("evening")?.speakerName, "Priya");
});
