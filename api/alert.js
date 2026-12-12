import * as webpushModule from "web-push";

const webpush = webpushModule.default || webpushModule;

function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

const ALLOWED_PUSH_HOSTS = new Set([
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
  "android.googleapis.com",
]);

function isAllowedPushHost(hostname = "") {
  const host = String(hostname).toLowerCase();
  if (ALLOWED_PUSH_HOSTS.has(host)) return true;
  return host.endsWith(".push.apple.com") || host.endsWith(".notify.windows.com");
}

function isValidSubscription(sub) {
  if (!sub || typeof sub.endpoint !== "string" || !sub.keys || typeof sub.keys.p256dh !== "string" || typeof sub.keys.auth !== "string") {
    return false;
  }
  try {
    const parsed = new URL(sub.endpoint);
    return parsed.protocol === "https:" && isAllowedPushHost(parsed.hostname);
  } catch {
    return false;
  }
}

export default async function handler(req, res) {
  setCors(res);

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  const publicKey = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = (process.env.VAPID_SUBJECT || "mailto:alerts@memocare.app").trim();
  const configured = Boolean(publicKey && privateKey);

  if (req.method === "GET") {
    res.status(200).json({ configured, publicKey: configured ? publicKey : "" });
    return;
  }

  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed." });
    return;
  }

  if (!configured) {
    res.status(503).json({
      error: "Web Push is not configured yet. Add VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in Vercel Environment Variables."
    });
    return;
  }

  let body = {};
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  } catch {
    res.status(400).json({ error: "Invalid JSON request body." });
    return;
  }
  const subscriptions = Array.isArray(body.subscriptions)
    ? body.subscriptions.filter(isValidSubscription).slice(0, 10)
    : [];
  if (!subscriptions.length) {
    res.status(400).json({ error: "No caregiver push subscriptions were provided." });
    return;
  }

  const eventType = String(body.event || "emergency");
  const patientName = String(body.patientName || "MemoCare patient").slice(0, 120);
  const message = String(body.message || `${patientName} sent a MemoCare alert.`).slice(0, 400);
  const urgent = ["emergency", "lost", "outside-zone", "help"].includes(eventType);
  const mapsUrl = typeof body.mapsUrl === "string" && /^https:\/\//i.test(body.mapsUrl)
    ? body.mapsUrl
    : (body.location && Number.isFinite(Number(body.location.lat)) && Number.isFinite(Number(body.location.lng))
      ? `https://www.google.com/maps?q=${Number(body.location.lat)},${Number(body.location.lng)}`
      : "");

  const pushPayload = JSON.stringify({
    title: urgent ? `🚨 Urgent: ${patientName}` : `MemoCare: ${patientName}`,
    body: message,
    event: eventType,
    urgent,
    tag: `memocare-${eventType}`,
    url: "./index.html#caregiver",
    mapsUrl
  });

  webpush.setVapidDetails(subject, publicKey, privateKey);

  let sent = 0;
  const expiredEndpoints = [];
  const errors = [];

  await Promise.all(subscriptions.map(async (sub) => {
    try {
      await webpush.sendNotification(sub, pushPayload, { urgency: urgent ? "high" : "normal" });
      sent += 1;
    } catch (err) {
      if (err?.statusCode === 404 || err?.statusCode === 410) {
        expiredEndpoints.push(sub.endpoint);
      } else {
        errors.push(err?.message || "Push delivery failed");
      }
    }
  }));

  if (sent === 0) {
    res.status(502).json({
      error: errors[0] || "Could not deliver push notification to registered caregiver devices.",
      expiredEndpoints
    });
    return;
  }

  res.status(200).json({ ok: true, sent, expiredEndpoints });
}
