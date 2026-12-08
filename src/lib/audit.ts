import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { db } from "./firebase";
import type { ActivityLog, DepartmentName, NotificationType, TeamMember } from "@/types";

interface LogActivityInput {
  actor: Pick<TeamMember, "uid" | "name" | "role">;
  actionType: ActivityLog["actionType"];
  entityType: ActivityLog["entityType"];
  entityId: string;
  entityTitle: string;
  summary: string;
}

export async function logActivity(input: LogActivityInput): Promise<void> {
  try {
    await addDoc(collection(db, "activityLogs"), {
      actorId: input.actor.uid,
      actorName: input.actor.name,
      actorRole: input.actor.role,
      actionType: input.actionType,
      entityType: input.entityType,
      entityId: input.entityId,
      entityTitle: input.entityTitle,
      summary: input.summary,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn("Failed to record activity log:", err);
  }
}

interface CreateNotificationInput {
  recipientId: string; // uid or "all"
  department?: DepartmentName | null;
  type: NotificationType;
  title: string;
  message: string;
  link: string;
}

export async function createNotification(input: CreateNotificationInput): Promise<void> {
  try {
    await addDoc(collection(db, "notifications"), {
      recipientId: input.recipientId,
      department: input.department ?? null,
      type: input.type,
      title: input.title,
      message: input.message,
      link: input.link,
      readBy: [],
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn("Failed to create notification:", err);
  }
}

export async function notifyManyUsers(
  recipientIds: string[],
  payload: Omit<CreateNotificationInput, "recipientId">
): Promise<void> {
  const uniqueIds = Array.from(new Set(recipientIds.filter(Boolean)));
  await Promise.all(
    uniqueIds.map((uid) =>
      createNotification({
        ...payload,
        recipientId: uid,
      })
    )
  );
}
