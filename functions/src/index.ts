import * as admin from "firebase-admin";
import { onDocumentCreated, onDocumentUpdated } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { HttpsError, onCall } from "firebase-functions/v2/https";

admin.initializeApp();
const db = admin.firestore();

export const onTaskCreatedTrigger = onDocumentCreated("tasks/{taskId}", async (event) => {
  const data = event.data?.data();
  if (!data) return;

  const assigneeIds: string[] = Array.isArray(data.assigneeIds) ? data.assigneeIds : [];
  if (assigneeIds.length === 0) return;

  const batch = db.batch();
  assigneeIds.forEach((uid) => {
    if (uid === data.createdBy) return;
    const notifRef = db.collection("notifications").doc();
    batch.set(notifRef, {
      recipientId: uid,
      department: data.department ?? null,
      type: "task_assigned",
      title: "New Task Assigned (Server)",
      message: `${data.createdByName || "Lead"} assigned "${data.title}"`,
      link: "/tasks",
      readBy: [],
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });
  await batch.commit();
});

export const onTaskStatusUpdatedTrigger = onDocumentUpdated("tasks/{taskId}", async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (!before || !after) return;
  if (before.status === after.status) return;

  const recipients = new Set<string>([
    ...(Array.isArray(after.assigneeIds) ? after.assigneeIds : []),
    ...(after.createdBy ? [after.createdBy] : []),
  ]);

  const batch = db.batch();
  recipients.forEach((uid) => {
    const notifRef = db.collection("notifications").doc();
    batch.set(notifRef, {
      recipientId: uid,
      department: after.department ?? null,
      type: "task_updated",
      title: "Task Status Updated",
      message: `"${after.title}" moved from ${before.status} to ${after.status}`,
      link: "/tasks",
      readBy: [],
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });
  await batch.commit();
});

export const onComplaintCreatedTrigger = onDocumentCreated("complaints/{complaintId}", async (event) => {
  const data = event.data?.data();
  if (!data) return;

  await db.collection("notifications").add({
    recipientId: data.assigneeId || "all",
    department: data.department ?? "Customer Support",
    type: "complaint",
    title: `Complaint ${data.issueCode || ""}`,
    message: data.title || "New complaint logged",
    link: "/complaints",
    readBy: [],
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
});

export const notifyOverdueTasksDaily = onSchedule("every day 09:00", async () => {
  const todayIso = new Date().toISOString().slice(0, 10);
  const snap = await db
    .collection("tasks")
    .where("status", "in", ["To Do", "In Progress", "On Hold"])
    .where("dueDate", "<", todayIso)
    .get();

  if (snap.empty) return;

  const batch = db.batch();
  snap.docs.forEach((docSnap) => {
    const task = docSnap.data();
    const assignees: string[] = Array.isArray(task.assigneeIds) ? task.assigneeIds : [];
    assignees.forEach((uid) => {
      const notifRef = db.collection("notifications").doc();
      batch.set(notifRef, {
        recipientId: uid,
        department: task.department ?? null,
        type: "task_overdue",
        title: "Overdue Task Reminder",
        message: `"${task.title}" was due on ${task.dueDate}`,
        link: "/tasks",
        readBy: [],
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    });
  });
  await batch.commit();
});

export const adminProvisionMember = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Authentication required.");
  }

  const callerSnap = await db.collection("teamMembers").doc(request.auth.uid).get();
  const caller = callerSnap.data();
  if (!caller || !caller.isActive || !["super_admin", "admin"].includes(caller.role)) {
    throw new HttpsError("permission-denied", "Admin or Super Admin access required.");
  }

  const { email, name, password, role, department, designation, phone } = request.data as {
    email: string;
    name: string;
    password: string;
    role: string;
    department: string;
    designation: string;
    phone?: string;
  };

  if (!email || !name || !password || password.length < 8) {
    throw new HttpsError("invalid-argument", "Email, name, and a password of 8+ characters are required.");
  }
  if (role === "super_admin" && caller.role !== "super_admin") {
    throw new HttpsError("permission-denied", "Only a Super Admin can create another Super Admin.");
  }

  const userRecord = await admin.auth().createUser({
    email: email.trim().toLowerCase(),
    password,
    displayName: name.trim(),
  });

  await db.collection("teamMembers").doc(userRecord.uid).set({
    uid: userRecord.uid,
    name: name.trim(),
    email: email.trim().toLowerCase(),
    phone: phone?.trim() || "",
    department,
    designation,
    role,
    joiningDate: new Date().toISOString().slice(0, 10),
    responsibilities: "",
    isActive: true,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  return { uid: userRecord.uid };
});
