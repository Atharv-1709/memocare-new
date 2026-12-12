import { store } from "./storage.js";
import { sync } from "./sync.js";
import { voice } from "./voice.js";
import { toast } from "./notifications.js";
import { getLanguageMeta } from "./i18n.js";
import { dueMedications, doseStatus } from "./medications.js";
import { escapeHtml, formatTime, todayKey, uid } from "./utils.js";

export const MAX_VOICE_CLIPS = 20;

export const VOICE_CATEGORIES = [
  { value: "medication", label: "Medicine reminder" },
  { value: "meal", label: "Mealtime" },
  { value: "hydration", label: "Drink water" },
  { value: "routine", label: "Daily routine" },
  { value: "checkin", label: "Check-in & call" },
  { value: "evening", label: "Evening calm" },
  { value: "general", label: "General reassurance" }
];

export const SUGGESTED_PROMPTS = [
  { title: "Amma, it's time for your tablet", category: "medication" },
  { title: "It's lunchtime, you're safe", category: "meal" },
  { title: "Time to drink a glass of water", category: "hydration" },
  { title: "I'll call you at 5", category: "evening" },
  { title: "Good job, you're doing great today", category: "checkin" }
];

let activeAudio = null;
let lastAskResult = null;
let eveningCalmBypass = false;
let eveningCalmPreview = false;

function primaryContact() {
  return store.data.people.find((p) => p.id === store.data.profile.emergencyContactId)
    || store.data.people.find((p) => p.phone)
    || store.data.people[0]
    || null;
}

function patientDisplayName() {
  return store.data.profile.patientName
    || (store.data.profile.role === "patient" ? store.data.profile.name : "")
    || "You";
}

function categoryLabel(category) {
  return VOICE_CATEGORIES.find((c) => c.value === category)?.label || "General";
}

export function findVoicePrompt(category = "general") {
  const clips = store.data.voicePrompts || [];
  if (!clips.length) return null;
  return clips.find((c) => c.category === category)
    || (category === "evening" ? clips.find((c) => c.category === "checkin") : null)
    || clips.find((c) => c.category === "general")
    || null;
}

export function stopFamiliarVoice() {
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
    } catch {
      /* ignore */
    }
    activeAudio = null;
  }
}

export async function playFamiliarVoice(category = "general", fallbackText = "", clipId = "") {
  stopFamiliarVoice();
  voice.stopSpeaking();

  const clips = store.data.voicePrompts || [];
  const clip = clipId
    ? clips.find((c) => c.id === clipId)
    : findVoicePrompt(category);

  if (clip?.audioData && typeof Audio !== "undefined") {
    try {
      const audio = new Audio(clip.audioData);
      activeAudio = audio;
      audio.onended = () => {
        if (activeAudio === audio) activeAudio = null;
      };
      await audio.play();
      return { played: "clip", clip };
    } catch {
      activeAudio = null;
      // Fall back to gentle TTS if browser blocks or audio fails
    }
  }

  if (fallbackText) {
    voice.speak(fallbackText, { rate: 0.88 });
    return { played: "tts", clip: null };
  }
  return { played: "none", clip: null };
}

function parseMinutes(hhmm) {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return NaN;
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function isEveningCalmActive(now = new Date(), { allowAuto = true } = {}) {
  if (eveningCalmPreview) return true;
  if (!allowAuto || eveningCalmBypass) return false;
  const cfg = store.data.settings.eveningCalm;
  if (!cfg?.enabled) return false;
  const start = parseMinutes(cfg.startTime || "18:00");
  const end = parseMinutes(cfg.endTime || "21:30");
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
  const current = now.getHours() * 60 + now.getMinutes();
  if (start <= end) return current >= start && current <= end;
  return current >= start || current <= end;
}

export function resetEveningCalmSessionFlags() {
  eveningCalmBypass = false;
  eveningCalmPreview = false;
}

export function computeNextAction(now = new Date()) {
  const locale = getLanguageMeta().locale;
  const today = todayKey(now);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const hour = now.getHours();

  // 1. Due medication check
  const due = dueMedications(now).filter((med) => doseStatus(med.id, today) === "due");
  const nextMed = due[0];
  if (nextMed) {
    const medMinutes = parseMinutes(nextMed.time);
    const isDueNow = !Number.isFinite(medMinutes) || medMinutes <= currentMinutes + 30;
    if (isDueNow) {
      const timeLabel = nextMed.time ? formatTime(nextMed.time, locale) : "now";
      const periodWord = medMinutes < 12 * 60 ? "morning" : medMinutes < 17 * 60 ? "afternoon" : "evening";
      return {
        kind: "medication",
        category: "medication",
        medicationId: nextMed.id,
        title: `Take ${periodWord} medicine: ${nextMed.name}`,
        subtitle: `${nextMed.dosage || "Scheduled dose"} · Due at ${timeLabel}`,
        badge: medMinutes <= currentMinutes ? "Due now" : "Coming up",
        badgeClass: "status-warning",
        primaryLabel: "✓ I took it",
        primaryAttrs: `data-dose-status="taken" data-medication-id="${escapeHtml(nextMed.id)}"`,
        voiceScript: `It is time to take your ${periodWord} medicine, ${nextMed.name}${nextMed.dosage ? `, ${nextMed.dosage}` : ""}.`,
        isMedication: true
      };
    }
  }

  // 2. Hydration & meal check
  const todayMeals = (store.data.mealLogs || []).filter((m) => m.date === today);
  const hasMeal = (type) => todayMeals.some((m) => m.mealType === type);
  const recentWater = todayMeals
    .filter((m) => m.mealType === "water")
    .some((m) => (now.getTime() - new Date(m.timestamp).getTime()) < 3 * 60 * 60 * 1000);

  if (hour >= 7 && hour < 11 && !hasMeal("breakfast")) {
    return {
      kind: "meal",
      category: "meal",
      mealType: "breakfast",
      title: "Have breakfast",
      subtitle: "Enjoy a calm morning meal, then tap to mark it done.",
      badge: "Morning meal",
      badgeClass: "status-info",
      primaryLabel: "✓ I had breakfast",
      primaryAttrs: 'data-fv-action="log-meal" data-meal-type="breakfast"',
      voiceScript: "Good morning. It's time for breakfast whenever you're ready."
    };
  }
  if (hour >= 12 && hour < 15 && !hasMeal("lunch")) {
    return {
      kind: "meal",
      category: "meal",
      mealType: "lunch",
      title: "Have lunch",
      subtitle: "Take your time with lunch. Tap below once you've eaten.",
      badge: "Lunchtime",
      badgeClass: "status-info",
      primaryLabel: "✓ I had lunch",
      primaryAttrs: 'data-fv-action="log-meal" data-meal-type="lunch"',
      voiceScript: "It's lunchtime, you're safe. Take your time eating."
    };
  }
  if (hour >= 19 && hour < 22 && !hasMeal("dinner")) {
    return {
      kind: "meal",
      category: "meal",
      mealType: "dinner",
      title: "Have dinner",
      subtitle: "Enjoy a light, calm dinner and tap when finished.",
      badge: "Dinner",
      badgeClass: "status-info",
      primaryLabel: "✓ I had dinner",
      primaryAttrs: 'data-fv-action="log-meal" data-meal-type="dinner"',
      voiceScript: "It's dinnertime. Eat slowly and comfortably."
    };
  }
  if (hour >= 9 && hour < 21 && !recentWater) {
    return {
      kind: "hydration",
      category: "hydration",
      title: "Drink water",
      subtitle: "A few sips of water help you stay comfortable and alert.",
      badge: "Hydration",
      badgeClass: "status-info",
      primaryLabel: "✓ I drank water",
      primaryAttrs: 'data-fv-action="log-meal" data-meal-type="water"',
      voiceScript: "Time to drink a glass of water."
    };
  }

  // 3. Pending routine or today's appointment
  const nextRoutine = (store.data.routines || []).find((r) => !r.completedAt);
  if (nextRoutine) {
    return {
      kind: "routine",
      category: "routine",
      title: `Check Today: ${nextRoutine.name}`,
      subtitle: `${nextRoutine.time ? `Planned for ${formatTime(nextRoutine.time, locale)} · ` : ""}${nextRoutine.steps?.length || 1} simple step(s)`,
      badge: "Today's plan",
      badgeClass: "status-info",
      primaryLabel: "✓ Mark complete",
      primaryAttrs: `data-routine-done-id="${escapeHtml(nextRoutine.id)}"`,
      secondaryLabel: "Open Today",
      secondaryAttrs: 'data-route-action="today"',
      voiceScript: `Your next plan is ${nextRoutine.name}. You can open Today to see each step.`
    };
  }

  if (nextMed) {
    const timeLabel = nextMed.time ? formatTime(nextMed.time, locale) : "";
    return {
      kind: "medication",
      category: "medication",
      medicationId: nextMed.id,
      title: `Next medicine: ${nextMed.name}`,
      subtitle: `${nextMed.dosage || "Scheduled dose"}${timeLabel ? ` · Scheduled at ${timeLabel}` : ""}`,
      badge: "Later today",
      badgeClass: "status-safe",
      primaryLabel: "Open medicines",
      primaryAttrs: 'data-route-action="medications"',
      voiceScript: `Your next medicine is ${nextMed.name}${timeLabel ? ` at ${timeLabel}` : ""}.`
    };
  }

  // 4. Default reassurance: Call family
  const contact = primaryContact();
  return {
    kind: "family",
    category: "checkin",
    title: contact ? `Call ${contact.name}` : "Call family",
    subtitle: "Everything scheduled so far is caught up. Tap to say hello or let them know you're okay.",
    badge: "All caught up",
    badgeClass: "status-safe",
    primaryLabel: contact?.phone ? `📞 Call ${contact.name}` : "Call family",
    primaryHref: contact?.phone ? `tel:${contact.phone}` : "",
    primaryAttrs: contact?.phone ? "" : 'data-route-action="people"',
    secondaryLabel: "✓ I am okay",
    secondaryAttrs: 'data-action="check-in"',
    voiceScript: contact ? `Everything is up to date. You can call ${contact.name} anytime.` : "Everything is up to date."
  };
}

export function nextActionCardMarkup(now = new Date()) {
  const action = computeNextAction(now);
  const clip = findVoicePrompt(action.category);
  const voiceBtnLabel = clip
    ? `🔊 Hear ${escapeHtml(clip.speakerName)}'s voice`
    : "🔊 Read reminder";

  return `
    <article class="card next-action-card" data-next-action-kind="${escapeHtml(action.kind)}">
      <div class="card-header">
        <div>
          <p class="eyebrow">Smart Next Action</p>
          <h3>${escapeHtml(action.title)}</h3>
          <p class="card-subtitle">${escapeHtml(action.subtitle)}</p>
        </div>
        <span class="status-pill ${action.badgeClass}">${escapeHtml(action.badge)}</span>
      </div>
      <div class="next-action-controls">
        ${action.primaryHref
          ? `<a class="button button-primary" href="${escapeHtml(action.primaryHref)}">${escapeHtml(action.primaryLabel)}</a>`
          : `<button class="button button-primary" type="button" ${action.primaryAttrs}>${escapeHtml(action.primaryLabel)}</button>`}
        <button class="button button-secondary next-action-voice-btn" type="button" data-fv-action="play-next" data-fv-category="${escapeHtml(action.category)}" data-fv-fallback="${escapeHtml(action.voiceScript)}">
          ${voiceBtnLabel}
        </button>
        ${action.isMedication ? `
          <button class="button button-secondary button-small" type="button" data-dose-status="postponed" data-medication-id="${escapeHtml(action.medicationId)}">Later</button>
          <button class="button button-ghost button-small" type="button" data-dose-status="skipped" data-medication-id="${escapeHtml(action.medicationId)}">Skip</button>
        ` : ""}
        ${action.secondaryLabel ? `<button class="button button-ghost button-small" type="button" ${action.secondaryAttrs}>${escapeHtml(action.secondaryLabel)}</button>` : ""}
      </div>
    </article>
  `;
}

export function eveningCalmMarkup(now = new Date()) {
  const locale = getLanguageMeta().locale;
  const contact = primaryContact();
  const eveningClip = findVoicePrompt("evening") || findVoicePrompt("checkin") || findVoicePrompt("general");
  const caregiverNote = store.data.profile.caregiverMessage || "You are safe. Everything for today is taken care of.";
  const photos = [
    ...store.data.people.filter((p) => p.photo).map((p) => ({ src: p.photo, caption: `${p.name}${p.relationship ? ` · ${p.relationship}` : ""}` })),
    ...store.data.memories.filter((m) => m.photo).map((m) => ({ src: m.photo, caption: m.title }))
  ].slice(0, 4);

  return `
    <section class="page-section evening-calm-screen" aria-label="Evening calm mode">
      <article class="card evening-calm-hero">
        <div class="evening-calm-top">
          <span class="status-pill status-safe">Evening calm mode</span>
          <span class="evening-calm-clock" id="live-clock">${new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(now)}</span>
        </div>
        <h2>Good evening${patientDisplayName() !== "You" ? `, ${escapeHtml(patientDisplayName())}` : ""}.</h2>
        <p class="evening-calm-subtitle">It is winding-down time. You are safe here.</p>

        ${contact?.phone ? `
          <a class="button button-primary evening-call-hero-btn" href="tel:${escapeHtml(contact.phone)}">
            📞 Call ${escapeHtml(contact.name)}${contact.relationship ? ` (${escapeHtml(contact.relationship)})` : ""}
          </a>
        ` : `
          <button class="button button-primary evening-call-hero-btn" type="button" data-route-action="people">
            📞 Call family
          </button>
        `}
      </article>

      <article class="card evening-voice-card">
        <div class="card-header">
          <div>
            <p class="eyebrow">Familiar voice note</p>
            <h3>${eveningClip ? `Message from ${escapeHtml(eveningClip.speakerName)}` : "A calm reminder"}</h3>
          </div>
          <button class="button button-secondary" type="button" data-fv-action="play-category" data-fv-category="evening" data-fv-fallback="${escapeHtml(caregiverNote)}">
            🔊 ${eveningClip ? "Play family voice" : "Read calm note"}
          </button>
        </div>
        <p class="evening-note-quote">“${escapeHtml(eveningClip?.title || caregiverNote)}”</p>
      </article>

      ${photos.length ? `
        <article class="card">
          <div class="card-header"><div><p class="eyebrow">Loved ones &amp; memories</p><h3>Familiar faces</h3></div></div>
          <div class="evening-photo-strip">
            ${photos.map((item) => `
              <figure class="evening-photo-tile">
                <img src="${escapeHtml(item.src)}" alt="${escapeHtml(item.caption)}">
                <figcaption>${escapeHtml(item.caption)}</figcaption>
              </figure>
            `).join("")}
          </div>
        </article>
      ` : ""}

      <div class="evening-calm-footer">
        <button class="button button-secondary" type="button" data-action="check-in">✓ Let family know I am okay</button>
        <button class="button button-ghost" type="button" data-fv-action="exit-calm">Show full day view</button>
      </div>
    </section>
  `;
}

export function detectQuestionTopic(questionText = "", hint = "") {
  if (hint && ["medication", "meal", "hydration", "schedule", "family", "place"].includes(hint)) return hint;
  const q = questionText.toLowerCase();
  if (/med|pill|tablet|dose|capsule|दवा|गोर|دوائی/.test(q)) return "medication";
  if (/eat|ate|lunch|breakfast|dinner|food|meal|खाना|नाश्त|کھانا/.test(q)) return "meal";
  if (/water|drink|thirst|hydrate|पानी|پانی/.test(q)) return "hydration";
  if (/next|today|routine|plan|appoint|schedule|आज|آج/.test(q)) return "schedule";
  if (/who|family|daughter|son|call|visit|परिवार|फ़ोन|فون/.test(q)) return "family";
  if (/where|home|address|lost|घर|پتہ/.test(q)) return "place";
  return "general";
}

function topicDisplayName(topic) {
  const map = {
    medication: "medicine",
    meal: "meals",
    hydration: "drinking water",
    schedule: "today's schedule",
    family: "family",
    place: "home",
    general: "a question"
  };
  return map[topic] || "a question";
}

function uncertainFallback(contact) {
  if (contact) {
    const relation = contact.relationship ? contact.relationship.toLowerCase() : "family";
    return `I'm not sure from today's log. Let me call your ${relation} (${contact.name}) so we don't guess.`;
  }
  return "I'm not sure from today's log. Let me help you call your family rather than guess.";
}

export function answerRepeatedQuestion(questionText, topicHint = "", now = new Date()) {
  const locale = getLanguageMeta().locale;
  const today = todayKey(now);
  const topic = detectQuestionTopic(questionText, topicHint);
  const contact = primaryContact();

  let answer = "";
  let uncertain = false;
  let voiceCategory = "general";

  if (topic === "medication") {
    voiceCategory = "medication";
    const todayDoses = (store.data.doseHistory || []).filter((d) => d.date === today && d.status === "taken");
    const remainingDue = dueMedications(now).filter((m) => doseStatus(m.id, today) === "due");

    if (todayDoses.length) {
      const summary = todayDoses
        .map((d) => {
          const tStr = d.timestamp ? formatTime(new Date(d.timestamp).toTimeString().slice(0, 5), locale) : "";
          const schedStr = d.scheduledTime ? `${formatTime(d.scheduledTime, locale)} ` : "";
          return `${schedStr}${d.medicationName || "medicine"}${tStr ? ` (at ${tStr})` : ""}`;
        })
        .join(", ");
      answer = `Yes, you took your ${summary}.`;
      if (remainingDue.length) {
        const next = remainingDue[0];
        answer += ` Your next medicine is ${next.name}${next.time ? ` at ${formatTime(next.time, locale)}` : ""}.`;
      }
    } else if (remainingDue.length) {
      const next = remainingDue[0];
      answer = `Not yet. Your ${next.name} is scheduled for ${next.time ? formatTime(next.time, locale) : "today"}.`;
    } else if (store.data.medications.length) {
      answer = "All of today's scheduled medicines are already checked off.";
    } else {
      uncertain = true;
      answer = uncertainFallback(contact);
    }
  } else if (topic === "meal") {
    voiceCategory = "meal";
    const mealsToday = (store.data.mealLogs || []).filter((m) => m.date === today && m.mealType !== "water");
    if (mealsToday.length) {
      const latest = mealsToday[mealsToday.length - 1];
      const timeStr = latest.time ? formatTime(latest.time, locale) : formatTime(new Date(latest.timestamp).toTimeString().slice(0, 5), locale);
      answer = `Yes, you had ${latest.label} at ${timeStr}.`;
    } else {
      uncertain = true;
      answer = `No meal is logged in MemoCare today yet. ${uncertainFallback(contact)}`;
    }
  } else if (topic === "hydration") {
    voiceCategory = "hydration";
    const waterToday = (store.data.mealLogs || []).filter((m) => m.date === today && m.mealType === "water");
    if (waterToday.length) {
      const latest = waterToday[waterToday.length - 1];
      const timeStr = latest.time ? formatTime(latest.time, locale) : formatTime(new Date(latest.timestamp).toTimeString().slice(0, 5), locale);
      answer = `Yes, you drank water at ${timeStr} (${waterToday.length} time${waterToday.length > 1 ? "s" : ""} today).`;
    } else {
      uncertain = true;
      answer = `No water is logged today yet. Would you like a sip now, or should I call ${contact?.name || "your family"}?`;
    }
  } else if (topic === "schedule") {
    voiceCategory = "routine";
    const nextAction = computeNextAction(now);
    const todayEvents = [...(store.data.appointments || []), ...(store.data.reminders || [])]
      .filter((item) => !item.date || item.date === today)
      .sort((a, b) => String(a.time || "").localeCompare(String(b.time || "")));

    if (todayEvents.length) {
      const first = todayEvents[0];
      answer = `Today you have ${first.title}${first.time ? ` at ${formatTime(first.time, locale)}` : ""}. Right now: ${nextAction.title}.`;
    } else if ((store.data.routines || []).length) {
      answer = `Right now: ${nextAction.title}. ${nextAction.subtitle}`;
    } else {
      uncertain = true;
      answer = uncertainFallback(contact);
    }
  } else if (topic === "family") {
    voiceCategory = "checkin";
    if (contact) {
      answer = `Your main family contact is ${contact.name}${contact.relationship ? ` (${contact.relationship})` : ""}.${store.data.profile.caregiverMessage ? ` Note from them: "${store.data.profile.caregiverMessage}"` : ""}`;
    } else {
      uncertain = true;
      answer = uncertainFallback(null);
    }
  } else if (topic === "place") {
    const home = (store.data.safePlaces || []).find((p) => p.type === "home") || store.data.safePlaces?.[0];
    if (home) {
      answer = `You are safe. Your saved ${home.name} address is ${home.address}.`;
    } else {
      uncertain = true;
      answer = uncertainFallback(contact);
    }
  } else {
    uncertain = true;
    answer = uncertainFallback(contact);
  }

  const timestamp = now.toISOString();
  let softSignalTriggered = null;

  store.update((data) => {
    data.questionLogs.push({
      id: uid("qlog"),
      topic,
      question: questionText.slice(0, 240),
      answer: answer.slice(0, 500),
      timestamp
    });
    data.questionLogs = data.questionLogs.slice(-200);

    const oneHourAgo = now.getTime() - 60 * 60 * 1000;
    const recentSameTopic = data.questionLogs.filter(
      (q) => q.topic === topic && new Date(q.timestamp).getTime() >= oneHourAgo
    ).length;

    const threshold = data.settings.caregiverAlerts?.repeatedQuestionThreshold ?? 5;
    const alreadySignaled = data.softSignals.some(
      (s) => s.topic === topic && new Date(s.timestamp).getTime() >= oneHourAgo
    );

    if (recentSameTopic >= threshold && !alreadySignaled) {
      const pName = patientDisplayName();
      const msg = `${pName} asked about ${topicDisplayName(topic)} ${recentSameTopic} times this hour. A gentle call or voice reassurance may help.`;
      const signal = {
        id: uid("signal"),
        topic,
        count: recentSameTopic,
        message: msg,
        timestamp,
        acknowledged: false
      };
      data.softSignals.push(signal);
      data.softSignals = data.softSignals.slice(-100);
      softSignalTriggered = signal;
    }
  });

  if (softSignalTriggered) {
    sync.push();
    if (sync.configured && (sync.linked || store.data.profile.linkedRoomId)) {
      sync.sendAlert({
        type: "repeated-question",
        patientName: patientDisplayName(),
        message: softSignalTriggered.message
      }).catch(() => {});
    }
  }

  const result = { topic, question: questionText, answer, uncertain, voiceCategory, contact, softSignalTriggered };
  lastAskResult = result;
  return result;
}

export function askAgainCardMarkup() {
  const contact = primaryContact();
  const answered = lastAskResult;
  const clip = answered ? findVoicePrompt(answered.voiceCategory) : null;

  return `
    <article class="card ask-again-card">
      <div class="card-header">
        <div>
          <p class="eyebrow">Ask me again · Calm answers</p>
          <h3>Unsure about something today?</h3>
          <p class="card-subtitle">Ask as many times as you need. Answers come calmly from today’s log.</p>
        </div>
      </div>

      <div class="ask-chip-grid">
        <button class="button button-secondary ask-chip" type="button" data-fv-ask="Did I take my medicine?" data-fv-topic="medication">💊 Did I take my medicine?</button>
        <button class="button button-secondary ask-chip" type="button" data-fv-ask="Did I eat?" data-fv-topic="meal">🍽 Did I eat?</button>
        <button class="button button-secondary ask-chip" type="button" data-fv-ask="Did I drink water?" data-fv-topic="hydration">💧 Did I drink water?</button>
        <button class="button button-secondary ask-chip" type="button" data-fv-ask="What do I do next?" data-fv-topic="schedule">◷ What is next today?</button>
      </div>

      <div class="ask-input-row">
        <input id="ask-again-input" type="text" maxlength="160" placeholder="Type or tap microphone to ask…" aria-label="Ask MemoCare a question">
        <button class="button button-secondary" type="button" data-voice-start="ask-again-input" title="Speak your question">🎙 Speak</button>
        <button class="button button-primary" type="button" data-fv-action="submit-ask">Ask</button>
      </div>

      ${answered ? `
        <div class="ask-answer-box" role="status" aria-live="polite">
          <div class="ask-answer-header">
            <strong>MemoCare answer</strong>
            <button class="button button-secondary button-small" type="button" data-fv-action="replay-answer">
              🔊 ${clip ? `Hear ${escapeHtml(clip.speakerName)}` : "Read aloud"}
            </button>
          </div>
          <p class="ask-answer-text">${escapeHtml(answered.answer)}</p>
          ${answered.uncertain ? `
            <div class="row-actions" style="margin-top:0.65rem">
              ${contact?.phone
                ? `<a class="button button-primary button-small" href="tel:${escapeHtml(contact.phone)}">📞 Call ${escapeHtml(contact.name)}</a>`
                : `<button class="button button-primary button-small" type="button" data-route-action="people">📞 Call family</button>`}
            </div>
          ` : ""}
        </div>
      ` : ""}

      <div class="quick-log-row">
        <span class="quick-log-label">Quick log for today:</span>
        <button class="button button-ghost button-small" type="button" data-fv-action="log-meal" data-meal-type="breakfast">✓ Ate breakfast</button>
        <button class="button button-ghost button-small" type="button" data-fv-action="log-meal" data-meal-type="lunch">✓ Ate lunch</button>
        <button class="button button-ghost button-small" type="button" data-fv-action="log-meal" data-meal-type="dinner">✓ Ate dinner</button>
        <button class="button button-ghost button-small" type="button" data-fv-action="log-meal" data-meal-type="water">✓ Drank water</button>
      </div>
    </article>
  `;
}

export function softSignalsMarkup() {
  const signals = (store.data.softSignals || []).filter((s) => !s.acknowledged).slice(-5).reverse();
  if (!signals.length) return "";
  return `
    <article class="card span-12 soft-signal-banner">
      <div class="card-header">
        <div>
          <p class="eyebrow">Caregiver notices &amp; escalation</p>
          <h3>Gentle check-in signals</h3>
          <p class="card-subtitle">Single deduplicated notices — avoids constant alert fatigue while supporting safety.</p>
        </div>
      </div>
      <div class="data-list">
        ${signals.map((sig) => `
          <div class="data-row">
            <div>
              <span class="status-pill ${sig.severity === "escalation" ? "status-warning" : "status-info"}" style="margin-bottom:0.35rem">${sig.severity === "escalation" ? "Escalation rule" : "Repeated question"}</span>
              <strong>${escapeHtml(sig.message)}</strong>
              <p>${escapeHtml(new Date(sig.timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }))}</p>
            </div>
            <div class="row-actions">
              ${sig.topic === "medication" || sig.severity === "soft" ? `<button class="button button-secondary button-small" type="button" data-fv-action="open-recorder" data-fv-category="${escapeHtml(sig.topic)}">🎙 Record voice clip</button>` : ""}
              <button class="button button-ghost button-small" type="button" data-fv-action="ack-signal" data-signal-id="${escapeHtml(sig.id)}">Mark noted</button>
            </div>
          </div>
        `).join("")}
      </div>
    </article>
  `;
}

export function familiarVoiceStudioMarkup() {
  const clips = store.data.voicePrompts || [];
  const evening = store.data.settings.eveningCalm || { enabled: true, startTime: "18:00", endTime: "21:30" };
  const alerts = store.data.settings.caregiverAlerts || {};

  return `
    <article class="card span-12 familiar-voice-studio">
      <div class="card-header">
        <div>
          <p class="eyebrow">Familiar Voice · Family audio prompts</p>
          <h3>Family voice clips (${clips.length} / ${MAX_VOICE_CLIPS})</h3>
          <p class="card-subtitle">Record short clips in your own voice. Next Action cards, reminders, and Evening Calm Mode play these instead of a robotic tone.</p>
        </div>
        <button class="button button-primary" type="button" data-fv-action="open-recorder" ${clips.length >= MAX_VOICE_CLIPS ? "disabled" : ""}>
          🎙 Record voice clip
        </button>
      </div>

      <div class="prompt-suggestions">
        <span class="quick-log-label">Quick prompt ideas:</span>
        ${SUGGESTED_PROMPTS.map((item) => `
          <button class="button button-ghost button-small" type="button" data-fv-action="open-recorder" data-fv-preset="${escapeHtml(item.title)}" data-fv-category="${escapeHtml(item.category)}">
            + “${escapeHtml(item.title)}”
          </button>
        `).join("")}
      </div>

      <div class="voice-clip-list">
        ${clips.length ? clips.map((clip) => `
          <div class="data-row voice-clip-row">
            <div>
              <strong>“${escapeHtml(clip.title)}”</strong>
              <p>${escapeHtml(categoryLabel(clip.category))} · Spoken by ${escapeHtml(clip.speakerName)}</p>
            </div>
            <div class="row-actions">
              <audio controls preload="metadata" src="${escapeHtml(clip.audioData)}" class="voice-clip-audio" aria-label="Voice clip ${escapeHtml(clip.title)}"></audio>
              <button class="button button-ghost button-small" type="button" data-fv-action="delete-clip" data-clip-id="${escapeHtml(clip.id)}">Delete</button>
            </div>
          </div>
        `).join("") : `
          <div class="empty-state">
            <p>No family voice clips yet. Record 10–20 short prompts like “Amma, it's time for your tablet” so MemoCare speaks in a voice they love.</p>
          </div>
        `}
      </div>

      <div class="evening-calm-settings">
        <div class="card-header" style="margin-top:1.2rem">
          <div>
            <h4>Evening calm mode &amp; soft signals</h4>
            <p class="card-subtitle">Rule-based evening simplification (one big Call Family button, voice note &amp; photos) and gentle repetition threshold.</p>
          </div>
          <button class="button button-secondary button-small" type="button" data-fv-action="preview-calm">Preview evening calm</button>
        </div>
        <div class="form-grid">
          <label class="setting-row">
            <span><strong>Enable Evening calm mode</strong><small>Simplifies patient home screen during evening hours.</small></span>
            <input type="checkbox" role="switch" data-fv-evening="enabled" ${evening.enabled ? "checked" : ""}>
          </label>
          <div class="field">
            <label for="evening-calm-start">Evening start time</label>
            <input id="evening-calm-start" type="time" value="${escapeHtml(evening.startTime || "18:00")}" data-fv-evening="startTime">
          </div>
          <div class="field">
            <label for="evening-calm-end">Evening end time</label>
            <input id="evening-calm-end" type="time" value="${escapeHtml(evening.endTime || "21:30")}" data-fv-evening="endTime">
          </div>
          <div class="field">
            <label for="repeated-question-threshold">Repeated questions / hour for 1 soft note</label>
            <input id="repeated-question-threshold" type="number" min="2" max="20" value="${alerts.repeatedQuestionThreshold ?? 5}" data-caregiver-alert="repeatedQuestionThreshold">
          </div>
        </div>
      </div>
    </article>
  `;
}

function voiceClipFormMarkup(presetTitle = "", presetCategory = "medication") {
  const speakerDefault = store.data.profile.caregiverName || store.data.profile.name || "Family";
  return `
    <div class="form-grid">
      <div class="field field-full">
        <label for="fv-title">Phrase / reminder text</label>
        <input id="fv-title" name="title" maxlength="140" value="${escapeHtml(presetTitle)}" placeholder="e.g. Amma, it's time for your tablet" required>
      </div>
      <div class="field">
        <label for="fv-category">When should this play?</label>
        <select id="fv-category" name="category">
          ${VOICE_CATEGORIES.map((c) => `<option value="${c.value}" ${c.value === presetCategory ? "selected" : ""}>${escapeHtml(c.label)}</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label for="fv-speaker">Speaker name</label>
        <input id="fv-speaker" name="speakerName" maxlength="80" value="${escapeHtml(speakerDefault)}" placeholder="e.g. Priya (Daughter)" required>
      </div>
      <div class="field field-full">
        <label>Record directly with microphone (up to 20s)</label>
        <div class="voice-recorder-box">
          <div class="row-actions">
            <button class="button button-primary button-small" type="button" id="fv-rec-start">🎙 Start recording</button>
            <button class="button button-danger button-small" type="button" id="fv-rec-stop" disabled>■ Stop</button>
            <span id="fv-rec-status" class="help-text">Ready to record.</span>
          </div>
          <audio id="fv-rec-preview" controls hidden style="width:100%;margin-top:0.5rem"></audio>
          <input type="hidden" name="recordedAudio" id="fv-recorded-audio">
        </div>
      </div>
      <div class="field field-full">
        <label for="fv-audio-file">Or upload a short audio file (optional if recorded above)</label>
        <input id="fv-audio-file" name="audioFile" type="file" accept="audio/*">
      </div>
      <label class="setting-row field-full">
        <span><strong>Speaker consent</strong><small>Only record voices with the speaker's explicit permission.</small></span>
        <input type="checkbox" name="consentConfirmed" required checked>
      </label>
    </div>
  `;
}

function bindRecorderEvents(dialog) {
  let mediaRecorder = null;
  let mediaStream = null;
  let chunks = [];
  let timer = null;
  let seconds = 0;

  const startBtn = dialog.querySelector("#fv-rec-start");
  const stopBtn = dialog.querySelector("#fv-rec-stop");
  const statusEl = dialog.querySelector("#fv-rec-status");
  const previewEl = dialog.querySelector("#fv-rec-preview");
  const hiddenInput = dialog.querySelector("#fv-recorded-audio");

  const cleanupStream = () => {
    clearInterval(timer);
    if (mediaRecorder && mediaRecorder.state === "recording") {
      try { mediaRecorder.stop(); } catch { /* ignore */ }
    }
    mediaStream?.getTracks().forEach((t) => t.stop());
    mediaStream = null;
  };

  dialog.addEventListener("close", cleanupStream, { once: true });

  startBtn?.addEventListener("click", async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      if (statusEl) statusEl.textContent = "In-browser recording is unavailable here. Use file upload below.";
      return;
    }
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks = [];
      const options = MediaRecorder.isTypeSupported?.("audio/webm;codecs=opus")
        ? { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 16000 }
        : undefined;
      mediaRecorder = options ? new MediaRecorder(mediaStream, options) : new MediaRecorder(mediaStream);
      mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      mediaRecorder.onstop = () => {
        clearInterval(timer);
        mediaStream?.getTracks().forEach((t) => t.stop());
        mediaStream = null;
        if (!dialog.open) return;
        const blob = new Blob(chunks, { type: mediaRecorder.mimeType || "audio/webm" });
        if (blob.size > 750_000) {
          if (statusEl) statusEl.textContent = "Clip is too large. Please keep it under 20 seconds.";
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || "");
          if (hiddenInput) hiddenInput.value = dataUrl;
          if (previewEl) {
            previewEl.src = dataUrl;
            previewEl.hidden = false;
          }
          if (statusEl) statusEl.textContent = `Recorded ${seconds}s — press play to preview.`;
        };
        reader.readAsDataURL(blob);
      };

      seconds = 0;
      mediaRecorder.start();
      startBtn.disabled = true;
      stopBtn.disabled = false;
      if (statusEl) statusEl.textContent = "Recording… 0s / 20s";
      timer = setInterval(() => {
        seconds += 1;
        if (statusEl) statusEl.textContent = `Recording… ${seconds}s / 20s`;
        if (seconds >= 20 && mediaRecorder?.state === "recording") {
          mediaRecorder.stop();
          startBtn.disabled = false;
          stopBtn.disabled = true;
        }
      }, 1000);
    } catch (err) {
      cleanupStream();
      if (statusEl) statusEl.textContent = `Microphone error: ${err.message || "Permission denied"}`;
    }
  });

  stopBtn?.addEventListener("click", () => {
    if (mediaRecorder?.state === "recording") {
      mediaRecorder.stop();
    }
    startBtn.disabled = false;
    stopBtn.disabled = true;
  });
}

function readAudioFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) { resolve(""); return; }
    if (file.size > 750_000) {
      reject(new Error("Audio clip must be under 750 KB (about 15–20 seconds)."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read audio file."));
    reader.readAsDataURL(file);
  });
}

export async function handleFamiliarVoiceAction(target, helpers) {
  const isCaregiver = store.data.profile.role === "caregiver";
  const eveningControl = target.closest("[data-fv-evening]");
  if (eveningControl) {
    if (!isCaregiver) {
      toast("Only a caregiver can change Evening Calm Mode settings.", { type: "info" });
      return true;
    }
    const field = eveningControl.dataset.fvEvening;
    store.update((data) => {
      data.settings.eveningCalm ||= { enabled: true, startTime: "18:00", endTime: "21:30" };
      data.settings.eveningCalm[field] = eveningControl.type === "checkbox" ? eveningControl.checked : eveningControl.value;
    });
    sync.push();
    toast("Evening calm setting saved.");
    return true;
  }

  const askBtn = target.closest("[data-fv-ask]");
  if (askBtn) {
    const question = askBtn.dataset.fvAsk;
    const topic = askBtn.dataset.fvTopic || "";
    const result = answerRepeatedQuestion(question, topic);
    await playFamiliarVoice(result.voiceCategory, result.answer);
    helpers.refresh();
    return true;
  }

  const actionEl = target.closest("[data-fv-action]");
  if (!actionEl) return false;
  const action = actionEl.dataset.fvAction;

  if (["preview-calm", "ack-signal", "open-recorder", "delete-clip"].includes(action) && !isCaregiver) {
    toast("Only a caregiver can manage voice clips and caregiver signals.", { type: "info" });
    return true;
  }

  if (action === "submit-ask") {
    const input = document.getElementById("ask-again-input");
    const question = input?.value.trim();
    if (!question) {
      toast("Type or tap a question first.");
      return true;
    }
    const result = answerRepeatedQuestion(question);
    await playFamiliarVoice(result.voiceCategory, result.answer);
    helpers.refresh();
    return true;
  }

  if (action === "replay-answer" && lastAskResult) {
    await playFamiliarVoice(lastAskResult.voiceCategory, lastAskResult.answer);
    return true;
  }

  if (action === "play-next" || action === "play-category") {
    const category = actionEl.dataset.fvCategory || "general";
    const fallback = actionEl.dataset.fvFallback || "";
    const outcome = await playFamiliarVoice(category, fallback);
    if (outcome.played === "clip" && outcome.clip) {
      toast(`Playing ${outcome.clip.speakerName}'s voice: “${outcome.clip.title}”`);
    }
    return true;
  }

  if (action === "log-meal") {
    const mealType = actionEl.dataset.mealType || "snack";
    const labels = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snack", water: "Water" };
    const now = new Date();
    store.update((data) => {
      data.mealLogs.push({
        id: uid("meal"),
        mealType,
        label: labels[mealType] || "Meal",
        date: todayKey(now),
        time: `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`,
        timestamp: now.toISOString(),
        loggedBy: data.profile.role
      });
      data.mealLogs = data.mealLogs.slice(-200);
    });
    sync.push();
    toast(`${labels[mealType] || "Meal"} logged for today.`);
    helpers.refresh();
    return true;
  }

  if (action === "exit-calm") {
    eveningCalmPreview = false;
    eveningCalmBypass = true;
    helpers.refresh();
    return true;
  }

  if (action === "preview-calm") {
    eveningCalmBypass = false;
    eveningCalmPreview = true;
    if (typeof location !== "undefined") location.hash = "#home";
    helpers.refresh();
    return true;
  }

  if (action === "ack-signal") {
    const id = actionEl.dataset.signalId;
    store.update((data) => {
      const sig = data.softSignals.find((s) => s.id === id);
      if (sig) sig.acknowledged = true;
    });
    sync.push();
    toast("Note marked as seen.");
    helpers.refresh();
    return true;
  }

  if (action === "open-recorder") {
    if ((store.data.voicePrompts || []).length >= MAX_VOICE_CLIPS) {
      toast(`You can store up to ${MAX_VOICE_CLIPS} voice clips. Delete an older one to add a new clip.`, { type: "info" });
      return true;
    }
    const presetTitle = actionEl.dataset.fvPreset || "";
    const presetCategory = actionEl.dataset.fvCategory || "medication";
    helpers.openForm({
      eyebrow: "Familiar Voice",
      title: "Record a family voice clip",
      body: voiceClipFormMarkup(presetTitle, presetCategory),
      submitLabel: "Save voice clip",
      onRender: bindRecorderEvents,
      async onSubmit(form) {
        const values = Object.fromEntries(new FormData(form));
        if (!values.consentConfirmed) throw new Error("Confirm speaker consent before saving a voice clip.");
        const title = String(values.title || "").trim();
        if (!title) throw new Error("Enter the phrase or reminder title.");
        const uploaded = await readAudioFile(form.elements.audioFile?.files?.[0]);
        const audioData = values.recordedAudio || uploaded;
        if (!audioData) throw new Error("Record a voice clip or upload an audio file first.");

        store.update((data) => {
          data.voicePrompts.push({
            id: uid("vprompt"),
            title,
            category: values.category || "general",
            speakerName: String(values.speakerName || "Family").trim() || "Family",
            audioData,
            consentConfirmed: true,
            createdAt: new Date().toISOString()
          });
          data.voicePrompts = data.voicePrompts.slice(0, MAX_VOICE_CLIPS);
        });
        sync.push();
        toast("Familiar voice clip saved.");
        helpers.refresh();
      }
    });
    return true;
  }

  if (action === "delete-clip") {
    const id = actionEl.dataset.clipId;
    helpers.confirm({
      title: "Delete voice clip?",
      message: "This removes the recorded voice prompt.",
      confirmLabel: "Delete",
      dangerous: true,
      onConfirm() {
        store.update((data) => {
          data.voicePrompts = data.voicePrompts.filter((c) => c.id !== id);
        });
        sync.push();
        helpers.refresh();
      }
    });
    return true;
  }

  return false;
}
