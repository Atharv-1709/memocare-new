/**
 * MemoCare Sync — Firebase Firestore real-time caregiver ↔ patient link
 *
 * Room structure in Firestore:  careRooms/{roomId}
 * {
 *   roomId, createdAt, patientName, caregiverName,
 *   medications: [...],
 *   doseHistory: [...],
 *   appointments: [...],
 *   reminders: [...],
 *   lastUpdatedBy: "caregiver" | "patient",
 *   lastUpdatedAt: ISO string
 * }
 */

import { firebaseConfig } from "../config/auth-config.js";
import { store, validateData } from "./storage.js";
import { toast } from "./notifications.js";

const FIRESTORE_VERSION = "10.14.1";
const FIRESTORE_URL = `https://www.gstatic.com/firebasejs/${FIRESTORE_VERSION}/firebase-firestore.js`;
const APP_URL = `https://www.gstatic.com/firebasejs/${FIRESTORE_VERSION}/firebase-app.js`;

const SYNCED_FIELDS = ["medications", "doseHistory", "appointments", "reminders", "safePlaces", "voicePrompts", "mealLogs", "softSignals", "checkIns", "emergencyEvents", "caregiverPushSubscriptions"];

function generateRoomId() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 chars (divides 256 evenly)
  if (globalThis.crypto?.getRandomValues) {
    const bytes = new Uint8Array(6);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => chars[b % chars.length]).join("");
  }
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
}

class SyncService extends EventTarget {
  constructor() {
    super();
    this.db = null;
    this.api = null;
    this.roomId = null;
    this.unsubscribe = null;
    this.alertsUnsubscribe = null;
    this._seenAlertIds = new Set();
    this.status = "idle"; // idle | connecting | connected | error | no-config
    this.peerLinked = false;
    this._remoteUpdateCallback = null;
    this._ignoreNextSnapshot = false;
  }

  get configured() {
    return Boolean(firebaseConfig);
  }

  get roomActive() {
    return this.status === "connected" && Boolean(this.roomId);
  }

  get linked() {
    return this.roomActive && this.peerLinked;
  }

  async _init() {
    if (this.db) return true;
    if (!firebaseConfig) {
      this.status = "no-config";
      return false;
    }
    try {
      const [{ initializeApp, getApps }, firestoreApi] = await Promise.all([
        import(APP_URL),
        import(FIRESTORE_URL)
      ]);
      // Reuse existing app if already initialized (e.g. by auth.js)
      const existingApps = getApps();
      const app = existingApps.length ? existingApps[0] : initializeApp(firebaseConfig);
      this.api = firestoreApi;
      this.db = firestoreApi.getFirestore(app);
      return true;
    } catch (err) {
      console.error("MemoCare Sync init failed:", err);
      this.status = "error";
      return false;
    }
  }

  /**
   * Create a brand new room (called by the patient or initial caregiver).
   * Returns the room ID.
   */
  async createRoom() {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      throw new Error("This information is not available offline yet.");
    }
    const ready = await this._init();
    if (!ready) throw new Error("Firebase is not configured. Add your Firebase config to config/auth-config.js.");

    const roomId = generateRoomId();
    const ref = this.api.doc(this.db, "careRooms", roomId);
    const role = store.data.profile.role;
    const patientName = store.data.profile.patientName || (role === "patient" ? store.data.profile.name : "");
    const caregiverName = store.data.profile.caregiverName || (role === "caregiver" ? store.data.profile.name : "");
    await this.api.setDoc(ref, {
      roomId,
      createdAt: new Date().toISOString(),
      patientName: role === "patient" ? (patientName || "Patient") : "",
      caregiverName: role === "caregiver" ? (caregiverName || "Caregiver") : "",
      patientConnected: role === "patient",
      caregiverConnected: role === "caregiver",
      medications: store.data.medications,
      doseHistory: store.data.doseHistory.slice(-100),
      appointments: store.data.appointments,
      reminders: store.data.reminders,
      safePlaces: store.data.safePlaces,
      voicePrompts: store.data.voicePrompts,
      mealLogs: store.data.mealLogs.slice(-60),
      softSignals: store.data.softSignals.slice(-30),
      checkIns: store.data.checkIns.slice(-50),
      emergencyEvents: store.data.emergencyEvents.slice(-50),
      pendingCheckIn: store.data.pendingCheckIn || null,
      caregiverPushSubscriptions: store.data.caregiverPushSubscriptions || [],
      eveningCalm: store.data.settings.eveningCalm,
      caregiverAlerts: store.data.settings.caregiverAlerts,
      lastUpdatedBy: role,
      lastUpdatedAt: new Date().toISOString()
    });

    this.peerLinked = false;
    store.update((data) => { data.profile.linkedRoomId = roomId; });
    await this._subscribe(roomId);
    return roomId;
  }

  /**
   * Join an existing room with a known room ID.
   */
  async joinRoom(roomId) {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      throw new Error("This information is not available offline yet.");
    }
    const clean = String(roomId).trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (clean.length !== 6) throw new Error("This account could not be linked. Check the invite and try again.");

    const ready = await this._init();
    if (!ready) throw new Error("Firebase is not configured. Add your Firebase config to config/auth-config.js.");

    const ref = this.api.doc(this.db, "careRooms", clean);
    const snap = await this.api.getDoc(ref);
    if (!snap.exists()) throw new Error("This account could not be linked. Check the invite and try again.");

    // Update name and connection state for this role
    const role = store.data.profile.role;
    const myName = (role === "caregiver" ? store.data.profile.caregiverName : store.data.profile.patientName) || store.data.profile.name || role;
    const roomData = snap.data();
    const otherRole = role === "caregiver" ? "patient" : "caregiver";
    const otherAlreadyPresent = Boolean(roomData[`${otherRole}Connected`] || roomData[`${otherRole}Name`]);

    await this.api.updateDoc(ref, {
      [`${role}Name`]: myName,
      [`${role}Connected`]: true,
      lastUpdatedBy: role,
      lastUpdatedAt: new Date().toISOString()
    });

    this.peerLinked = otherAlreadyPresent;
    store.update((data) => { data.profile.linkedRoomId = clean; });
    await this._subscribe(clean);

    // Pull existing data from room into local store
    this._applyRemoteData(roomData);
    if (role === "caregiver" && (store.data.caregiverPushSubscriptions || []).length > 0) {
      await this.push();
    }
    return clean;
  }

  /**
   * Reconnect to a previously linked room (called on app start).
   */
  async reconnect() {
    const roomId = store.data.profile.linkedRoomId;
    if (!roomId) return;
    const ready = await this._init();
    if (!ready) return;
    await this._subscribe(roomId);
  }

  async _subscribe(roomId) {
    // Tear down existing subscription
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    this.roomId = roomId;
    this.status = "connecting";
    this._emit();

    const ref = this.api.doc(this.db, "careRooms", roomId);
    let initialSnapshot = true;
    this.unsubscribe = this.api.onSnapshot(ref, (snap) => {
      if (!snap.exists()) return;
      if (this._ignoreNextSnapshot) {
        this._ignoreNextSnapshot = false;
        initialSnapshot = false;
        return;
      }
      const data = snap.data();
      const myRole = store.data.profile.role;
      const otherRole = myRole === "caregiver" ? "patient" : "caregiver";
      const bothConnected = Boolean(
        (data.patientConnected && data.caregiverConnected) ||
        (data.patientName && data.caregiverName) ||
        data[`${otherRole}Connected`]
      );
      const justLinked = bothConnected && !this.peerLinked;
      this.peerLinked = bothConnected;

      // Apply remote data when updated by the other role, OR on initial snapshot
      // so refreshing restores any check-ins / emergency events / doses saved in the room.
      if (initialSnapshot || (data.lastUpdatedBy && data.lastUpdatedBy !== myRole)) {
        this._applyRemoteData(data);
        if (!initialSnapshot) {
          if (justLinked) {
            toast(`🔗 ${otherRole === "caregiver" ? "Caregiver" : "Patient"} joined room ${roomId}! You are now linked.`, { type: "success", duration: 6000 });
          } else {
            toast(`📲 Medication list updated by your ${data.lastUpdatedBy === "caregiver" ? "caregiver" : "patient"}.`, { type: "info", duration: 5000 });
          }
        }
        this.dispatchEvent(new CustomEvent("remote-update", { detail: data }));
      } else {
        if (Array.isArray(data.caregiverPushSubscriptions) && data.caregiverPushSubscriptions.length) {
          this._mergePushSubscriptions(data.caregiverPushSubscriptions);
        }
        if (justLinked) {
          this.dispatchEvent(new CustomEvent("remote-update", { detail: data }));
        }
      }
      initialSnapshot = false;
      this.status = "connected";
      this._emit();
    }, (err) => {
      console.error("MemoCare Sync snapshot error:", err);
      this.status = "error";
      this._emit();
    });

    // Also subscribe to alerts subcollection in this room
    this._subscribeAlerts(roomId);

    this.status = "connected";
    this._emit();
  }

  _subscribeAlerts(roomId) {
    if (this.alertsUnsubscribe) {
      this.alertsUnsubscribe();
      this.alertsUnsubscribe = null;
    }

    try {
      const alertsCol = this.api.collection(this.db, "careRooms", roomId, "alerts");
      this.alertsUnsubscribe = this.api.onSnapshot(alertsCol, (snapshot) => {
        snapshot.docChanges().forEach((change) => {
          if (change.type === "added" || change.type === "modified") {
            const data = change.doc.data();
            const alertId = change.doc.id;
            if (!data.acknowledged && !this._seenAlertIds.has(alertId)) {
              this._seenAlertIds.add(alertId);
              // Only danger/help events take over the caregiver screen. Routine
              // medication and check-in updates use a normal notification.
              const alert = { id: alertId, ...data };
              const urgentTypes = new Set(["emergency", "lost", "outside-zone", "help"]);
              this.dispatchEvent(new CustomEvent(urgentTypes.has(data.type) ? "caregiver-alert" : "caregiver-update", { detail: alert }));
            }
          }
        });
      }, (err) => {
        console.warn("Alerts listener error:", err);
      });
    } catch (err) {
      console.warn("Could not subscribe to alerts subcollection:", err);
    }
  }

  /**
   * Send an emergency alert to Firestore careRooms/{roomId}/alerts
   */
  async sendAlert(alertData) {
    const ready = await this._init();
    const roomId = this.roomId || store.data.profile.linkedRoomId;
    if (!ready || !roomId) {
      throw new Error("Cannot send alert: Firebase room is not linked.");
    }

    const patientName = alertData.patientName || store.data.profile.patientName || (store.data.profile.role === "patient" ? store.data.profile.name : "") || "Patient";
    const loc = alertData.location;
    const mapsUrl = loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)
      ? `https://www.google.com/maps?q=${loc.lat},${loc.lng}`
      : "";

    const payload = {
      type: alertData.type || "emergency",
      patientName,
      message: alertData.message || `EMERGENCY: ${patientName} needs help!`,
      location: loc ? { lat: loc.lat, lng: loc.lng, accuracy: loc.accuracy || null } : null,
      mapsUrl,
      createdAt: new Date().toISOString(),
      acknowledged: false,
      acknowledgedAt: null
    };

    const alertsCol = this.api.collection(this.db, "careRooms", roomId, "alerts");
    const docRef = await this.api.addDoc(alertsCol, payload);
    return docRef.id;
  }

  /**
   * Mark an emergency alert as acknowledged in Firestore
   */
  async acknowledgeAlert(alertId) {
    const ready = await this._init();
    const roomId = this.roomId || store.data.profile.linkedRoomId;
    if (!ready || !roomId || !alertId) return;

    try {
      const alertRef = this.api.doc(this.db, "careRooms", roomId, "alerts", alertId);
      await this.api.updateDoc(alertRef, {
        acknowledged: true,
        acknowledgedAt: new Date().toISOString()
      });
    } catch (err) {
      console.error("Failed to acknowledge alert:", err);
    }
  }

  _mergePushSubscriptions(remoteSubs = []) {
    if (!Array.isArray(remoteSubs)) return;
    const byEndpoint = new Map();
    for (const sub of [...(store.data.caregiverPushSubscriptions || []), ...remoteSubs]) {
      if (sub?.endpoint) byEndpoint.set(sub.endpoint, sub);
    }
    const merged = [...byEndpoint.values()].slice(-10);
    if (merged.length !== (store.data.caregiverPushSubscriptions || []).length) {
      store.update((data) => {
        data.caregiverPushSubscriptions = merged;
      });
    }
  }

  _applyRemoteData(roomData) {
    if (!roomData || typeof roomData !== "object") return;
    store.update((data) => {
      const sanitized = validateData({
        ...data,
        ...Object.fromEntries(SYNCED_FIELDS.filter((f) => Array.isArray(roomData[f])).map((f) => [f, roomData[f]])),
        profile: {
          ...data.profile,
          patientName: typeof roomData.patientName === "string" ? roomData.patientName : data.profile.patientName,
          caregiverName: typeof roomData.caregiverName === "string" ? roomData.caregiverName : data.profile.caregiverName
        },
        settings: {
          ...data.settings,
          regionEmergencyNumber: typeof roomData.regionalEmergency?.regionEmergencyNumber === "string"
            ? roomData.regionalEmergency.regionEmergencyNumber
            : data.settings.regionEmergencyNumber,
          ambulanceNumber: typeof roomData.regionalEmergency?.ambulanceNumber === "string"
            ? roomData.regionalEmergency.ambulanceNumber
            : data.settings.ambulanceNumber,
          policeNumber: typeof roomData.regionalEmergency?.policeNumber === "string"
            ? roomData.regionalEmergency.policeNumber
            : data.settings.policeNumber,
          eveningCalm: roomData.eveningCalm && typeof roomData.eveningCalm === "object"
            ? { ...data.settings.eveningCalm, ...roomData.eveningCalm }
            : data.settings.eveningCalm,
          caregiverAlerts: roomData.caregiverAlerts && typeof roomData.caregiverAlerts === "object"
            ? { ...data.settings.caregiverAlerts, ...roomData.caregiverAlerts }
            : data.settings.caregiverAlerts
        },
        pendingCheckIn: "pendingCheckIn" in roomData ? (roomData.pendingCheckIn || null) : data.pendingCheckIn
      }).data;

      for (const field of SYNCED_FIELDS) {
        if (field === "caregiverPushSubscriptions") continue;
        if (Array.isArray(roomData[field])) {
          data[field] = sanitized[field];
        }
      }
      if (Array.isArray(roomData.caregiverPushSubscriptions)) {
        const byEndpoint = new Map();
        for (const sub of [...(data.caregiverPushSubscriptions || []), ...sanitized.caregiverPushSubscriptions]) {
          if (sub?.endpoint) byEndpoint.set(sub.endpoint, sub);
        }
        data.caregiverPushSubscriptions = [...byEndpoint.values()].slice(-10);
      }
      data.profile.patientName = sanitized.profile.patientName;
      data.profile.caregiverName = sanitized.profile.caregiverName;
      data.settings.regionEmergencyNumber = sanitized.settings.regionEmergencyNumber;
      data.settings.ambulanceNumber = sanitized.settings.ambulanceNumber;
      data.settings.policeNumber = sanitized.settings.policeNumber;
      data.settings.eveningCalm = sanitized.settings.eveningCalm;
      data.settings.caregiverAlerts = sanitized.settings.caregiverAlerts;
      if ("pendingCheckIn" in roomData) {
        data.pendingCheckIn = sanitized.pendingCheckIn;
      }
    });
  }

  /**
   * Push synced data to Firestore. Called after local mutations.
   */
  async push() {
    if (!this.roomActive || !this.db) return;
    const role = store.data.profile.role;
    const myName = (role === "caregiver" ? store.data.profile.caregiverName : store.data.profile.patientName) || store.data.profile.name || role;
    const ref = this.api.doc(this.db, "careRooms", this.roomId);
    this._ignoreNextSnapshot = true;
    try {
      const payload = {
        medications: store.data.medications,
        doseHistory: store.data.doseHistory.slice(-100),
        appointments: store.data.appointments,
        reminders: store.data.reminders,
        safePlaces: store.data.safePlaces,
        voicePrompts: store.data.voicePrompts,
        mealLogs: store.data.mealLogs.slice(-60),
        softSignals: store.data.softSignals.slice(-30),
        checkIns: store.data.checkIns.slice(-50),
        emergencyEvents: store.data.emergencyEvents.slice(-50),
        pendingCheckIn: store.data.pendingCheckIn || null,
        regionalEmergency: {
          regionEmergencyNumber: store.data.settings.regionEmergencyNumber || "",
          ambulanceNumber: store.data.settings.ambulanceNumber || "",
          policeNumber: store.data.settings.policeNumber || ""
        },
        eveningCalm: store.data.settings.eveningCalm,
        caregiverAlerts: store.data.settings.caregiverAlerts,
        lastUpdatedBy: role,
        lastUpdatedAt: new Date().toISOString(),
        [`${role}Name`]: myName
      };
      if (role === "caregiver") {
        payload.caregiverPushSubscriptions = store.data.caregiverPushSubscriptions || [];
      }
      await this.api.updateDoc(ref, payload);
    } catch (err) {
      this._ignoreNextSnapshot = false;
      console.error("MemoCare Sync push failed:", err);
    }
  }

  /**
   * Leave the linked room (stops syncing but keeps local data).
   */
  leave() {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    if (this.alertsUnsubscribe) {
      this.alertsUnsubscribe();
      this.alertsUnsubscribe = null;
    }
    this._seenAlertIds.clear();
    this.roomId = null;
    this.peerLinked = false;
    this.status = "idle";
    store.update((data) => { data.profile.linkedRoomId = ""; });
    this._emit();
  }

  _emit() {
    this.dispatchEvent(new CustomEvent("status-change", { detail: { status: this.status, roomId: this.roomId, linked: this.linked } }));
  }

  statusLabel() {
    if (this.status === "connected" && !this.peerLinked) {
      return store.data.profile.role === "patient" ? "Waiting for caregiver…" : "Waiting for patient…";
    }
    const labels = {
      idle: "Not linked",
      connecting: "Connecting…",
      connected: "Linked · Live",
      error: "Sync error",
      "no-config": "Firebase not configured"
    };
    return labels[this.status] ?? this.status;
  }
}

export const sync = new SyncService();
