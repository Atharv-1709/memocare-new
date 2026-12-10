import { escapeHtml, uid } from "./utils.js";

export function toast(message, options = {}) {
  const { type = "info", actionLabel = "", onAction = null, duration = 4500 } = options;
  const region = document.getElementById("toast-region");
  if (!region) return;
  const text = String(message ?? "");
  for (const existing of [...region.children]) {
    if (existing.dataset.message === text && existing.dataset.type === type) {
      existing.remove();
    }
  }
  const id = uid("toast");
  const element = document.createElement("div");
  element.className = "toast";
  element.dataset.type = type;
  element.dataset.message = text;
  element.id = id;
  element.setAttribute("role", type === "error" ? "alert" : "status");
  element.innerHTML = `
    <span>${escapeHtml(text)}</span>
    ${actionLabel ? `<button class="button button-small button-secondary" type="button">${escapeHtml(actionLabel)}</button>` : ""}
  `;
  region.append(element);
  const remove = () => element.remove();
  if (actionLabel) {
    element.querySelector("button")?.addEventListener("click", () => {
      onAction?.();
      remove();
    }, { once: true });
  }
  setTimeout(remove, duration);
}

export async function requestNotificationPermission() {
  if (!("Notification" in window)) {
    return { state: "unsupported", message: "Browser notifications are not supported." };
  }
  if (Notification.permission === "granted") return { state: "granted" };
  if (Notification.permission === "denied") return { state: "denied", message: "Notifications are blocked in browser settings." };
  const result = await Notification.requestPermission();
  return { state: result };
}

export async function showLocalNotification(title, options = {}) {
  if (!("Notification" in window) || Notification.permission !== "granted") return false;
  const payload = {
    icon: "./icons/icon-192.png",
    badge: "./icons/icon-192.png",
    vibrate: [400, 150, 400, 150, 400],
    ...options
  };

  try {
    if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
      const registration = await navigator.serviceWorker.ready;
      if (registration?.showNotification) {
        await registration.showNotification(title, payload);
        return true;
      }
    }
  } catch {
    // Fall back to window Notification
  }

  try {
    const notif = new Notification(title, payload);
    notif.onclick = () => {
      window.focus?.();
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}

export function isIosNonStandalone() {
  if (typeof navigator === "undefined" || typeof window === "undefined") return false;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
  return ios && !standalone;
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    output[i] = rawData.charCodeAt(i);
  }
  return output;
}

export async function registerWebPush({ endpoint = "./api/alert" } = {}) {
  if (isIosNonStandalone()) {
    return {
      status: "ios-safari-tab",
      message: "On iPhone, tap Share → Add to Home Screen first, then open MemoCare from the Home Screen icon to enable Lock Screen alerts."
    };
  }
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    return { status: "unsupported", message: "Web Push is not supported in this browser." };
  }
  const perm = await requestNotificationPermission();
  if (perm.state !== "granted") {
    return { status: perm.state, message: perm.message || "Notification permission is required." };
  }

  let serverInfo;
  try {
    const response = await fetch(endpoint, { method: "GET", credentials: "omit" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    serverInfo = await response.json();
  } catch {
    return {
      status: "no-backend",
      message: "Push endpoint (/api/alert) is not reachable on this host yet. Deploy to Vercel to activate iPhone Lock Screen push."
    };
  }

  if (!serverInfo?.configured || !serverInfo?.publicKey) {
    return {
      status: "unconfigured",
      message: "Vercel Web Push is missing VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY environment variables."
    };
  }

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(serverInfo.publicKey)
    });
  }

  return { status: "subscribed", subscription: subscription.toJSON() };
}
