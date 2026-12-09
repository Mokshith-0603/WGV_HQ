import { getApps, initializeApp } from "firebase/app";
import { collection, getDocs, limit, query } from "firebase/firestore";
import { getFirestore } from "firebase/firestore";

const appFirebaseConfig = {
  apiKey: import.meta.env.VITE_APP_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_APP_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_APP_FIREBASE_PROJECT_ID || "wegovroom-e77c2",
  appId: import.meta.env.VITE_APP_FIREBASE_APP_ID,
};

export const isAppFirebaseConfigured = Boolean(
  appFirebaseConfig.apiKey && appFirebaseConfig.projectId && appFirebaseConfig.appId
);

export const configuredMobileProjectId =
  import.meta.env.VITE_APP_FIREBASE_PROJECT_ID || "wegovroom-e77c2";

const MOBILE_APP_NAME = "wegovroom-mobile-readonly";

function getReadOnlyMobileDb() {
  if (!isAppFirebaseConfigured) return null;
  const existing = getApps().find((a) => a.name === MOBILE_APP_NAME);
  const mobileApp = existing ?? initializeApp(appFirebaseConfig, MOBILE_APP_NAME);
  return getFirestore(mobileApp);
}

export interface MobileLiveSummary {
  connected: boolean;
  projectId: string;
  tripsCount: number;
  completedTripsCount: number;
  cancelledTripsCount: number;
  usersCount: number;
  driversCount: number;
  sampleTruncated: boolean;
  error?: string;
}

/**
 * Fetches a bounded read-only summary from the isolated WeGoVroom mobile
 * Firebase project (never modifies mobile app data).
 */
export async function fetchMobileAppSummary(collections: {
  tripsCollection: string;
  usersCollection: string;
  driversCollection: string;
}): Promise<MobileLiveSummary> {
  const mobileDb = getReadOnlyMobileDb();
  if (!mobileDb) {
    return {
      connected: false,
      projectId: configuredMobileProjectId,
      tripsCount: 0,
      completedTripsCount: 0,
      cancelledTripsCount: 0,
      usersCount: 0,
      driversCount: 0,
      sampleTruncated: false,
      error: "Read-only mobile Firebase SDK keys (VITE_APP_FIREBASE_*) are not configured in .env yet.",
    };
  }

  try {
    const MAX_SAMPLE = 500;
    const [tripsSnap, usersSnap, driversSnap] = await Promise.all([
      getDocs(query(collection(mobileDb, collections.tripsCollection || "trips"), limit(MAX_SAMPLE))),
      getDocs(query(collection(mobileDb, collections.usersCollection || "users"), limit(MAX_SAMPLE))),
      getDocs(query(collection(mobileDb, collections.driversCollection || "drivers"), limit(MAX_SAMPLE))),
    ]);

    let completedTripsCount = 0;
    let cancelledTripsCount = 0;

    tripsSnap.docs.forEach((docSnap) => {
      const data = docSnap.data();
      const status = String(data.status ?? "").toLowerCase();
      if (
        data.completed === true ||
        Boolean(data.completedAt) ||
        status.includes("complete") ||
        status === "ended" ||
        status === "done"
      ) {
        completedTripsCount += 1;
      } else if (status.includes("cancel") || data.cancelled === true) {
        cancelledTripsCount += 1;
      }
    });

    return {
      connected: true,
      projectId: appFirebaseConfig.projectId,
      tripsCount: tripsSnap.size,
      completedTripsCount,
      cancelledTripsCount,
      usersCount: usersSnap.size,
      driversCount: driversSnap.size,
      sampleTruncated:
        tripsSnap.size >= MAX_SAMPLE ||
        usersSnap.size >= MAX_SAMPLE ||
        driversSnap.size >= MAX_SAMPLE,
    };
  } catch (err) {
    return {
      connected: false,
      projectId: appFirebaseConfig.projectId,
      tripsCount: 0,
      completedTripsCount: 0,
      cancelledTripsCount: 0,
      usersCount: 0,
      driversCount: 0,
      sampleTruncated: false,
      error:
        err instanceof Error
          ? err.message
          : "Unable to read mobile app collections. Check mobile Firestore rules or credentials.",
    };
  }
}
