import { store } from "./storage.js";
import { routes, currentRoute, navigate, setupRouter } from "./router.js";
import { getLanguageMeta, setLanguage, t, languageOptions } from "./i18n.js";
import { setupAccessibility, applyAccessibility } from "./accessibility.js";
import { auth, setupAuthUI } from "./auth.js";
import { sync } from "./sync.js";
import { setupVoiceControls, speechControlsMarkup, voice } from "./voice.js";
import { toast, requestNotificationPermission, showLocalNotification, registerWebPush } from "./notifications.js";
import {
  medicationPage,
  todayMedicationTimeline,
  dueMedications,
  doseStatus,
  handleMedicationAction,
  adherenceSummary
} from "./medications.js";
import {
  caregiverPage,
  emergencyPage,
  filterMemories,
  handleAssistanceAction,
  memoriesPage,
  peoplePage,
  syncLinkCardMarkup,
  todayPage
} from "./assistance.js";
import { handleMapAction, maps, placesPage } from "./maps.js";
import { $, escapeHtml, formatDate, formatTime, downloadJson, readFileAsText, safeUrl, todayKey, uid } from "./utils.js";
import { alarms, deliverCaregiverAlert, emergencyContact, offerCaregiverHandoff } from "./alerts.js";
import { gamesPage, handleGameAction } from "./games.js";
import { faceRecognition, handleFaceAction, recognitionPage } from "./recognition.js";
import { aiPage, handleAiAction, setupAiForm } from "./ai.js";
import { cookiesPage, disclaimerPage, privacyPage, termsPage } from "./legal.js";
import {
  askAgainCardMarkup,
  computeNextAction,
  eveningCalmMarkup,
  findVoicePrompt,
  handleFamiliarVoiceAction,
  isEveningCalmActive,
  MAX_VOICE_CLIPS,
  nextActionCardMarkup,
  playFamiliarVoice,
  softSignalsMarkup
} from "./familiar-voice.js";
import {
  clearPendingCheckIn,
  escalationRulesCardMarkup,
  evaluateAllEscalations,
  evaluateMissedMedicineEscalation,
  handleEscalationAction,
  notifyEmergencyHelpOpened,
  pendingCheckInBannerMarkup,
  startPendingCheckInIfNone
} from "./escalation.js";

const appDialog = $("#app-dialog");
const dialogForm = $(".dialog-shell", appDialog);
const dialogTitle = $("#dialog-title");
const dialogEyebrow = $("#dialog-eyebrow");
const dialogBody = $("#dialog-body");
const dialogActions = $("#dialog-actions");
const main = $("#main-content");
let dialogCallbacks = [];
let activeRoute = "home";
let clockTimer = null;
let escalationTimer = null;
let authUI;

function finishAppLoading() {
  const loadingScreen = $("#app-loading-screen");
  document.body.classList.add("app-ready");
  if (!loadingScreen) return;
  loadingScreen.setAttribute("aria-busy", "false");
  loadingScreen.classList.add("is-hidden");
  setTimeout(() => loadingScreen.remove(), 300);
}

function navMarkup(routeList) {
  return routeList.map((route) => `
    <a class="nav-link${route.id === "more" ? " nav-link-more" : ""}" href="#${route.id}" data-route-link="${route.id}" ${route.id === activeRoute ? 'aria-current="page"' : ""}>
      <span class="nav-icon" aria-hidden="true">${route.icon}</span>
      <span>${route.id === "more" ? "More" : t(route.titleKey)}</span>
    </a>
  `).join("");
}

const CAREGIVER_ONLY_ROUTES = new Set(["caregiver"]);

export function isRouteAllowedForRole(routeId, role = store.data.profile.role) {
  if (CAREGIVER_ONLY_ROUTES.has(routeId) && role !== "caregiver") return false;
  return true;
}

function renderNavigation() {
  const allowedRoutes = routes.filter((route) => !route.hiddenInNav && isRouteAllowedForRole(route.id));

  const desktopRoutes = allowedRoutes;
  const mobileCoreIds = ["home", "today", "medications", "people"];
  const mobileCoreRoutes = allowedRoutes.filter((route) => mobileCoreIds.includes(route.id));
  const mobileMoreRoutes = allowedRoutes.filter((route) => !mobileCoreIds.includes(route.id));
  const phoneView = typeof window !== "undefined" && window.matchMedia("(max-width: 640px)").matches;
  const mobileRoutes = phoneView
    ? allowedRoutes
    : [...mobileCoreRoutes, { id: "more", icon: "⋯", titleKey: "nav.more" }];
  $("#desktop-nav").innerHTML = navMarkup(desktopRoutes);
  $("#mobile-nav").innerHTML = navMarkup(mobileRoutes);
  $("#mobile-nav").dataset.moreRoutes = JSON.stringify(mobileMoreRoutes.map((route) => route.id));
}

function profileInitials() {
  const isCaregiver = store.data.profile.role === "caregiver";
  const name = isCaregiver
    ? (store.data.profile.caregiverName || (store.data.profile.role === "caregiver" ? store.data.profile.name : "") || "Caregiver")
    : (store.data.profile.patientName || (store.data.profile.role === "patient" ? store.data.profile.name : "") || "Guest");
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "G";
}

function updateProfileUI() {
  $("#profile-initials").textContent = profileInitials();
  $("#local-data-status").textContent = auth.user ? "Signed in" : "On-device data";
  updateThemeToggleUI();
}

function updateThemeToggleUI() {
  const button = $("#theme-toggle");
  if (!button) return;
  const isDark = document.documentElement.dataset.theme === "dark";
  button.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
  button.title = isDark ? "Switch to light mode" : "Switch to dark mode";
  button.querySelector("span")?.replaceChildren(document.createTextNode(isDark ? "☀" : "☾"));
}

function updateOrientation() {
  const locale = getLanguageMeta().locale;
  $("#orientation-date").textContent = formatDate(new Date(), locale, { weekday: "long", day: "numeric", month: "long" });
  const liveClock = $("#live-clock");
  if (liveClock) {
    liveClock.textContent = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(new Date());
  }
}

function pageIntro(eyebrow, title, subtitle, actions = "") {
  return `
    <div class="page-intro">
      <div><p class="eyebrow">${escapeHtml(eyebrow)}</p><h2>${escapeHtml(title)}</h2><p>${escapeHtml(subtitle)}</p></div>
      ${actions ? `<div class="page-actions">${actions}</div>` : ""}
    </div>
  `;
}

function _routineStepsPreview(routine) {
  if (!routine.steps || !routine.steps.length) return "";
  return `<ul class="dashboard-routine-steps">${routine.steps.slice(0, 4).map((step, i) => `<li class="dashboard-routine-step${routine.completedAt ? " step-done" : ""}"><span class="step-num">${i + 1}</span><span>${escapeHtml(step)}</span></li>`).join("")}</ul>`;
}

function trustSectionMarkup() {
  return `
    <details class="card trust-section">
      <summary class="trust-summary">
        <strong>Built for calm care, not confusion</strong>
        <span>About MemoCare’s India beta safety approach</span>
      </summary>
      <div class="trust-grid">
        <article class="trust-card">
          <h4>For patients</h4>
          <p>One clear next action, medicines, memories, safe places and emergency help.</p>
        </article>
        <article class="trust-card">
          <h4>For caregivers</h4>
          <p>Check-ins, alerts, adherence support and linked-patient care.</p>
        </article>
        <article class="trust-card">
          <h4>For safety</h4>
          <p>Offline access, accessibility settings and clear emergency guidance.</p>
        </article>
      </div>
      <p class="trust-disclaimer">MemoCare supports care routines. It does not replace doctors, caregivers, emergency services or professional medical advice.</p>
    </details>
  `;
}

function homePage() {
  const locale = getLanguageMeta().locale;
  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const due = dueMedications();
  const nextDose = due.find((medication) => doseStatus(medication.id) === "due");
  const isCaregiver = store.data.profile.role === "caregiver";
  const activeName = isCaregiver
    ? (store.data.profile.caregiverName || store.data.profile.name || "")
    : (store.data.profile.patientName || store.data.profile.name || "");
  const people = store.data.people.slice(0, 3);
  const routines = store.data.routines.slice(0, 3);
  const todayRoutinesDone = store.data.routines.filter((r) => r.completedAt).length;
  const totalRoutines = store.data.routines.length;
  const adherence = adherenceSummary();
  const today = todayKey(now);
  const upcomingItems = [...store.data.appointments, ...store.data.reminders]
    .filter((item) => item.date >= today)
    .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`))
    .slice(0, 4);

  // Simplified / calm patient experience (patients only; caregivers keep their panel).
  if (store.data.settings.simplified && !isCaregiver) {
    if (isEveningCalmActive(now, { allowAuto: !isCaregiver })) {
      return eveningCalmMarkup(now);
    }
    return `
      <section class="page-section simplified-home">
        <article class="card patient-orientation-card"><div><p class="eyebrow">${formatDate(now, locale, { weekday: "long", day: "numeric", month: "long" })}</p><h2>${escapeHtml(greeting)}${activeName ? `, ${escapeHtml(activeName)}` : ""}.</h2><p class="action-first-question">What do you need to do now?</p></div><p class="orientation-clock" id="live-clock">${new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(now)}</p></article>
        ${pendingCheckInBannerMarkup()}
        ${nextActionCardMarkup(now)}
        ${askAgainCardMarkup()}
        <div class="simple-action-grid">
          <button class="simple-action" type="button" data-route-action="medications"><span aria-hidden="true">✚</span><strong>My medicines</strong><small>See my schedule</small></button>
          <button class="simple-action" type="button" data-action="check-in"><span aria-hidden="true">✓</span><strong>I am okay</strong></button>
          <button class="simple-action" type="button" data-route-action="people"><span aria-hidden="true">☺</span><strong>Call family</strong><small>Talk to someone</small></button>
          <button class="simple-action simple-action-danger" type="button" data-route-action="emergency"><span aria-hidden="true">!</span><strong>Emergency help</strong><small>Open help options</small></button>
          <button class="simple-action" type="button" data-route-action="places"><span aria-hidden="true">⌖</span><strong>Find home</strong></button>
          <button class="simple-action" type="button" data-action="open-more-help"><span aria-hidden="true">⋯</span><strong>More help</strong><small>Games, AI &amp; settings</small></button>
        </div>
        ${trustSectionMarkup()}
      </section>`;
  }

  const nextActionPreview = computeNextAction(now);
  const voiceClipsCount = (store.data.voicePrompts || []).length;
  const eveningCfg = store.data.settings.eveningCalm || { enabled: true, startTime: "18:00", endTime: "21:30" };
  const panelLabel = isCaregiver ? "Caregiver panel" : "Patient panel";
  const heroBadgeClass = isCaregiver ? "hero-badge hero-badge-caregiver" : "hero-badge hero-badge-patient";

  if (!isCaregiver) {
    if (isEveningCalmActive(now, { allowAuto: true })) {
      return eveningCalmMarkup(now);
    }
    return `
      <section class="page-section">
        <article class="card hero-card">
          <div class="hero-badge-row">
            <span class="${heroBadgeClass}">${panelLabel}</span>
            <span class="hero-date-chip">${formatDate(now, locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</span>
          </div>
          <h2>${escapeHtml(greeting)}${activeName ? `, ${escapeHtml(activeName)}` : ""}.</h2>
          <p>${t("home.subtitle")} Take your time—MemoCare is here to guide you, one step at a time.</p>
          <div class="hero-actions">
            <button class="button button-primary" type="button" data-action="voice-help">${t("home.voice")}</button>
            <button class="button button-secondary" type="button" data-action="check-in">I'm okay</button>
            <button class="button button-secondary" type="button" data-action="test-alarm" title="Test your reminder sound">🔔 Test Alarm</button>
            <button class="button button-danger" type="button" data-action="open-emergency">${t("home.emergency")}</button>
          </div>
        </article>

        <div class="summary-row summary-row-5">
          <div class="summary-item">
            <strong id="live-clock">${new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(now)}</strong>
            <span>current time</span>
          </div>
          <div class="summary-item ${due.length > 0 ? "summary-item-warn" : ""}">
            <strong>${due.length}</strong>
            <span>doses today</span>
          </div>
          <div class="summary-item">
            <strong>${totalRoutines > 0 ? `${todayRoutinesDone}/${totalRoutines}` : "0"}</strong>
            <span>routines done</span>
          </div>
          <div class="summary-item">
            <strong>${upcomingItems.length}</strong>
            <span>upcoming events</span>
          </div>
          <div class="summary-item ${adherence.rate < 70 ? "summary-item-warn" : "summary-item-ok"}">
            <strong>${adherence.rate}%</strong>
            <span>7-day adherence</span>
          </div>
        </div>

        <div class="dashboard-grid">
          <div class="span-12">${pendingCheckInBannerMarkup()}</div>
          <div class="span-6">${nextActionCardMarkup(now)}</div>
          <div class="span-6">${askAgainCardMarkup()}</div>

          <!-- ── Today's routine preview ── -->
          <article class="card span-12">
            <div class="card-header">
              <div>
                <h3>Today's routine</h3>
                <p class="card-subtitle">${totalRoutines === 0 ? "No routines set up yet." : `${todayRoutinesDone} of ${totalRoutines} complete · tap a step to mark done`}</p>
              </div>
              <a href="#today">View full plan →</a>
            </div>
            ${routines.length ? `
            <div class="dashboard-routine-row">
              ${routines.map((routine) => `
                <div class="dashboard-routine-card ${routine.completedAt ? "routine-completed" : ""}">
                  <div class="dashboard-routine-header">
                    <span class="dashboard-routine-time">${escapeHtml(routine.time || "Any time")}</span>
                    <strong class="dashboard-routine-name">${escapeHtml(routine.name)}</strong>
                    ${routine.completedAt ? '<span class="status-pill status-safe" style="font-size:0.72rem">✓ Done</span>' : '<span class="status-pill status-info" style="font-size:0.72rem">Pending</span>'}
                  </div>
                  ${_routineStepsPreview(routine)}
                  ${!routine.completedAt ? `<button class="button button-success button-small" style="margin-top:0.6rem;width:100%" type="button" data-routine-done-id="${escapeHtml(routine.id)}">Mark complete</button>` : ""}
                </div>
              `).join("")}
              ${store.data.routines.length > 3 ? `<div class="dashboard-routine-card dashboard-routine-more"><a href="#today" class="button button-ghost button-block">+${store.data.routines.length - 3} more routines</a></div>` : ""}
            </div>` : `<div class="empty-state"><p>No routines scheduled. Ask your caregiver to set them up.</p></div>`}
          </article>

          <!-- ── Today's medication ── -->
          <article class="card span-7">
            <div class="card-header">
              <div>
                <h3>Today's medication</h3>
                <p class="card-subtitle">${nextDose ? `Next: ${escapeHtml(nextDose.name)}${nextDose.time ? ` at ${formatTime(nextDose.time, locale)}` : ""}` : "No dose pending confirmation."}</p>
              </div>
              <a href="#medications">View all</a>
            </div>
            ${todayMedicationTimeline()}
          </article>

          <!-- ── Quick navigation ── -->
          <article class="card span-5">
            <div class="card-header"><div><h3>${t("home.question")}</h3><p class="card-subtitle">Clear shortcuts.</p></div></div>
            <div class="quick-grid">
              <button class="quick-action" type="button" data-route-action="medications"><span>✚</span><span><strong>${t("nav.medications")}</strong><small>Medication schedule</small></span></button>
              <button class="quick-action" type="button" data-route-action="today"><span>◷</span><span><strong>Today's plan</strong><small>Routines &amp; appointments</small></span></button>
              <button class="quick-action" type="button" data-route-action="places"><span>⌖</span><span><strong>Find home</strong><small>Safe places &amp; directions</small></span></button>
              <button class="quick-action" type="button" data-route-action="people"><span>☺</span><span><strong>Call family</strong><small>Important people</small></span></button>
              <button class="quick-action" type="button" data-route-action="games"><span>◆</span><span><strong>Memory games</strong><small>Brain training</small></span></button>
              <button class="quick-action" type="button" data-route-action="recognition"><span>◉</span><span><strong>Recognize a person</strong><small>Camera matching</small></span></button>
              <button class="quick-action" type="button" data-route-action="ai"><span>✦</span><span><strong>Ask MemoCare AI</strong><small>Simple help</small></span></button>
            </div>
          </article>

          <!-- ── Upcoming appointments & reminders ── -->
          <article class="card span-7">
            <div class="card-header">
              <div><h3>Upcoming events</h3><p class="card-subtitle">Appointments and reminders.</p></div>
              <a href="#today">Manage</a>
            </div>
            <div class="data-list">
              ${upcomingItems.map((item) => {
    const timeLabel = [item.date, item.time].filter(Boolean).join(" · ");
    const isToday = item.date === today;
    return `<div class="data-row"><div><strong>${escapeHtml(item.title || item.text || "Event")}</strong><p>${escapeHtml(timeLabel)}${isToday ? ' <span class="status-pill status-warning" style="font-size:0.7rem;padding:0.1rem 0.4rem">Today</span>' : ""}</p></div></div>`;
  }).join("") || '<div class="empty-state"><p>No upcoming appointments or reminders.</p></div>'}
            </div>
          </article>

          <!-- ── Family quick calls ── -->
          <article class="card span-5">
            <div class="card-header"><div><h3>Family quick calls</h3></div><a href="#people">Manage</a></div>
            <div class="data-list">
              ${people.map((person) => `<div class="data-row"><div><strong>${escapeHtml(person.name)}</strong><p>${escapeHtml(person.relationship)}</p></div>${person.phone ? `<a class="button button-primary button-small" href="tel:${escapeHtml(person.phone)}">Call</a>` : ""}</div>`).join("") || '<div class="empty-state"><p>Add an important person for quick access.</p></div>'}
            </div>
          </article>
        </div>
        ${trustSectionMarkup()}
      </section>
    `;
  }

  // ── Caregiver dashboard ───────────────────────────────────────────────────
  return `
    <section class="page-section">
      <article class="card hero-card">
        <div class="hero-badge-row">
          <span class="${heroBadgeClass}">${panelLabel}</span>
          <span class="hero-date-chip">${formatDate(now, locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</span>
        </div>
        <h2>${escapeHtml(greeting)}${activeName ? `, ${escapeHtml(activeName)}` : ""}.</h2>
        <p>${t("home.subtitle")} Monitor adherence, voice prompts, check-ins, and safety support.</p>
        <div class="hero-actions">
          <button class="button button-primary" type="button" data-route-action="caregiver">Caregiver dashboard</button>
          <button class="button button-secondary" type="button" data-action="voice-help">${t("home.voice")}</button>
          <button class="button button-danger" type="button" data-action="open-emergency">${t("home.emergency")}</button>
        </div>
      </article>

      <div class="summary-row summary-row-5">
        <div class="summary-item">
          <strong id="live-clock">${new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(now)}</strong>
          <span>current time</span>
        </div>
        <div class="summary-item ${due.length > 0 ? "summary-item-warn" : ""}">
          <strong>${due.length}</strong>
          <span>doses today</span>
        </div>
        <div class="summary-item">
          <strong>${totalRoutines > 0 ? `${todayRoutinesDone}/${totalRoutines}` : "0"}</strong>
          <span>routines done</span>
        </div>
        <div class="summary-item">
          <strong>${upcomingItems.length}</strong>
          <span>upcoming events</span>
        </div>
        <div class="summary-item ${adherence.rate < 70 ? "summary-item-warn" : "summary-item-ok"}">
          <strong>${adherence.rate}%</strong>
          <span>7-day adherence</span>
        </div>
      </div>

      <div class="dashboard-grid">
        ${softSignalsMarkup()}
        ${escalationRulesCardMarkup()}

        <article class="card span-12 familiar-voice-overview">
          <div class="card-header">
            <div>
              <p class="eyebrow">Familiar Voice &amp; Smart Next Action</p>
              <h3>Patient sees: “${escapeHtml(nextActionPreview.title)}”</h3>
              <p class="card-subtitle">${voiceClipsCount} / ${MAX_VOICE_CLIPS} family voice clips recorded · Evening calm ${eveningCfg.enabled ? `active ${escapeHtml(eveningCfg.startTime)}–${escapeHtml(eveningCfg.endTime)}` : "off"}</p>
            </div>
            <div class="row-actions">
              <button class="button button-primary button-small" type="button" data-fv-action="open-recorder">🎙 Record voice clip</button>
              <button class="button button-secondary button-small" type="button" data-fv-action="preview-calm">Preview evening calm</button>
              <a class="button button-ghost button-small" href="#caregiver">Voice studio →</a>
            </div>
          </div>
          <div class="quick-log-row">
            <span class="quick-log-label">Log patient meal / water:</span>
            <button class="button button-ghost button-small" type="button" data-fv-action="log-meal" data-meal-type="breakfast">✓ Breakfast</button>
            <button class="button button-ghost button-small" type="button" data-fv-action="log-meal" data-meal-type="lunch">✓ Lunch</button>
            <button class="button button-ghost button-small" type="button" data-fv-action="log-meal" data-meal-type="dinner">✓ Dinner</button>
            <button class="button button-ghost button-small" type="button" data-fv-action="log-meal" data-meal-type="water">✓ Water</button>
          </div>
        </article>

        <article class="card span-7">
          <div class="card-header">
            <div><h3>Recent patient activity</h3><p class="card-subtitle">Latest dose logs.</p></div>
            <a href="#caregiver">Full summary →</a>
          </div>
          <div class="data-list">
            ${store.data.doseHistory.slice(-5).reverse().map((item) => `<div class="data-row"><div><strong>${escapeHtml(item.medicationName)}</strong><p>${escapeHtml(item.status)} · ${formatDate(item.timestamp, locale, { dateStyle: "medium", timeStyle: "short" })}</p></div></div>`).join("") || '<div class="empty-state"><p>No patient dose activity logged yet.</p></div>'}
          </div>
        </article>

        <article class="card span-5">
          <div class="card-header"><div><h3>Caregiver tools</h3><p class="card-subtitle">Manage care plan &amp; preferences.</p></div></div>
          <div class="quick-grid">
            <button class="quick-action" type="button" data-route-action="medications"><span>✚</span><span><strong>${t("nav.medications")}</strong><small>Add or edit medicines</small></span></button>
            <button class="quick-action" type="button" data-route-action="today"><span>◷</span><span><strong>Today's plan</strong><small>Routines &amp; appointments</small></span></button>
            <button class="quick-action" type="button" data-route-action="people"><span>☺</span><span><strong>Important people</strong><small>Contacts &amp; emergency</small></span></button>
            <button class="quick-action" type="button" data-route-action="places"><span>⌖</span><span><strong>Safe places</strong><small>Safety zones &amp; home</small></span></button>
            <button class="quick-action" type="button" data-route-action="caregiver"><span>♢</span><span><strong>Caregiver dashboard</strong><small>Sync, voice &amp; alerts</small></span></button>
            <button class="quick-action" type="button" data-route-action="settings"><span>⚙</span><span><strong>Settings</strong><small>Profile &amp; preferences</small></span></button>
          </div>
        </article>

        <article class="card span-12">
          <div class="card-header">
            <div><h3>Check-ins and emergency events</h3><p class="card-subtitle">Recent “I’m okay” check-ins, lost alerts, and safety-zone events.</p></div>
            <a href="#caregiver">Manage →</a>
          </div>
          <div class="data-list">
            ${[...store.data.checkIns, ...store.data.emergencyEvents]
    .sort((a, b) => String(b.timestamp || "").localeCompare(String(a.timestamp || "")))
    .slice(0, 6)
    .map((item) => `<div class="data-row"><div><strong>${escapeHtml(item.title || item.type || "Event")}</strong><p>${formatDate(item.timestamp, locale, { dateStyle: "medium", timeStyle: "short" })} · ${escapeHtml(item.delivery || "saved")}</p></div></div>`)
    .join("") || '<div class="empty-state"><p>No check-ins or emergency events recorded yet.</p></div>'}
          </div>
        </article>
      </div>
      ${trustSectionMarkup()}
    </section>
  `;
}

function settingsPage() {
  const profile = store.data.profile;
  const settings = store.data.settings;
  const isCaregiver = profile.role === "caregiver";
  return `
    <section class="page-section settings-page">
      ${pageIntro("Preferences, data, and safety", t("settings.title"), isCaregiver ? "Control what stays on this device, what may sync after sign-in, and how MemoCare behaves." : "Adjust your language, theme, and accessibility. Caregiver safety settings are managed by your caregiver.")}
      ${!isCaregiver ? '<div class="banner"><strong>Patient settings</strong><br>Family emergency contacts, data import/deletion, and alert endpoints can only be changed by a caregiver.</div>' : ""}
      <div class="dashboard-grid">
        <article class="card span-6">
          <div class="card-header"><div><h3>Profile and language</h3><p class="card-subtitle">${auth.user ? `Signed in as ${escapeHtml(auth.user.email || auth.user.phoneNumber || auth.user.uid)}` : "Guest mode · data stays in this browser"}</p></div></div>
          <div class="form-grid">
            <div class="field"><label for="settings-name">Name</label><input id="settings-name" value="${escapeHtml(isCaregiver ? (profile.caregiverName || profile.name) : (profile.patientName || (profile.role === "patient" ? profile.name : "")))}"></div>
            <div class="field"><label for="settings-role">${t("auth.role")}</label><select id="settings-role" ${isCaregiver ? "" : "disabled"}><option value="patient" ${profile.role === "patient" ? "selected" : ""}>${t("auth.patient")}</option><option value="caregiver" ${profile.role === "caregiver" ? "selected" : ""}>${t("auth.caregiver")}</option></select>${!isCaregiver ? '<small>Use the top-right profile button to switch into a caregiver account.</small>' : ""}</div>
            <div class="field"><label for="settings-language">${t("settings.language")}</label><select id="settings-language">${languageOptions().map((item) => `<option value="${item.value}" ${profile.language === item.value ? "selected" : ""}>${item.label}</option>`).join("")}</select></div>
            <div class="field"><label for="settings-theme">${t("settings.theme")}</label><select id="settings-theme"><option value="light" ${settings.theme === "light" ? "selected" : ""}>Light</option><option value="dark" ${settings.theme === "dark" ? "selected" : ""}>Dark</option><option value="system" ${settings.theme === "system" ? "selected" : ""}>Use device setting</option></select></div>
            ${isCaregiver ? `
              <div class="field"><label for="emergency-contact">Emergency contact</label><select id="emergency-contact"><option value="">Not selected</option>${store.data.people.map((person) => `<option value="${escapeHtml(person.id)}" ${profile.emergencyContactId === person.id ? "selected" : ""}>${escapeHtml(person.name)}</option>`).join("")}</select></div>
              <div class="field field-full"><label for="caregiver-message">Friendly caregiver message</label><input id="caregiver-message" maxlength="500" value="${escapeHtml(profile.caregiverMessage)}"></div>
            ` : ""}
          </div>
          <button class="button button-primary" type="button" data-settings-action="save-profile">Save profile settings</button>
          <button class="button button-secondary" type="button" data-action="open-auth">${auth.user ? "Account details" : "Set up or use cloud sign-in"}</button>
          ${auth.user && isCaregiver ? '<button class="button button-ghost" type="button" data-settings-action="logout">Log out</button>' : ""}
        </article>
        <article class="card span-6">
          <div class="card-header"><div><h3>Accessibility</h3><p class="card-subtitle">These controls take effect immediately.</p></div></div>
          <button class="button button-primary button-block" type="button" data-action="open-accessibility">${t("a11y.open")}</button>
          <div class="settings-stack" style="margin-top:1rem">
            <div class="setting-row"><span><strong>Browser notifications</strong><small>Notifications appear in the device notification centre after permission is granted.</small></span><button class="button button-secondary button-small" type="button" data-settings-action="notifications">${"Notification" in window && Notification.permission === "granted" ? "Notifications on" : "Enable notifications"}</button></div>
            <div class="setting-row"><span><strong>Schedule and medicine alarms</strong><small>Buzzes, vibration, and notifications work while MemoCare is open. Keep the app open for reminders.</small></span><button class="button ${settings.alarmsEnabled ? "button-success" : "button-secondary"} button-small" type="button" data-settings-action="alarms">${settings.alarmsEnabled ? "Alarms on" : "Enable alarms"}</button></div>
            <div class="setting-row"><span><strong>Read this page</strong><small>Uses the selected language when available.</small></span><button class="button button-secondary button-small" type="button" data-action="speak-page">Read aloud</button></div>
          </div>
          ${speechControlsMarkup()}
        </article>
        <article class="card span-12" id="regional-emergency-panel">
          <div class="card-header">
            <div>
              <h3>Regional emergency numbers</h3>
              <p class="card-subtitle">Enter ambulance, police, or regional emergency helpline numbers. Changes automatically update the Emergency panel and sync to any linked device.</p>
            </div>
            <button class="button button-secondary button-small" type="button" data-route-action="emergency">Open Emergency panel →</button>
          </div>
          <div class="form-grid">
            <div class="field">
              <label for="emergency-number">Regional emergency helpline</label>
              <input id="emergency-number" type="tel" inputmode="tel" maxlength="30" placeholder="e.g. 112" data-regional-emergency-input="regionEmergencyNumber" value="${escapeHtml(settings.regionEmergencyNumber)}">
              <small>General emergency helpline (such as 112 in India).</small>
            </div>
            <div class="field">
              <label for="ambulance-number">Ambulance number</label>
              <input id="ambulance-number" type="tel" inputmode="tel" maxlength="30" placeholder="e.g. 108 or 102" data-regional-emergency-input="ambulanceNumber" value="${escapeHtml(settings.ambulanceNumber)}">
              <small>Local medical/ambulance dispatch number.</small>
            </div>
            <div class="field">
              <label for="police-number">Police number</label>
              <input id="police-number" type="tel" inputmode="tel" maxlength="30" placeholder="e.g. 100 or 112" data-regional-emergency-input="policeNumber" value="${escapeHtml(settings.policeNumber)}">
              <small>Local police helpline number.</small>
            </div>
          </div>
          <div class="row-actions" style="margin-top:0.75rem">
            <button class="button button-primary" type="button" data-settings-action="save-regional-emergency">Save emergency numbers</button>
            <button class="button button-secondary" type="button" data-settings-action="fill-india-emergency">Use India numbers (112 / 108 / 100)</button>
          </div>
        </article>
        <article class="card span-12">
          <div class="card-header"><div><h3>${t("settings.privacy")}</h3><p class="card-subtitle">Your health and memory data is private.</p></div></div>
          <div class="privacy-table-wrap"><table class="privacy-table">
            <thead><tr><th>Information</th><th>Guest mode</th><th>Signed-in mode</th></tr></thead>
            <tbody>
              <tr><td>Medicines, people, memories, safe places</td><td>Stored in this browser</td><td>Still local unless a sync backend is configured</td></tr>
              <tr><td>Passwords</td><td>Never stored</td><td>Handled by the authentication provider</td></tr>
              <tr><td>Location</td><td>Requested only when used</td><td>Not synced by default</td></tr>
              <tr><td>Arduino serial data</td><td>Local browser connection</td><td>Not sent to authentication provider</td></tr>
            </tbody>
          </table></div>
          <div class="row-actions" style="margin-top:1rem">
            <button class="button button-secondary" type="button" data-settings-action="export">${t("settings.export")}</button>
            ${isCaregiver ? `<label class="button button-secondary" for="import-file">${t("settings.import")}</label><input id="import-file" type="file" accept="application/json" hidden>` : ""}
            <a class="button button-secondary" href="./privacy.html">Read privacy notice</a>
          </div>
        </article>
        <article class="card span-12 danger-zone">
          <div class="card-header"><div><h3>Delete all MemoCare data</h3><p class="card-subtitle">This permanently removes the current on-device profile after confirmation.</p></div></div>
          <button class="button button-danger" type="button" data-settings-action="delete-all">${t("settings.deleteAll")}</button>
        </article>
        ${isCaregiver ? `
          <article class="card span-12">
            <h3>Authentication setup</h3>
            <p>MemoCare supports genuine Firebase email/password, Google, phone OTP, password reset, session persistence, and logout flows after <code>config/auth-config.js</code> is configured. Admin keys and private credentials must never be placed in frontend files.</p>
            <p>Secure patient/caregiver linking and confirmed remote alerts need a backend authorization model and are intentionally not faked in this static build.</p>
          </article>
          <article class="card span-12">
            <h3>Verified caregiver alert delivery</h3>
            <p>For automatic “I’m lost,” emergency, and safety-zone messages, enter the HTTPS URL of your authorized notification service. The service must send the SMS/push notification and return a successful HTTP response. Leave blank to use the honest SMS/WhatsApp handoff.</p>
            <div class="field"><label for="caregiver-alert-endpoint">Secure alert endpoint (optional)</label><input id="caregiver-alert-endpoint" type="url" placeholder="https://your-service.example/alert" value="${escapeHtml(settings.caregiverAlertEndpoint)}"><small>Do not paste Twilio, Firebase admin, or other secret keys here.</small></div>
            <button class="button button-secondary" type="button" data-settings-action="save-alert-endpoint">Save alert delivery setting</button>
          </article>
        ` : ""}
        <div class="span-12">${syncLinkCardMarkup(profile.role)}</div>
      </div>
      ${trustSectionMarkup()}
    </section>
  `;
}

const pageFactories = {
  home: homePage,
  today: todayPage,
  medications: medicationPage,
  dispenser: () => `<section class="page-section"><div class="page-intro"><div><h2>Page removed</h2><p>The pill dispenser feature has been removed.</p></div></div></section>`,
  memories: memoriesPage,
  people: peoplePage,
  games: gamesPage,
  recognition: recognitionPage,
  ai: aiPage,
  places: placesPage,
  emergency: emergencyPage,
  caregiver: caregiverPage,
  settings: settingsPage,
  terms: termsPage,
  privacy: privacyPage,
  cookies: cookiesPage,
  disclaimer: disclaimerPage
};

function renderRoute(route = currentRoute()) {
  if (!isRouteAllowedForRole(route)) {
    route = "home";
    if (typeof location !== "undefined" && location.hash !== "#home") {
      history.replaceState(null, "", "#home");
    }
  }
  if (activeRoute === "places" && route !== "places") maps.cleanup();
  if (activeRoute === "recognition" && route !== "recognition") faceRecognition.stop();
  activeRoute = route;
  const routeMeta = routes.find((item) => item.id === route) ?? routes[0];
  $("#route-title").textContent = t(routeMeta.titleKey);
  document.title = `${t(routeMeta.titleKey)} · MemoCare`;
  main.innerHTML = pageFactories[route]?.() ?? homePage();
  renderNavigation();
  updateOrientation();
  main.focus({ preventScroll: true });
  if (route === "places") maps.init("safe-map");
  if (route === "recognition") faceRecognition.preload();
  if (route === "emergency" && store.data.profile.role === "patient") {
    notifyEmergencyHelpOpened();
  }
}

function closeDialog() {
  if (appDialog.open) appDialog.close();
}

function openMoreHelpMenu() {
  const moreIds = ["today", "games", "memories", "people", "places", "ai", "recognition", "settings"];
  const availableRoutes = moreIds
    .filter((id) => isRouteAllowedForRole(id))
    .map((id) => routes.find((route) => route.id === id))
    .filter(Boolean);
  openContent({
    eyebrow: "More help",
    title: "Additional tools & settings",
    body: `
      <div class="mobile-feature-menu">${availableRoutes.map((route) => `
        <button class="quick-action mobile-feature-link" type="button" data-mobile-route="${route.id}">
          <span aria-hidden="true">${route.icon}</span>
          <span><strong>${escapeHtml(t(route.titleKey))}</strong><small>Open ${escapeHtml(t(route.titleKey))}</small></span>
        </button>
      `).join("")}</div>
      <p class="legal-inline-links" style="margin-top:1rem">
        <a href="#terms" data-mobile-route="terms">Terms &amp; Conditions</a> ·
        <a href="#privacy" data-mobile-route="privacy">Privacy Policy</a> ·
        <a href="#cookies" data-mobile-route="cookies">Cookie Policy</a> ·
        <a href="#disclaimer" data-mobile-route="disclaimer">Medical &amp; Emergency Disclaimer</a>
      </p>
    `,
    actions: [{ label: "Close", onClick: closeDialog }]
  });
}

function openMobileMenu() {
  const mobileIds = JSON.parse($("#mobile-nav").dataset.moreRoutes || "[]");
  const availableRoutes = mobileIds
    .map((id) => routes.find((route) => route.id === id))
    .filter(Boolean);
  openContent({
    eyebrow: "MemoCare menu",
    title: "More features",
    body: `<div class="mobile-feature-menu">${availableRoutes.map((route) => `
      <button class="quick-action mobile-feature-link" type="button" data-mobile-route="${route.id}">
        <span aria-hidden="true">${route.icon}</span>
        <span><strong>${escapeHtml(t(route.titleKey))}</strong><small>Open ${escapeHtml(t(route.titleKey))}</small></span>
      </button>
    `).join("")}</div>`,
    actions: [{ label: "Close", onClick: closeDialog }]
  });
}

function openContent({ eyebrow = "", title, body, actions = [] }) {
  dialogEyebrow.textContent = eyebrow;
  dialogTitle.textContent = title;
  dialogBody.innerHTML = body;
  dialogCallbacks = actions.map((action) => action.onClick);
  dialogActions.innerHTML = actions.map((action, index) => `
    <button class="button ${action.primary ? "button-primary" : action.dangerous ? "button-danger" : "button-secondary"}" type="button" data-dialog-callback="${index}">${escapeHtml(action.label)}</button>
  `).join("");
  if (!appDialog.open) appDialog.showModal();
  requestAnimationFrame(() => {
    const firstField = dialogBody.querySelector("input:not([type='hidden']), select, textarea");
    const primaryBtn = dialogActions.querySelector(".button-primary, .button-danger, [data-dialog-callback]");
    (firstField || primaryBtn)?.focus?.();
  });
}

function openForm({ eyebrow = "", title, body, submitLabel = "Save", onSubmit, onRender }) {
  openContent({
    eyebrow,
    title,
    body,
    actions: [
      { label: "Cancel", onClick: closeDialog },
      {
        label: submitLabel,
        primary: true,
        async onClick() {
          try {
            if (!dialogForm.reportValidity()) return;
            await onSubmit(dialogForm);
            closeDialog();
          } catch (error) {
            toast(error.message || "We could not save this right now. Check your connection and try again.", { type: "error", duration: 7000 });
          }
        }
      }
    ]
  });
  if (typeof onRender === "function") setTimeout(() => onRender(appDialog), 0);
}

function confirmDialog({ title, message, confirmLabel = "Confirm", cancelLabel = "Cancel", dangerous = false, onConfirm, onCancel }) {
  openContent({
    eyebrow: dangerous ? "Please check carefully" : "Confirmation",
    title,
    body: `<p>${escapeHtml(message)}</p>`,
    actions: [
      { label: cancelLabel, onClick: () => { closeDialog(); onCancel?.(); } },
      { label: confirmLabel, primary: !dangerous, dangerous, onClick: async () => { closeDialog(); await onConfirm?.(); } }
    ]
  });
}

const helpers = {
  openForm,
  openContent,
  confirm: confirmDialog,
  closeDialog,
  refresh: () => renderRoute(activeRoute)
};

async function handleSettingsAction(target) {
  const action = target.closest("[data-settings-action]")?.dataset.settingsAction;
  if (!action) return false;
  if (action === "save-profile") {
    const isCaregiver = store.data.profile.role === "caregiver";
    const language = $("#settings-language").value;
    const newName = $("#settings-name").value.trim().slice(0, 120);
    const previousRole = store.data.profile.role;
    const newRole = isCaregiver ? ($("#settings-role")?.value === "patient" ? "patient" : "caregiver") : previousRole;
    store.update((data) => {
      data.profile.name = newName;
      data.profile.role = newRole;
      if (newRole !== previousRole) {
        data.settings.simplified = newRole === "patient";
      }
      if (newRole === "caregiver") {
        data.profile.caregiverName = newName;
      } else {
        data.profile.patientName = newName;
      }
      data.profile.language = language;
      if (isCaregiver) {
        data.profile.emergencyContactId = $("#emergency-contact")?.value ?? data.profile.emergencyContactId;
        data.profile.caregiverMessage = ($("#caregiver-message")?.value ?? data.profile.caregiverMessage).trim().slice(0, 500);
      }
      data.settings.regionEmergencyNumber = ($("#emergency-number")?.value ?? data.settings.regionEmergencyNumber).trim().slice(0, 30);
      data.settings.ambulanceNumber = ($("#ambulance-number")?.value ?? data.settings.ambulanceNumber).trim().slice(0, 30);
      data.settings.policeNumber = ($("#police-number")?.value ?? data.settings.policeNumber).trim().slice(0, 30);
      data.settings.theme = $("#settings-theme").value;
    });
    sync.push();
    await setLanguage(language);
    applyAccessibility();
    updateProfileUI();
    toast("Settings saved.");
    renderRoute("settings");
  }
  if (action === "save-regional-emergency") {
    const cleanDial = (val) => String(val || "").replace(/[^\d+\s()-]/g, "").trim().slice(0, 30);
    store.update((data) => {
      data.settings.regionEmergencyNumber = cleanDial($("#emergency-number")?.value);
      data.settings.ambulanceNumber = cleanDial($("#ambulance-number")?.value);
      data.settings.policeNumber = cleanDial($("#police-number")?.value);
    });
    sync.push();
    toast("Regional emergency numbers saved and updated in the Emergency panel.", { type: "success" });
    return true;
  }
  if (action === "fill-india-emergency") {
    store.update((data) => {
      data.settings.regionEmergencyNumber = "112";
      data.settings.ambulanceNumber = "108";
      data.settings.policeNumber = "100";
    });
    sync.push();
    toast("India emergency numbers (112 / 108 / 100) saved to the Emergency panel.", { type: "success" });
    renderRoute("settings");
    return true;
  }
  if (action === "logout") {
    if (store.data.profile.role !== "caregiver") {
      toast("Only a caregiver can log out of this device.", { type: "info" });
      return true;
    }
    sync.leave();
    await auth.logout();
    updateProfileUI();
    toast("Logged out successfully.");
    renderRoute("home");
  }
  if (action === "notifications") {
    const result = await requestNotificationPermission();
    if (result.state === "granted" && store.data.profile.role === "caregiver") {
      const pushRes = await registerWebPush({ endpoint: store.data.settings.caregiverAlertEndpoint?.trim() || "./api/alert" }).catch(() => null);
      if (pushRes?.status === "subscribed" && pushRes.subscription) {
        store.update((data) => {
          const list = (data.caregiverPushSubscriptions || []).filter((s) => s.endpoint !== pushRes.subscription.endpoint);
          list.push({ ...pushRes.subscription, addedAt: new Date().toISOString() });
          data.caregiverPushSubscriptions = list.slice(-10);
        });
        sync.push();
        toast("Notifications & Lock Screen push enabled for this device.", { type: "success" });
        return true;
      }
    }
    toast(result.message || `Notification permission: ${result.state}`, { type: result.state === "denied" ? "error" : "info" });
  }
  if (action === "alarms") {
    try {
      const enabled = !store.data.settings.alarmsEnabled;
      if (enabled) {
        await alarms.unlock();
        await requestNotificationPermission();
      }
      store.update((data) => { data.settings.alarmsEnabled = enabled; });
      enabled ? alarms.start() : alarms.stop();
      toast(enabled ? "Alarms enabled. Keep MemoCare open for reliable beeps." : "Alarms turned off.");
      renderRoute("settings");
    } catch (error) { toast(error.message, { type: "error" }); }
  }
  if (action === "save-alert-endpoint") {
    if (store.data.profile.role !== "caregiver") {
      toast("Only a caregiver can change alert delivery settings.", { type: "info" });
      return true;
    }
    const value = $("#caregiver-alert-endpoint")?.value.trim() || "";
    if (value && !/^https:\/\//i.test(value) && !/^http:\/\/localhost(?::\d+)?(?:\/|$)/i.test(value) && !/^\.{0,2}\//.test(value)) {
      toast("Use a valid HTTPS alert endpoint, /api/alert, or leave it blank.", { type: "error" });
    } else {
      store.update((data) => { data.settings.caregiverAlertEndpoint = value; });
      toast(value ? "Caregiver alert endpoint saved." : "Automatic endpoint removed; message handoff will be used.");
    }
  }
  if (action === "export") downloadJson(store.export(), `memocare-export-${new Date().toISOString().slice(0, 10)}.json`);
  if (action === "delete-all") {
    confirmDialog({
      title: "Delete all on-device MemoCare data?",
      message: "Medicines, people, memories, routines, places, settings, adherence, and device logs will be permanently removed from this browser.",
      confirmLabel: "Delete everything",
      dangerous: true,
      onConfirm() {
        sync.leave();
        store.reset();
        setLanguage("en").then(() => {
          applyAccessibility();
          updateProfileUI();
          toast("All on-device MemoCare data deleted.");
          navigate("home");
          renderRoute("home");
        });
      }
    });
  }
  return true;
}

async function handleGlobalClick(event) {
  const handled = (globalThis.__memoCareHandledClicks ??= new WeakSet());
  if (handled.has(event)) return;
  handled.add(event);
  const target = event.target;
  if (!(target instanceof Element)) return;
  const closeTrigger = target.closest("[data-dialog-close]");
  if (closeTrigger) {
    closeTrigger.closest("dialog")?.close();
    return;
  }
  const callback = target.closest("[data-dialog-callback]");
  if (callback) {
    await dialogCallbacks[Number(callback.dataset.dialogCallback)]?.();
    return;
  }
  const routeLink = target.closest("[data-route-link]")?.dataset.routeLink;
  if (routeLink) {
    event.preventDefault();
    if (routeLink === "more") {
      openMobileMenu();
      return;
    }
    navigate(routeLink);
    return;
  }
  const routeAction = target.closest("[data-route-action]")?.dataset.routeAction;
  if (routeAction) {
    navigate(routeAction);
    return;
  }
  const mobileRoute = target.closest("[data-mobile-route]")?.dataset.mobileRoute;
  if (mobileRoute) {
    closeDialog();
    navigate(mobileRoute);
    return;
  }
  if (target.closest('[data-action="open-more-help"]')) {
    event.preventDefault();
    openMoreHelpMenu();
    return;
  }
  if (target.closest('[data-action="open-mobile-menu"]') || target.closest('[data-route-link="more"]')) {
    event.preventDefault();
    openMobileMenu();
    return;
  }
  if (target.closest('[data-action="open-emergency"]')) {
    // Opening the emergency page must never send an alert by itself.
    navigate("emergency");
    return;
  }
  if (target.closest('[data-action="test-alarm"]')) {
    try {
      await alarms.unlock();
      if ("Notification" in window && Notification.permission === "default") {
        requestNotificationPermission().catch(() => { });
      }
      await alarms.ring({ id: `test-${Date.now()}`, title: "🔔 Test: Medicine Reminder", body: "This is how your medication reminders will sound and look!" });
    } catch (error) {
      toast("Could not play alarm: " + error.message, { type: "error" });
    }
    return;
  }
  if (target.closest('[data-action="toggle-theme"]')) {
    const isDark = document.documentElement.dataset.theme === "dark";
    store.update((data) => { data.settings.theme = isDark ? "light" : "dark"; });
    applyAccessibility();
    updateThemeToggleUI();
    toast(`${isDark ? "Light" : "Dark"} mode enabled.`);
    return;
  }
  if (target.closest('[data-action="check-in"]')) {
    const result = await deliverCaregiverAlert("okay");
    store.update((data) => {
      data.checkIns.push({ id: uid("checkin"), type: "okay", title: "I’m okay", timestamp: new Date().toISOString(), delivery: result.status, notes: result.error || "" });
      data.checkIns = data.checkIns.slice(-100);
    });
    sync.push();
    clearPendingCheckIn();
    if (findVoicePrompt("checkin")) {
      playFamiliarVoice("checkin").catch(() => { });
    }
    offerCaregiverHandoff(result);
    renderRoute(activeRoute);
    return;
  }
  const routineDoneId = target.closest("[data-routine-done-id]")?.dataset.routineDoneId;
  if (routineDoneId) {
    store.update((data) => {
      const item = data.routines.find((candidate) => candidate.id === routineDoneId);
      if (item) item.completedAt = new Date().toISOString();
    });
    toast("Routine completed.");
    renderRoute(activeRoute);
    return;
  }
  if (target.closest('[data-action="speak-page"]')) {
    voice.speak(main.innerText);
    return;
  }
  const read = target.closest("[data-read-text]");
  if (read) {
    voice.speak(read.dataset.readText);
    return;
  }
  if (target.closest('[data-action="voice-help"]')) {
    openForm({
      eyebrow: "Voice or typed assistance",
      title: t("home.question"),
      body: `<div class="field"><label for="help-request">Tell MemoCare what you need</label><textarea id="help-request" name="request"></textarea></div><div class="voice-panel"><button class="button button-primary" type="button" data-voice-start="help-request">Start microphone</button><button class="button button-secondary" type="button" data-voice-cancel>Cancel listening</button><button class="button button-ghost" type="button" data-voice-clear="help-request">Clear</button></div>`,
      submitLabel: "Find help",
      onSubmit(form) {
        const request = String(new FormData(form).get("request") || "").toLowerCase();
        if (/med|pill|dose|दवा|دوائی/.test(request)) navigate("medications");
        else if (/home|lost|map|घर|راست/.test(request)) navigate("places");
        else if (/family|person|call|परिवार|فون/.test(request)) navigate("people");
        else if (/routine|today|plan|आज|آج/.test(request)) navigate("today");
        else toast("Try choosing Today, Medications, Important People, or Safe Places.");
      }
    });
    return;
  }
  if (target.closest('[data-action="configure-emergency"]')) {
    navigate("settings");
    return;
  }
  if (target.closest('[data-action="configure-region-number"]')) {
    navigate("settings");
    setTimeout(() => {
      document.getElementById("regional-emergency-panel")?.scrollIntoView({ behavior: "smooth", block: "center" });
      document.getElementById("emergency-number")?.focus();
    }, 60);
    return;
  }
  if (await handleSettingsAction(target)) return;
  if (await handleFamiliarVoiceAction(target, helpers)) return;
  if (handleEscalationAction(target, helpers)) return;
  if (handleMedicationAction(target, helpers)) return;
  if (await handleMapAction(target, helpers)) return;
  if (await handleGameAction(target)) return;
  if (await handleFaceAction(target, helpers)) return;
  if (await handleAiAction(target)) return;
  await handleAssistanceAction(target, helpers);
}

function setupInputs() {
  dialogForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    const submitBtn = dialogActions.querySelector(".button-primary, .button-danger, [data-dialog-callback]:last-child");
    submitBtn?.click();
  });
  document.getElementById("auth-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
  });
  document.addEventListener("input", (event) => {
    if (event.target.id === "memory-search") filterMemories(event.target.value);
    const regionalField = event.target.closest?.("[data-regional-emergency-input]");
    if (regionalField) {
      const key = regionalField.dataset.regionalEmergencyInput;
      if (["regionEmergencyNumber", "ambulanceNumber", "policeNumber"].includes(key)) {
        const cleaned = String(regionalField.value || "").replace(/[^\d+\s()-]/g, "").trim().slice(0, 30);
        store.update((data) => { data.settings[key] = cleaned; });
      }
    }
  });
  document.addEventListener("keydown", (event) => {
    const target = event.target;
    if (event.key === "Escape") {
      const emergencyDismiss = document.getElementById("emergency-dismiss-btn");
      if (emergencyDismiss) {
        event.preventDefault();
        emergencyDismiss.click();
        return;
      }
      const openDialog = [...document.querySelectorAll("dialog[open]")].pop();
      if (openDialog) {
        event.preventDefault();
        openDialog.close();
        return;
      }
      if (target instanceof HTMLInputElement && target.id === "memory-search" && target.value) {
        event.preventDefault();
        target.value = "";
        filterMemories("");
        return;
      }
      const toastRegion = document.getElementById("toast-region");
      if (toastRegion?.lastElementChild) {
        event.preventDefault();
        toastRegion.lastElementChild.remove();
        return;
      }
    }

    if (event.key === "Enter") {
      if (!(target instanceof Element)) return;
      if (target.id === "ask-again-input") {
        event.preventDefault();
        document.querySelector('[data-fv-action="submit-ask"]')?.click();
        return;
      }
      if (target.id === "sync-join-input") {
        event.preventDefault();
        document.querySelector('[data-sync-action="join"]')?.click();
        return;
      }
      if (target.id === "recall-answer") {
        event.preventDefault();
        document.querySelector('[data-game-action="check-recall"]')?.click();
        return;
      }
      if (target.id === "ai-prompt" && !event.shiftKey) {
        event.preventDefault();
        document.getElementById("ai-form")?.requestSubmit?.();
        return;
      }
      if (target.closest("#app-dialog") && target.matches("input:not([type='file']):not([type='checkbox']):not([type='radio']), select")) {
        event.preventDefault();
        const submitBtn = dialogActions.querySelector(".button-primary, .button-danger, [data-dialog-callback]:last-child");
        submitBtn?.click();
        return;
      }
      if (target.closest("#auth-dialog") && target.matches("input, select")) {
        event.preventDefault();
        const authContent = document.getElementById("auth-content");
        if (target.id === "auth-phone") {
          authContent?.querySelector('[data-auth-action="send-code"]')?.click();
        } else if (target.id === "auth-code") {
          authContent?.querySelector('[data-auth-action="confirm-code"]')?.click();
        } else {
          authContent?.querySelector('[data-auth-action="login"], [data-auth-action="signup"], [data-auth-action="guest"]')?.click();
        }
        return;
      }
      if (target.closest("#accessibility-dialog") && target.matches("input, select")) {
        event.preventDefault();
        document.getElementById("accessibility-dialog")?.close();
      }
    }
  });
  document.addEventListener("change", async (event) => {
    const regionalField = event.target.closest?.("[data-regional-emergency-input]");
    if (regionalField) {
      sync.push();
      return;
    }
    const eveningInput = event.target.closest?.("[data-fv-evening]");
    if (eveningInput && eveningInput.type !== "checkbox") {
      await handleFamiliarVoiceAction(eveningInput, helpers);
      return;
    }
    const alertInput = event.target.closest?.("[data-caregiver-alert]");
    if (alertInput && alertInput.type !== "checkbox") {
      await handleAssistanceAction(alertInput, helpers);
      return;
    }
    if (event.target.id !== "import-file") return;
    if (store.data.profile.role !== "caregiver") {
      toast("Only a caregiver can import data.", { type: "info" });
      event.target.value = "";
      return;
    }
    const [file] = event.target.files;
    if (!file) return;
    try {
      const parsed = JSON.parse(await readFileAsText(file));
      const result = store.replace(parsed);
      toast(result.issues.length ? `Data imported with ${result.issues.length} recovery note(s).` : "MemoCare data imported.");
      await setLanguage(store.data.profile.language);
      applyAccessibility();
      renderRoute(activeRoute);
    } catch (error) {
      toast(`Import failed: ${error.message}`, { type: "error", duration: 8000 });
    } finally {
      event.target.value = "";
    }
  });
}

function setupOfflineState() {
  const update = () => {
    $("#offline-banner").hidden = navigator.onLine;
    document.body.classList.toggle("is-offline", !navigator.onLine);
  };
  addEventListener("online", update);
  addEventListener("offline", update);
  update();
}

function setupErrorHandling() {
  addEventListener("error", (event) => {
    console.error("MemoCare runtime error:", event.error || event.message);
    if (location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
      toast("Something went wrong. Your saved data is safe. Try opening this page again.", { type: "error", duration: 8000 });
    }
  });
  addEventListener("unhandledrejection", (event) => {
    console.error("MemoCare rejected operation:", event.reason);
    toast("We could not save this right now. Check your connection and try again.", { type: "error", duration: 7000 });
  });
  store.addEventListener("error", (event) => {
    const isQuota = event.detail?.name === "QuotaExceededError" || /quota/i.test(event.detail?.message || "");
    toast(
      isQuota
        ? "Browser storage is full (often from large photos or voice clips), so this change could not be saved across refreshes."
        : "We could not save this right now on this device.",
      { type: "error", duration: 8000 }
    );
  });
}

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || location.protocol === "file:") return;
  try {
    const reg = await navigator.serviceWorker.register("./sw.js", { scope: "./" });
    reg.update().catch(() => {});
  } catch (error) {
    console.warn("MemoCare service worker registration:", error);
  }
}

async function init() {
  if (globalThis.__memoCareInitialized) return;
  globalThis.__memoCareInitialized = true;
  store.load();
  await setLanguage(store.data.profile.language);
  setupAccessibility();
  document.addEventListener("memocare:accessibility-change", (event) => {
    if (event.detail?.setting === "simplified" && event.detail.value) {
      navigate("home");
      return;
    }
    renderRoute(activeRoute);
  });
  setupVoiceControls();
  setupAiForm();
  setupOfflineState();
  setupErrorHandling();
  setupInputs();
  authUI = setupAuthUI(async () => {
    await setLanguage(store.data.profile.language);
    updateProfileUI();
    renderRoute(activeRoute);
  });
  await auth.init();
  if (!store.data.profile.name) authUI.show("start");
  auth.addEventListener("change", updateProfileUI);
  updateProfileUI();
  if (store.data.settings.alarmsEnabled) alarms.start();

  if (globalThis.__memoCareClickHandler) {
    document.removeEventListener("click", globalThis.__memoCareClickHandler);
  }
  globalThis.__memoCareClickHandler = handleGlobalClick;
  document.addEventListener("click", handleGlobalClick);
  let lastPhoneNavigation = window.matchMedia("(max-width: 640px)").matches;
  addEventListener("resize", () => {
    const phoneNavigation = window.matchMedia("(max-width: 640px)").matches;
    if (phoneNavigation !== lastPhoneNavigation) {
      lastPhoneNavigation = phoneNavigation;
      renderNavigation();
    }
  });
  setupRouter(renderRoute);
  updateOrientation();
  clearInterval(clockTimer);
  clockTimer = setInterval(updateOrientation, 30_000);
  clearInterval(escalationTimer);
  document.addEventListener("memocare:dose-recorded", (event) => {
    const dose = event.detail;
    if (!dose) return;
    if (dose.status === "missed") evaluateMissedMedicineEscalation();
    else clearPendingCheckIn();
  });
  evaluateAllEscalations();
  escalationTimer = setInterval(() => evaluateAllEscalations(), 60_000);
  if (store.recovery?.length) {
    toast(store.recovery.join(" "), { type: "info", duration: 9000 });
  }
  registerServiceWorker();

  // Initialize alarms and background sound unlock for patient
  setupPatientNotifications();

  // Initialize real-time sync and caregiver alert listeners
  setupCaregiverAlertsListener();
  finishAppLoading();
}

/**
 * Connects to Firebase Sync room if linked, listens for emergency alerts from patient,
 * and sets up real-time caregiver full-screen alarm overlay and push notifications.
 */
function setupCaregiverAlertsListener() {
  sync.reconnect().catch((err) => console.warn("Sync reconnect warning:", err));

  sync.addEventListener("caregiver-alert", (event) => {
    const alert = event.detail;
    if (!alert) return;

    if (store.data.profile.role === "caregiver") {
      store.update((data) => {
        const exists = data.emergencyEvents.some((e) => e.id === alert.id || (e.timestamp === alert.createdAt && e.type === alert.type));
        if (!exists) {
          data.emergencyEvents.push({
            id: alert.id || uid("event"),
            type: alert.type || "emergency",
            title: alert.message || "Emergency alert",
            timestamp: alert.createdAt || new Date().toISOString(),
            delivery: "delivered"
          });
          data.emergencyEvents = data.emergencyEvents.slice(-100);
        }
      });
      if (activeRoute === "caregiver" || activeRoute === "home") renderRoute(activeRoute);
    }

    // Trigger loud siren beeps, speech TTS and local push notification
    alarms.ringEmergency(alert).catch(() => { });

    // Render full-screen takeover overlay
    showCaregiverEmergencyOverlay(alert);
  });

  sync.addEventListener("caregiver-update", (event) => {
    const alert = event.detail;
    if (!alert || store.data.profile.role !== "caregiver") return;
    if (alert.type === "okay") {
      store.update((data) => {
        const exists = data.checkIns.some((c) => c.id === alert.id || c.timestamp === alert.createdAt);
        if (!exists) {
          data.checkIns.push({
            id: alert.id || uid("checkin"),
            type: "okay",
            title: "I’m okay",
            timestamp: alert.createdAt || new Date().toISOString(),
            delivery: "delivered"
          });
          data.checkIns = data.checkIns.slice(-100);
        }
      });
      if (activeRoute === "caregiver" || activeRoute === "home") renderRoute(activeRoute);
    }
    const title = alert.type === "medication-due"
      ? "Medicine reminder"
      : (alert.type === "repeated-question"
        ? "Gentle caregiver note"
        : (alert.type === "escalation" ? "Caregiver escalation notice" : "Caregiver update"));
    showLocalNotification(title, {
      body: alert.message || "There is a new update from your patient.",
      tag: alert.id || `caregiver-${alert.type}`,
      requireInteraction: alert.type === "medication-missed" || alert.type === "escalation"
    });
    toast(alert.message || "There is a new caregiver update.", {
      type: (alert.type === "medication-missed" || alert.type === "escalation") ? "warning" : "info",
      duration: 8000
    });
  });

  sync.addEventListener("remote-update", () => {
    if (activeRoute === "recognition" && (faceRecognition.running || faceRecognition.stream)) return;
    renderRoute(activeRoute);
  });

  alarms.addEventListener("alarm", (event) => {
    const item = event.detail;
    if (!item || store.data.profile.role !== "patient") return;
    if (!item.id.startsWith("test-")) {
      startPendingCheckInIfNone(`Reminder: ${item.title}. Please confirm when ready.`);
    }
    if (!sync.linked || !item.id.startsWith("med:")) return;
    sync.sendAlert({
      type: "medication-due",
      patientName: store.data.profile.patientName || store.data.profile.name || "Patient",
      message: `${item.title} is due now. ${item.body}`
    }).catch((error) => console.warn("Caregiver medication reminder could not be sent:", error));
  });

  // Request browser push notification permission if undecided
  if ("Notification" in window && Notification.permission === "default") {
    const requestOnce = () => {
      requestNotificationPermission().catch(() => { });
      document.removeEventListener("click", requestOnce, true);
    };
    document.addEventListener("click", requestOnce, { once: true, capture: true });
  }
}

function showCaregiverEmergencyOverlay(alert) {
  document.getElementById("caregiver-emergency-overlay")?.remove();

  const overlay = document.createElement("div");
  overlay.id = "caregiver-emergency-overlay";
  overlay.className = "caregiver-emergency-overlay";
  overlay.setAttribute("role", "alertdialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-labelledby", "emergency-alert-title");

  const contact = emergencyContact();
  const rawMapsUrl = alert.mapsUrl || (alert.location?.lat != null && alert.location?.lng != null ? `https://www.google.com/maps?q=${encodeURIComponent(alert.location.lat)},${encodeURIComponent(alert.location.lng)}` : "");
  const mapsUrl = safeUrl(rawMapsUrl);
  const contactTel = contact?.phone ? safeUrl(`tel:${String(contact.phone).replace(/[^\d+]/g, "")}`) : "";
  const timeStr = alert.createdAt ? formatDate(alert.createdAt, getLanguageMeta().locale, { timeStyle: "short", dateStyle: "short" }) : "Just now";

  overlay.innerHTML = `
    <div class="caregiver-emergency-card">
      <div class="emergency-badge-header">
        <span>🚨</span>
        <span>URGENT CAREGIVER ALERT</span>
      </div>
      <h2 id="emergency-alert-title">${escapeHtml(alert.type === "lost" ? "Patient Is Lost" : (alert.type === "outside-zone" ? "Safety Zone Breach" : "Emergency Assistance Needed"))}</h2>
      <div class="emergency-patient-name">Patient: <strong>${escapeHtml(alert.patientName || "Patient")}</strong></div>
      <div class="emergency-message-box">
        <p><strong>Message:</strong> ${escapeHtml(alert.message || "Immediate assistance requested.")}</p>
        <p style="margin-top:0.4rem;font-size:0.9rem;color:#6b7280"><small>Received at: ${escapeHtml(timeStr)}</small></p>
      </div>
      ${mapsUrl ? `
        <div class="emergency-location-row">
          <a class="button button-primary" href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener noreferrer" style="width:100%;font-size:1.05rem">
            📍 Open Live GPS Location in Google Maps
          </a>
        </div>
      ` : ""}
      <div class="emergency-actions-stack">
        <button class="button-acknowledge" type="button" id="emergency-dismiss-btn">
          ✅ Acknowledge & Stop Alarm
        </button>
        ${contactTel ? `
          <a class="button button-secondary" href="${escapeHtml(contactTel)}" style="width:100%">
            📞 Call Emergency Contact (${escapeHtml(contact.name || contact.phone)})
          </a>
        ` : ""}
      </div>
    </div>
  `;

  document.body.append(overlay);

  const dismissBtn = overlay.querySelector("#emergency-dismiss-btn");
  dismissBtn?.addEventListener("click", () => {
    alarms.stopSound();
    sync.acknowledgeAlert(alert.id).catch(() => { });
    overlay.remove();
  }, { once: true });
}

/**
 * For the patient role: ensures the alarm ticker and audio gesture unlocks are
 * ready so medicines, routines, and appointments always sound when due.
 */
async function setupPatientNotifications() {
  if (store.data.profile.role !== "patient") return;

  // Always enable the alarm setting and start the ticker — regardless of AudioContext.
  // Sound will work after the first user interaction (browser requirement).
  if (!store.data.settings.alarmsEnabled) {
    store.update((data) => { data.settings.alarmsEnabled = true; });
  }
  if (!alarms.timer) {
    alarms.start();
  }

  // Silently attempt to unlock audio now so the first alarm rings without
  // needing a second tap. This fails safely if no interaction has happened yet.
  alarms.unlock().catch(() => {
    // AudioContext requires a user gesture — will be unlocked on first click.
    const unlockOnce = () => {
      alarms.unlock().catch(() => { });
      document.removeEventListener("click", unlockOnce, true);
    };
    document.addEventListener("click", unlockOnce, { once: true, capture: true });
  });
}

init().catch((error) => {
  console.error("MemoCare initialization failed:", error);
  finishAppLoading();
  toast("MemoCare could not finish loading. Your saved data is unchanged.", { type: "error", duration: 9000 });
});
