import type { DepartmentName, Role, Task, TeamMember, HQDocument } from "@/types";

export const ROLE_RANK: Record<Role, number> = {
  super_admin: 4,
  admin: 3,
  team_lead: 2,
  team_member: 1,
};

export function hasMinRole(user: TeamMember | null, minRole: Role): boolean {
  if (!user || !user.isActive) return false;
  return ROLE_RANK[user.role] >= ROLE_RANK[minRole];
}

export function isSuperAdmin(user: TeamMember | null): boolean {
  return Boolean(user?.isActive && user.role === "super_admin");
}

export function isAdminOrAbove(user: TeamMember | null): boolean {
  return hasMinRole(user, "admin");
}

export function isTeamLeadOrAbove(user: TeamMember | null): boolean {
  return hasMinRole(user, "team_lead");
}

export function canManageTeamMember(actor: TeamMember | null, target?: TeamMember | null): boolean {
  if (!actor || !actor.isActive) return false;
  if (actor.role === "super_admin") return true;
  if (actor.role === "admin") {
    return !target || target.role !== "super_admin";
  }
  return false;
}

export function canCreateTask(user: TeamMember | null): boolean {
  return isTeamLeadOrAbove(user);
}

export function canEditTaskFull(user: TeamMember | null, task: Task): boolean {
  if (!user || !user.isActive) return false;
  if (isAdminOrAbove(user)) return true;
  if (user.role === "team_lead") {
    return task.department === user.department;
  }
  return false;
}

export function canUpdateTaskStatus(user: TeamMember | null, task: Task): boolean {
  if (!user || !user.isActive) return false;
  if (canEditTaskFull(user, task)) return true;
  return task.assigneeIds.includes(user.uid);
}

export function canDeleteTask(user: TeamMember | null, task: Task): boolean {
  if (!user || !user.isActive) return false;
  if (isAdminOrAbove(user)) return true;
  return user.role === "team_lead" && task.createdBy === user.uid;
}

export function canManageDrivers(user: TeamMember | null): boolean {
  if (!user || !user.isActive) return false;
  if (isAdminOrAbove(user)) return true;
  return user.role === "team_lead" && (user.department === "Operations" || user.department === "Management");
}

export function canViewDriverSensitiveDocs(user: TeamMember | null): boolean {
  return canManageDrivers(user);
}

export function canDeleteDrivers(user: TeamMember | null): boolean {
  return isAdminOrAbove(user);
}

export function canManageMilestones(user: TeamMember | null): boolean {
  return isTeamLeadOrAbove(user);
}

export function canDeleteMilestones(user: TeamMember | null): boolean {
  return isAdminOrAbove(user);
}

export function canManageAnnouncements(user: TeamMember | null): boolean {
  return isTeamLeadOrAbove(user);
}

export function canManageMeetings(user: TeamMember | null): boolean {
  return isTeamLeadOrAbove(user);
}

export function canAccessDocument(user: TeamMember | null, doc: HQDocument): boolean {
  if (!user || !user.isActive) return false;
  if (isAdminOrAbove(user)) return true;
  if (doc.uploadedBy === user.uid) return true;
  if (doc.accessLevel === "all") return true;
  if (doc.accessLevel === "leads_only") return isTeamLeadOrAbove(user);
  if (doc.accessLevel === "department") return doc.department === user.department;
  return false;
}

export function canViewReports(user: TeamMember | null): boolean {
  return isTeamLeadOrAbove(user);
}

export function canManageSettings(user: TeamMember | null): boolean {
  return isSuperAdmin(user);
}

export function allowedDepartmentsForAssignment(user: TeamMember | null): DepartmentName[] {
  if (!user) return [];
  if (isAdminOrAbove(user)) {
    return ["Development", "Marketing", "Operations", "Customer Support", "Management"];
  }
  return [user.department];
}
