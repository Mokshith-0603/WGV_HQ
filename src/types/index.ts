export type Role = "super_admin" | "admin" | "team_lead" | "team_member";

export type DepartmentName =
  | "Development"
  | "Marketing"
  | "Operations"
  | "Customer Support"
  | "Management";

export const DEPARTMENTS: DepartmentName[] = [
  "Development",
  "Marketing",
  "Operations",
  "Customer Support",
  "Management",
];

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: "Super Admin",
  admin: "Admin",
  team_lead: "Team Lead",
  team_member: "Team Member",
};

export interface TeamMember {
  id: string;
  uid: string;
  name: string;
  email: string;
  phone: string;
  department: DepartmentName;
  designation: string;
  role: Role;
  joiningDate: string;
  responsibilities: string;
  avatarUrl?: string;
  bio?: string;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
  lastLoginAt?: unknown;
}

export interface Invitation {
  id: string;
  email: string;
  name: string;
  role: Role;
  department: DepartmentName;
  designation: string;
  phone?: string;
  inviteCode: string;
  status: "pending" | "accepted" | "revoked";
  invitedBy: string;
  invitedByName: string;
  createdAt?: unknown;
  acceptedAt?: unknown;
  acceptedByUid?: string;
}

export type TaskPriority = "Low" | "Medium" | "High" | "Urgent";
export type TaskStatus = "To Do" | "In Progress" | "On Hold" | "Completed";

export interface FileAttachment {
  name: string;
  url: string;
  path: string;
  size: number;
  contentType: string;
  uploadedBy: string;
  uploadedAt: string;
}

export interface TaskHistoryEntry {
  action: string;
  actorId: string;
  actorName: string;
  timestamp: string;
  details?: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  department: DepartmentName;
  priority: TaskPriority;
  status: TaskStatus;
  startDate: string;
  dueDate: string;
  assigneeIds: string[];
  assigneeNames?: string[];
  progress: number;
  milestoneId?: string;
  attachments: FileAttachment[];
  history: TaskHistoryEntry[];
  createdBy: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  completedAt?: string | null;
}

export interface TaskComment {
  id: string;
  taskId: string;
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  body: string;
  createdAt?: unknown;
}

export type VehicleType = "Car" | "Bike" | "Auto" | "Cab" | "Bus" | "Other";
export type DriverStatus = "Active" | "Inactive" | "Suspended";
export type VerificationStatus = "Pending" | "Verified" | "Rejected";

export interface Driver {
  id: string;
  driverCode: string;
  name: string;
  phone: string;
  email: string;
  vehicle: string;
  vehicleType: VehicleType;
  registrationNumber: string;
  licenseVerificationStatus: VerificationStatus;
  verificationStatus: VerificationStatus;
  status: DriverStatus;
  registrationDate: string;
  rating: number;
  city?: string;
  notes?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DriverSensitiveDocs {
  licenseNumber: string;
  licenseDocUrl?: string;
  licenseDocPath?: string;
  rcDocUrl?: string;
  rcDocPath?: string;
  insuranceDocUrl?: string;
  insuranceDocPath?: string;
  identityDocUrl?: string;
  identityDocPath?: string;
  verificationNotes?: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

export type MilestoneStatus = "Planned" | "In Progress" | "Completed" | "Delayed";

export interface Milestone {
  id: string;
  title: string;
  description: string;
  department: DepartmentName;
  ownerId: string;
  ownerName: string;
  targetDate: string;
  priority: TaskPriority;
  progress: number;
  status: MilestoneStatus;
  relatedTaskIds: string[];
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ComplaintStatus =
  | "New"
  | "Assigned"
  | "Under Investigation"
  | "Resolved"
  | "Closed";

export type ComplaintCategory =
  | "Driver Conduct"
  | "Payment & Fare"
  | "App Bug"
  | "Safety & Verification"
  | "Operations"
  | "Other";

export interface ComplaintComment {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface Complaint {
  id: string;
  issueCode: string;
  title: string;
  description: string;
  category: ComplaintCategory;
  reportedDate: string;
  priority: TaskPriority;
  status: ComplaintStatus;
  department: DepartmentName;
  assigneeId?: string;
  assigneeName?: string;
  driverId?: string;
  driverName?: string;
  resolutionNotes?: string;
  attachments: FileAttachment[];
  comments: ComplaintComment[];
  history: TaskHistoryEntry[];
  createdBy: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Announcement {
  id: string;
  title: string;
  description: string;
  authorId: string;
  authorName: string;
  department: DepartmentName | "All";
  pinned: boolean;
  readBy: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ActionItem {
  id: string;
  text: string;
  assigneeId?: string;
  assigneeName?: string;
  convertedTaskId?: string;
  completed: boolean;
}

export interface Meeting {
  id: string;
  title: string;
  agenda: string;
  dateTime: string;
  durationMinutes: number;
  locationOrLink: string;
  department: DepartmentName | "All";
  participantIds: string[];
  participantNames: string[];
  attendance: Record<string, "present" | "absent" | "pending">;
  notes: string;
  decisions: string;
  actionItems: ActionItem[];
  createdBy: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type DocumentCategory =
  | "Project Documentation"
  | "API Documentation"
  | "UI/UX Designs"
  | "Technical Guides"
  | "Meeting Minutes"
  | "Release Notes";

export type DocumentAccessLevel = "all" | "department" | "leads_only";

export interface HQDocument {
  id: string;
  title: string;
  description: string;
  folder: DocumentCategory;
  department: DepartmentName | "General";
  accessLevel: DocumentAccessLevel;
  fileName: string;
  fileUrl: string;
  storagePath: string;
  fileSize: number;
  contentType: string;
  uploadedBy: string;
  uploadedByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type NotificationType =
  | "task_assigned"
  | "task_updated"
  | "task_overdue"
  | "announcement"
  | "milestone"
  | "complaint"
  | "meeting";

export interface AppNotification {
  id: string;
  recipientId: string; // uid or "all"
  department?: DepartmentName | null;
  type: NotificationType;
  title: string;
  message: string;
  link: string;
  readBy: string[];
  createdAt?: unknown;
}

export interface ActivityLog {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: Role;
  actionType: "create" | "update" | "delete" | "status_change" | "verification" | "auth";
  entityType:
    | "teamMember"
    | "task"
    | "driver"
    | "milestone"
    | "complaint"
    | "announcement"
    | "meeting"
    | "document"
    | "settings"
    | "invitation"
    | "appAnalytics";
  entityId: string;
  entityTitle: string;
  summary: string;
  createdAt?: unknown;
}

export interface SystemSettings {
  portalName: string;
  supportEmail: string;
  requireTwoStepInvite: boolean;
  defaultTaskDueDays: number;
  allowTeamLeadDriverAccess: boolean;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface AppAnalyticsConfig {
  mobileProjectId: string;
  firebaseAnalyticsUrl: string;
  ga4Url: string;
  embedUrl: string;
  tripsCollection: string;
  usersCollection: string;
  driversCollection: string;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface AppAnalyticsSnapshot {
  id: string;
  date: string;
  dau: number;
  mau: number;
  totalTrips: number;
  completedTrips: number;
  cancelledTrips: number;
  activeRiders: number;
  activeDrivers: number;
  crashFreeRate: number;
  avgRating: number;
  notes?: string;
  recordedBy: string;
  recordedByName: string;
  createdAt?: unknown;
}
