import { store } from "./storage.js";
import { sync } from "./sync.js";
import { toast } from "./notifications.js";
import { sendPushOrEndpointAlert } from "./alerts.js";
import { dueMedications, doseStatus } from "./medications.js";
import { escapeHtml, todayKey, uid } from "./utils.js";

function patientDisplayName() {
  return store.data.profile.patientName
    || (store.data.profile.role === "patient" ? store.data.profile.name : "")
    || "Patient";
}

function recentlySignaled(rule, topic, cooldownMs, now) {
  const cutoff = now.getTime() - cooldownMs;
  return (store.data.softSignals || []).some((sig) => {
    const sameRule = (sig.rule || "") === rule;
    const sameTopic = !topic || sig.topic === topic;
    return sameRule && sameTopic && new Date(sig.timestamp).getTime() >= cutoff;
  });
}

export function dispatchEscalation({ rule, topic = rule, count = 1, message, now = new Date(), cooldownMs = 60 * 60 * 1000 }) {
  if (!message || recentlySignaled(rule, topic, cooldownMs, now)) {
    return null;
  }

  const signal = {
    id: uid("signal"),
    topic,
    rule,
    severity: "escalation",
    count,
    message: message.slice(0, 400),
    timestamp: now.toISOString(),
    acknowledged: false
  };

  store.update((data) => {
    data.softSignals.push(signal);
    data.softSignals = data.softSignals.slice(-100);
  });

  sync.push();
  if (sync.configured && (sync.linked || store.data.profile.linkedRoomId)) {
    sync.sendAlert({
      type: "escalation",
      patientName: patientDisplayName(),
      message: signal.message
    }).catch(() => {});
  }
  sendPushOrEndpointAlert({
    type: "escalation",
    patientName: patientDisplayName(),
    message: signal.message
  }).catch(() => {});

  return signal;
}

export function evaluateMissedMedicineEscalation(now = new Date()) {
  const today = todayKey(now);
  const threshold = store.data.settings.caregiverAlerts?.multipleMissed ?? 2;
  const dueMissed = dueMedications(now).filter((med) => doseStatus(med.id, today) === "missed");

  const seenIds = new Set(dueMissed.map((m) => m.id));
  const extraMissed = (store.data.doseHistory || []).filter(
    (d) => d.date === today && d.status === "missed" && !seenIds.has(d.medicationId)
  );
  const missedNames = [
    ...dueMissed.map((m) => m.name),
    ...extraMissed.map((d) => d.medicationName || "Medicine")
  ];

  if (missedNames.length < threshold) return null;

  const pName = patientDisplayName();
  const listText = missedNames.slice(0, 3).join(", ");
  return dispatchEscalation({
    rule: "missed-medicine",
    topic: `missed:${today}`,
    count: missedNames.length,
    message: `${pName} missed ${missedNames.length} medicines today (${listText}). Please check in.`,
    now,
    cooldownMs: 6 * 60 * 60 * 1000
  });
}

export function evaluateUnconfirmedCheckInEscalation(now = new Date()) {
  const pending = store.data.pendingCheckIn;
  if (!pending?.requestedAt) return null;

  const requestedMs = new Date(pending.requestedAt).getTime();
  if (!Number.isFinite(requestedMs)) return null;

  // Clear pending check-in automatically if patient confirmed check-in or a dose afterward
  const confirmedCheckIn = (store.data.checkIns || []).some(
    (c) => new Date(c.timestamp).getTime() >= requestedMs
  );
  const confirmedDose = (store.data.doseHistory || []).some(
    (d) => ["taken", "skipped", "postponed"].includes(d.status) && new Date(d.timestamp).getTime() >= requestedMs
  );
  if (confirmedCheckIn || confirmedDose) {
    store.update((data) => { data.pendingCheckIn = null; });
    sync.push();
    return null;
  }

  const graceMinutes = store.data.settings.caregiverAlerts?.checkInResponseMinutes ?? 30;
  const elapsedMinutes = (now.getTime() - requestedMs) / 60_000;
  if (elapsedMinutes < graceMinutes) return null;

  return dispatchEscalation({
    rule: "unconfirmed-checkin",
    topic: `checkin:${pending.id}`,
    count: Math.round(elapsedMinutes),
    message: `No response after ${graceMinutes} minutes. Please check in.`,
    now,
    cooldownMs: 24 * 60 * 60 * 1000
  });
}

export function notifyEmergencyHelpOpened(now = new Date()) {
  const alerts = store.data.settings.caregiverAlerts || {};
  if (alerts.emergency === false || alerts.notifyOnEmergencyOpen === false) return null;

  const pName = patientDisplayName();
  return dispatchEscalation({
    rule: "emergency-opened",
    topic: "emergency-opened",
    count: 1,
    message: `${pName} opened Emergency Help. Please check in to see if they need assistance.`,
    now,
    cooldownMs: 15 * 60 * 1000
  });
}

export function requestPatientCheckIn(reason = "Please tap I am okay to confirm you are fine.", now = new Date()) {
  const pending = {
    id: uid("chkreq"),
    requestedAt: now.toISOString(),
    reason: String(reason).slice(0, 240),
    requestedBy: store.data.profile.role || "caregiver"
  };
  store.update((data) => {
    data.pendingCheckIn = pending;
  });
  sync.push();
  return pending;
}

export function startPendingCheckInIfNone(reason = "Reminder alarm triggered — waiting for check-in.", now = new Date()) {
  if (store.data.pendingCheckIn?.requestedAt) return store.data.pendingCheckIn;
  return requestPatientCheckIn(reason, now);
}

export function clearPendingCheckIn() {
  if (!store.data.pendingCheckIn) return;
  store.update((data) => {
    data.pendingCheckIn = null;
  });
  sync.push();
}

export function evaluateAllEscalations(now = new Date()) {
  const missedSignal = evaluateMissedMedicineEscalation(now);
  const checkInSignal = evaluateUnconfirmedCheckInEscalation(now);
  return { missedSignal, checkInSignal };
}

export function pendingCheckInBannerMarkup() {
  const pending = store.data.pendingCheckIn;
  if (!pending?.requestedAt) return "";
  return `
    <article class="card pending-checkin-card" role="status" aria-live="polite">
      <div class="card-header">
        <div>
          <p class="eyebrow">Check-in requested</p>
          <h3>Are you doing okay?</h3>
          <p class="card-subtitle">${escapeHtml(pending.reason || "Tap below so your family knows you are safe.")}</p>
        </div>
        <button class="button button-primary" type="button" data-action="check-in">✓ I am okay</button>
      </div>
    </article>
  `;
}

export function escalationRulesCardMarkup() {
  const alerts = store.data.settings.caregiverAlerts || {};
  const pending = store.data.pendingCheckIn;
  return `
    <article class="card span-12 escalation-rules-card">
      <div class="card-header">
        <div>
          <p class="eyebrow">Caregiver escalation rules</p>
          <h3>Safety escalation without constant alerts</h3>
          <p class="card-subtitle">Notifies once per cooldown window if medicine is missed ${alerts.multipleMissed ?? 2}×, check-in goes unconfirmed for ${alerts.checkInResponseMinutes ?? 30} min, or Emergency Help is opened.</p>
        </div>
        <div class="row-actions">
          <button class="button button-secondary button-small" type="button" data-escalation-action="request-checkin">Request check-in</button>
          <button class="button button-ghost button-small" type="button" data-escalation-action="run-check">Evaluate rules now</button>
        </div>
      </div>
      <div class="escalation-rule-pills">
        <span class="status-pill status-info">Missed medicine: ${alerts.multipleMissed ?? 2}× today</span>
        <span class="status-pill status-info">No-response timeout: ${alerts.checkInResponseMinutes ?? 30} min</span>
        <span class="status-pill ${alerts.notifyOnEmergencyOpen !== false ? "status-safe" : "status-info"}">Emergency opened: ${alerts.notifyOnEmergencyOpen !== false ? "On" : "Off"}</span>
        ${pending ? `<span class="status-pill status-warning">Waiting for check-in since ${escapeHtml(new Date(pending.requestedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }))}</span>` : ""}
      </div>
    </article>
  `;
}

export function handleEscalationAction(target, helpers) {
  const action = target.closest("[data-escalation-action]")?.dataset.escalationAction;
  if (!action) return false;
  if (store.data.profile.role !== "caregiver") {
    toast("Only a caregiver can trigger escalation checks or request check-ins.", { type: "info" });
    return true;
  }

  if (action === "request-checkin") {
    requestPatientCheckIn("Your caregiver asked for a quick check-in. Please tap I am okay.");
    toast("Check-in requested. If not confirmed within the timeout, an escalation note will trigger.");
    helpers.refresh();
    return true;
  }

  if (action === "run-check") {
    const { missedSignal, checkInSignal } = evaluateAllEscalations();
    if (missedSignal || checkInSignal) {
      toast("Escalation rule triggered a caregiver notice.", { type: "warning" });
    } else {
      toast("No new escalation rules triggered right now.");
    }
    helpers.refresh();
    return true;
  }

  return false;
}

