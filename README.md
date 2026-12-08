# WeGoVroom HQ — Internal Operations Portal

Internal team management and operations portal for **WeGoVroom**, built with React, Vite, TypeScript, Tailwind CSS, shadcn/ui, Recharts, and Firebase (`wgvapi-c0366`).

## 1. Architecture & Firebase Isolation Decision

After inspecting the existing WeGoVroom Flutter mobile repository (`wegovroom-e77c2`), the safest production architecture is **full Firebase project isolation**:

- **Mobile App (`wegovroom-e77c2`)**: Remains completely untouched. Passenger trips, chat messages, and mobile auth rules are never modified or overwritten.
- **Internal HQ Portal (`wgvapi-c0366`)**: Dedicated Firebase project housing all internal team collections (`teamMembers`, `invitations`, `tasks`, `taskComments`, `drivers`, `drivers/{id}/sensitive`, `milestones`, `complaints`, `announcements`, `meetings`, `documents`, `notifications`, `activityLogs`, `settings`).
- **Schema Compatibility**: The `drivers` collection uses compatible core fields (`name`, `phone`, `vehicle`, `vehicleType`, `rating`) plus HQ operational metadata (`driverCode`, `registrationNumber`, `verificationStatus`, `status`) while isolating sensitive driver documents (`licenseNumber`, licence/RC/insurance/ID uploads) inside `drivers/{driverId}/sensitive/documents` and Storage `driver-documents/{driverId}/**`.

## 2. Firestore Database Schema

| Collection | Purpose & Key Fields |
|---|---|
| `teamMembers/{uid}` | `uid`, `name`, `email`, `phone`, `department`, `designation`, `role` (`super_admin`\|`admin`\|`team_lead`\|`team_member`), `joiningDate`, `responsibilities`, `avatarUrl`, `isActive`, timestamps |
| `invitations/{emailLower}` | Invite-only onboarding codes: `email`, `name`, `role`, `department`, `designation`, `inviteCode`, `status` (`pending`\|`accepted`\|`revoked`) |
| `tasks/{taskId}` | `title`, `description`, `department`, `priority`, `status`, `startDate`, `dueDate`, `assigneeIds[]`, `progress`, `milestoneId`, `attachments[]`, `history[]` |
| `taskComments/{commentId}` | `taskId`, `authorId`, `authorName`, `body`, `createdAt` |
| `drivers/{driverId}` | `driverCode`, `name`, `phone`, `email`, `vehicle`, `vehicleType`, `registrationNumber`, `licenseVerificationStatus`, `verificationStatus`, `status`, `registrationDate`, `rating` |
| `drivers/{driverId}/sensitive/documents` | Restricted subcollection: `licenseNumber`, `licenseDocUrl`, `rcDocUrl`, `insuranceDocUrl`, `identityDocUrl`, `verificationNotes` |
| `milestones/{milestoneId}` | `title`, `description`, `department`, `ownerId`, `ownerName`, `targetDate`, `priority`, `progress`, `status`, `relatedTaskIds[]` |
| `complaints/{complaintId}` | `issueCode`, `title`, `description`, `category`, `reportedDate`, `priority`, `status`, `department`, `assigneeId`, `driverId`, `resolutionNotes`, `attachments[]`, `comments[]`, `history[]` |
| `announcements/{id}` | `title`, `description`, `authorId`, `authorName`, `department`, `pinned`, `readBy[]`, timestamps |
| `meetings/{meetingId}` | `title`, `agenda`, `dateTime`, `durationMinutes`, `locationOrLink`, `department`, `participantIds[]`, `attendance{}`, `notes`, `decisions`, `actionItems[]` |
| `documents/{documentId}` | `title`, `description`, `folder`, `department`, `accessLevel`, `fileName`, `fileUrl`, `storagePath`, `fileSize`, `uploadedBy` |
| `notifications/{id}` | `recipientId` (`uid` or `"all"`), `department`, `type`, `title`, `message`, `link`, `readBy[]`, `createdAt` |
| `activityLogs/{id}` | Append-only immutable audit logs (`actorId`, `actorName`, `actorRole`, `actionType`, `entityType`, `entityId`, `summary`, `createdAt`) |
| `settings/portal` | `portalName`, `supportEmail`, `requireTwoStepInvite`, `defaultTaskDueDays` |

## 3. Environment Variables

Copy `.env.example` to `.env` and fill in your Firebase Web SDK keys (never commit `.env`):

```env
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
VITE_FIREBASE_MEASUREMENT_ID=...
VITE_USE_FIREBASE_EMULATORS=false
```

## 4. Local Development

```bash
npm install
npm run dev
```

Run tests and production typecheck/build:

```bash
npm test
npm run build
```

## 5. Creating the First Super Admin Securely

Public self-registration is blocked by both the UI and `firestore.rules`.

**Option A — Bootstrap Script (Recommended):**
1. In Firebase Console (`wgvapi-c0366`) -> **Project Settings** -> **Service accounts** -> **Generate new private key** and save locally as `serviceAccountKey.json` (gitignored).
2. Run:
   ```bash
   node scripts/bootstrap-super-admin.mjs "Your Name" "admin@wegovroom.com" "StrongPass123!"
   ```
3. Delete `serviceAccountKey.json` after provisioning.

**Option B — Firebase Console:**
1. Enable **Email/Password** in Firebase Console -> **Authentication** -> **Sign-in method**, and add your first user. Copy their `UID`.
2. In **Firestore Database**, create `teamMembers/{UID}` with:
   `uid`, `name`, `email`, `department: "Management"`, `designation: "Super Admin"`, `role: "super_admin"`, `isActive: true`, `joiningDate: "2026-12-08"`.

Once signed in, invite all other staff from **Team Management -> Invite Member**.

## 6. Deployment Instructions

```bash
# 1. Build frontend
npm run build

# 2. Deploy Firestore rules, Storage rules, indexes, and Hosting
firebase deploy --only firestore:rules,firestore:indexes,storage,hosting

# 3. (Requires Firebase Blaze plan) Deploy Cloud Functions
cd functions && npm install && cd ..
firebase deploy --only functions
```
