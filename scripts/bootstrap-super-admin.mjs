/**
 * Secure First Super Admin Bootstrap Script
 * ----------------------------------------
 * Usage (run locally once; NEVER commit serviceAccountKey.json):
 *   1. Download a Firebase Service Account JSON from Project Settings -> Service accounts -> Generate new private key
 *      and save it as ./serviceAccountKey.json (which is ignored by .gitignore).
 *   2. Install firebase-admin temporarily or run via functions/node_modules:
 *      node scripts/bootstrap-super-admin.mjs "Aman Sharma" "aman@wegovroom.com" "StrongPassword123!"
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const [, , name, email, password] = process.argv;

if (!name || !email || !password || password.length < 8) {
  console.error('Usage: node scripts/bootstrap-super-admin.mjs "<Name>" "<Email>" "<Password(8+ chars)>"');
  process.exit(1);
}

const keyPath = resolve(process.cwd(), "serviceAccountKey.json");
let serviceAccount;
try {
  serviceAccount = JSON.parse(readFileSync(keyPath, "utf-8"));
} catch {
  console.error(`Missing ${keyPath}. Download it from Firebase Console and keep it untracked.`);
  process.exit(1);
}

const { initializeApp, cert } = await import("firebase-admin/app");
const { getAuth } = await import("firebase-admin/auth");
const { getFirestore, FieldValue } = await import("firebase-admin/firestore");

initializeApp({ credential: cert(serviceAccount) });

const auth = getAuth();
const db = getFirestore();
const normalizedEmail = email.trim().toLowerCase();

let userRecord;
try {
  userRecord = await auth.getUserByEmail(normalizedEmail);
  console.log(`Found existing Auth user: ${userRecord.uid}`);
} catch {
  userRecord = await auth.createUser({
    email: normalizedEmail,
    password,
    displayName: name.trim(),
  });
  console.log(`Created Auth user: ${userRecord.uid}`);
}

await db.collection("teamMembers").doc(userRecord.uid).set(
  {
    uid: userRecord.uid,
    name: name.trim(),
    email: normalizedEmail,
    phone: "",
    department: "Management",
    designation: "Founder & Super Admin",
    role: "super_admin",
    joiningDate: new Date().toISOString().slice(0, 10),
    responsibilities: "Full platform governance, team access, and operations oversight",
    avatarUrl: "",
    bio: "",
    isActive: true,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  },
  { merge: true }
);

console.log(`Super Admin provisioned in Firestore: teamMembers/${userRecord.uid}`);
process.exit(0);
