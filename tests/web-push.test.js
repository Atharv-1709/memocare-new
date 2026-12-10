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
const { deliverCaregiverAlert } = await import("../js/alerts.js");
const { default: alertHandler } = await import("../api/alert.js");

function mockRes() {
  const out = { statusCode: 200, headers: {}, body: null };
  return {
    out,
    setHeader(k, v) { out.headers[k] = v; },
    status(code) {
      out.statusCode = code;
      return {
        end() {},
        json(data) { out.body = data; }
      };
    }
  };
}

test("schema validates caregiverPushSubscriptions safely", () => {
  const { data } = validateData({
    schemaVersion: SCHEMA_VERSION,
    caregiverPushSubscriptions: [
      { endpoint: "https://web.push.apple.com/Q123", keys: { p256dh: "abc", auth: "xyz" } },
      { endpoint: "http://insecure.example/1", keys: { p256dh: "abc", auth: "xyz" } },
      { endpoint: "https://fcm.googleapis.com/fcm/send/1", keys: { p256dh: "", auth: "xyz" } }
    ]
  });
  assert.equal(data.caregiverPushSubscriptions.length, 1);
  assert.equal(data.caregiverPushSubscriptions[0].endpoint, "https://web.push.apple.com/Q123");
});

test("Vercel api/alert.js GET reports configuration state safely", async () => {
  const prevPub = process.env.VAPID_PUBLIC_KEY;
  const prevPriv = process.env.VAPID_PRIVATE_KEY;
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;

  const r1 = mockRes();
  await alertHandler({ method: "GET" }, r1);
  assert.equal(r1.out.statusCode, 200);
  assert.deepEqual(r1.out.body, { configured: false, publicKey: "" });

  process.env.VAPID_PUBLIC_KEY = "test-public-key";
  process.env.VAPID_PRIVATE_KEY = "test-private-key";
  const r2 = mockRes();
  await alertHandler({ method: "GET" }, r2);
  assert.equal(r2.out.statusCode, 200);
  assert.deepEqual(r2.out.body, { configured: true, publicKey: "test-public-key" });

  const r3 = mockRes();
  await alertHandler({ method: "POST", body: { event: "emergency", subscriptions: [] } }, r3);
  assert.equal(r3.out.statusCode, 400);

  if (prevPub === undefined) delete process.env.VAPID_PUBLIC_KEY; else process.env.VAPID_PUBLIC_KEY = prevPub;
  if (prevPriv === undefined) delete process.env.VAPID_PRIVATE_KEY; else process.env.VAPID_PRIVATE_KEY = prevPriv;
});

test("deliverCaregiverAlert sends push subscription payload to endpoint", async () => {
  store.reset();
  store.update((d) => {
    d.profile.patientName = "Amma";
    d.settings.caregiverAlertEndpoint = "https://memocare.vercel.app/api/alert";
    d.caregiverPushSubscriptions.push({
      endpoint: "https://web.push.apple.com/Q999",
      keys: { p256dh: "pub", auth: "sec" }
    });
  });

  const origFetch = globalThis.fetch;
  let captured = null;
  globalThis.fetch = async (url, init) => {
    captured = { url, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ ok: true, sent: 1, expiredEndpoints: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };

  try {
    const res = await deliverCaregiverAlert("emergency", { lat: 28.6139, lng: 77.209 });
    assert.equal(res.status, "delivered");
    assert.equal(res.channel, "endpoint");
    assert.equal(captured.url, "https://memocare.vercel.app/api/alert");
    assert.equal(captured.body.subscriptions.length, 1);
    assert.match(captured.body.mapsUrl, /^https:\/\/www\.google\.com\/maps\?q=28\.6139,77\.209/);
  } finally {
    globalThis.fetch = origFetch;
  }
});
