/**
 * Automatic WeGoVroom Mobile App -> HQ Analytics Sync
 * --------------------------------------------------
 * Reads aggregated ride/user/driver metrics (read-only) from the mobile app
 * Firebase project (wegovroom-e77c2) and writes today's snapshot into HQ
 * Firestore (`appAnalyticsSnapshots/{YYYY-MM-DD}`).
 *
 * Setup (one-time, both JSON keys are gitignored):
 *   1. Download HQ service account (wgvapi-c0366) -> ./serviceAccountKey.json
 *   2. Download Mobile App service account (wegovroom-e77c2) -> ./mobileServiceAccountKey.json
 *   3. Run once:   npm run sync:analytics
 *   4. Auto-loop:  node scripts/sync-mobile-analytics.mjs --watch 300
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

async function loadFirebaseAdmin() {
  try {
    return {
      app: await import("firebase-admin/app"),
      firestore: await import("firebase-admin/firestore"),
    };
  } catch {
    const fnBase = resolve(process.cwd(), "functions", "node_modules", "firebase-admin", "lib", "esm");
    const appPath = resolve(fnBase, "app", "index.js");
    const fsPath = resolve(fnBase, "firestore", "index.js");
    if (existsSync(appPath) && existsSync(fsPath)) {
      return {
        app: await import(pathToFileURL(appPath).href),
        firestore: await import(pathToFileURL(fsPath).href),
      };
    }
    throw new Error(
      'Missing "firebase-admin". Run `npm install --no-save firebase-admin` or `cd functions && npm install`.'
    );
  }
}

function findKeyFile(preferredName, projectHint) {
  const explicit = resolve(process.cwd(), preferredName);
  if (existsSync(explicit)) return explicit;

  const files = readdirSync(process.cwd()).filter(
    (f) => f.endsWith(".json") && (f.includes("firebase-adminsdk") || f.toLowerCase().includes("serviceaccount"))
  );
  for (const f of files) {
    try {
      const parsed = JSON.parse(readFileSync(resolve(process.cwd(), f), "utf-8"));
      if (projectHint && parsed.project_id && String(parsed.project_id).includes(projectHint)) {
        return resolve(process.cwd(), f);
      }
    } catch {
      // ignore non-JSON or unreadable files
    }
  }
  return null;
}

function toMillis(val) {
  if (!val) return null;
  if (typeof val?.toMillis === "function") return val.toMillis();
  if (typeof val?.toDate === "function") return val.toDate().getTime();
  if (typeof val === "number") return val;
  if (typeof val === "string") {
    const ms = Date.parse(val);
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

function extractActivityMs(data) {
  return (
    toMillis(data.lastActiveAt) ??
    toMillis(data.lastLoginAt) ??
    toMillis(data.updatedAt) ??
    toMillis(data.createdAt) ??
    toMillis(data.timestamp)
  );
}

function loadCredential(envJsonName, envPathName, preferredName, projectHint) {
  const inlineJson = process.env[envJsonName];
  if (inlineJson && inlineJson.trim()) {
    return JSON.parse(inlineJson);
  }
  const keyPath = process.env[envPathName] || findKeyFile(preferredName, projectHint);
  if (!keyPath) return null;
  return JSON.parse(readFileSync(keyPath, "utf-8"));
}

const hqCred = loadCredential("HQ_SERVICE_ACCOUNT_JSON", "HQ_SERVICE_ACCOUNT", "serviceAccountKey.json", "wgvapi");
const mobileCred = loadCredential(
  "MOBILE_SERVICE_ACCOUNT_JSON",
  "MOBILE_SERVICE_ACCOUNT",
  "mobileServiceAccountKey.json",
  "wegovroom"
);

if (!hqCred || !mobileCred) {
  console.error("Missing required Firebase Service Account credentials:");
  if (!hqCred) console.error("  - HQ (wgvapi-c0366): ./serviceAccountKey.json or HQ_SERVICE_ACCOUNT_JSON");
  if (!mobileCred) console.error("  - Mobile App (wegovroom-e77c2): ./mobileServiceAccountKey.json or MOBILE_SERVICE_ACCOUNT_JSON");
  process.exit(1);
}

const { app: adminAppMod, firestore: adminFsMod } = await loadFirebaseAdmin();
const { initializeApp, cert } = adminAppMod;
const { getFirestore, FieldValue } = adminFsMod;

const hqApp = initializeApp({ credential: cert(hqCred) }, "hq-target");
const mobileApp = initializeApp({ credential: cert(mobileCred) }, "mobile-source");

const hqDb = getFirestore(hqApp);
const mobileDb = getFirestore(mobileApp);

async function runSyncOnce() {
  const cfgSnap = await hqDb.collection("settings").doc("appAnalytics").get();
  const cfg = cfgSnap.exists ? cfgSnap.data() : {};

  const existingCols = (await mobileDb.listCollections()).map((c) => c.id);
  console.log(`[${mobileCred.project_id}] Discovered collections:`, existingCols.join(", ") || "(none)");

  const pickCol = (configured, fallbacks) => {
    if (configured && existingCols.includes(configured)) return configured;
    return fallbacks.find((c) => existingCols.includes(c)) || configured || fallbacks[0];
  };

  const tripsCol = pickCol(cfg?.tripsCollection, ["trips", "rides", "bookings", "rideRequests", "orders"]);
  const usersCol = pickCol(cfg?.usersCollection, ["users", "passengers", "riders", "customers"]);
  const driversCol = pickCol(cfg?.driversCollection, ["drivers", "captains", "partners"]);

  const [tripsSnap, usersSnap, driversSnap] = await Promise.all([
    existingCols.includes(tripsCol) ? mobileDb.collection(tripsCol).get() : Promise.resolve(null),
    existingCols.includes(usersCol) ? mobileDb.collection(usersCol).get() : Promise.resolve(null),
    existingCols.includes(driversCol) ? mobileDb.collection(driversCol).get() : Promise.resolve(null),
  ]);

  const now = Date.now();
  const dayAgo = now - 24 * 60 * 60 * 1000;
  const monthAgo = now - 30 * 24 * 60 * 60 * 1000;

  let totalTrips = 0;
  let completedTrips = 0;
  let cancelledTrips = 0;
  const dailyTripUsers = new Set();
  const monthlyTripUsers = new Set();

  if (tripsSnap) {
    totalTrips = tripsSnap.size;
    tripsSnap.forEach((docSnap) => {
      const data = docSnap.data();
      const status = String(data.status ?? "").toLowerCase();
      if (
        data.completed === true ||
        Boolean(data.completedAt) ||
        status.includes("complete") ||
        status === "ended" ||
        status === "done"
      ) {
        completedTrips += 1;
      } else if (status.includes("cancel") || data.cancelled === true) {
        cancelledTrips += 1;
      }
      const ms = extractActivityMs(data) ?? toMillis(data.dateTime);
      const actor = data.ownerId || data.userId || data.passengerId || data.riderId || data.customerId || docSnap.id;
      if (ms && ms >= dayAgo) dailyTripUsers.add(String(actor));
      if (ms && ms >= monthAgo) monthlyTripUsers.add(String(actor));
    });
  }

  let activeRiders = 0;
  const dailyActiveUsers = new Set(dailyTripUsers);
  const monthlyActiveUsers = new Set(monthlyTripUsers);

  if (usersSnap) {
    activeRiders = usersSnap.size;
    usersSnap.forEach((docSnap) => {
      const ms = extractActivityMs(docSnap.data());
      if (ms && ms >= dayAgo) dailyActiveUsers.add(docSnap.id);
      if (ms && ms >= monthAgo) monthlyActiveUsers.add(docSnap.id);
    });
  }

  const activeDrivers = driversSnap ? driversSnap.size : 0;
  const dau = dailyActiveUsers.size;
  const mau = Math.max(monthlyActiveUsers.size, dau);

  const todayIso = new Date().toISOString().slice(0, 10);
  const targetRef = hqDb.collection("appAnalyticsSnapshots").doc(todayIso);
  const existingDoc = await targetRef.get();
  const existingData = existingDoc.exists ? existingDoc.data() : {};

  // Compute average rating from tripReviews / driverReviews if present
  let avgRating = existingData?.avgRating ?? 4.6;
  const reviewCol = existingCols.includes("tripReviews")
    ? "tripReviews"
    : existingCols.includes("driverReviews")
      ? "driverReviews"
      : null;
  if (reviewCol) {
    const revSnap = await mobileDb.collection(reviewCol).get();
    let ratingSum = 0;
    let ratingCount = 0;
    revSnap.forEach((r) => {
      const val = Number(r.data().rating);
      if (!Number.isNaN(val) && val > 0) {
        ratingSum += val;
        ratingCount += 1;
      }
    });
    if (ratingCount > 0) {
      avgRating = Number((ratingSum / ratingCount).toFixed(2));
    }
  }

  await targetRef.set(
    {
      date: todayIso,
      dau,
      mau,
      totalTrips,
      completedTrips,
      cancelledTrips,
      activeRiders,
      activeDrivers,
      crashFreeRate: existingData?.crashFreeRate ?? 99.5,
      avgRating,
      notes: `Auto-synced from ${mobileCred.project_id} (${tripsCol}, ${usersCol}, ${driversCol})`,
      recordedBy: "system-sync",
      recordedByName: `Auto Sync (${mobileCred.project_id})`,
      updatedAt: FieldValue.serverTimestamp(),
      createdAt: existingData?.createdAt ?? FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  console.log(
    `Synced ${todayIso} -> HQ appAnalyticsSnapshots/${todayIso}: DAU=${dau}, MAU=${mau}, Trips=${totalTrips} (${completedTrips} done / ${cancelledTrips} cancelled), Riders=${activeRiders}, Drivers=${activeDrivers}`
  );
}

const watchIdx = process.argv.indexOf("--watch");
if (watchIdx !== -1) {
  const intervalSec = Math.max(30, Number(process.argv[watchIdx + 1]) || 300);
  console.log(`Auto-sync watch mode enabled (every ${intervalSec}s)...`);
  await runSyncOnce();
  setInterval(() => {
    runSyncOnce().catch((err) => console.error("Sync failed:", err));
  }, intervalSec * 1000);
} else {
  await runSyncOnce();
  process.exit(0);
}
