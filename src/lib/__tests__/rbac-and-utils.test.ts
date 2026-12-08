import { describe, it, expect } from "vitest";
import {
  canCreateTask,
  canDeleteDrivers,
  canDeleteTask,
  canEditTaskFull,
  canManageSettings,
  canManageTeamMember,
  canUpdateTaskStatus,
  canViewDriverSensitiveDocs,
  canViewReports,
} from "../rbac";
import { formatBytes, isTaskOverdue } from "../utils";
import type { Task, TeamMember } from "@/types";

const makeMember = (overrides: Partial<TeamMember>): TeamMember => ({
  id: "u1",
  uid: "u1",
  name: "Test User",
  email: "test@wegovroom.com",
  phone: "",
  department: "Development",
  designation: "Engineer",
  role: "team_member",
  joiningDate: "2026-01-01",
  responsibilities: "",
  isActive: true,
  ...overrides,
});

const makeTask = (overrides: Partial<Task> = {}): Task => ({
  id: "t1",
  title: "Ship v2",
  description: "",
  department: "Development",
  priority: "High",
  status: "In Progress",
  startDate: "2026-01-01",
  dueDate: "2026-01-10",
  assigneeIds: ["u1"],
  progress: 50,
  attachments: [],
  history: [],
  createdBy: "lead1",
  createdByName: "Lead",
  ...overrides,
});

describe("RBAC permissions", () => {
  const superAdmin = makeMember({ uid: "sa", role: "super_admin", department: "Management" });
  const admin = makeMember({ uid: "ad", role: "admin", department: "Management" });
  const opsLead = makeMember({ uid: "ol", role: "team_lead", department: "Operations" });
  const devLead = makeMember({ uid: "dl", role: "team_lead", department: "Development" });
  const member = makeMember({ uid: "u1", role: "team_member", department: "Development" });
  const inactiveAdmin = makeMember({ uid: "ia", role: "admin", isActive: false });

  it("enforces settings & super admin exclusivity", () => {
    expect(canManageSettings(superAdmin)).toBe(true);
    expect(canManageSettings(admin)).toBe(false);
    expect(canManageTeamMember(admin, superAdmin)).toBe(false);
    expect(canManageTeamMember(superAdmin, admin)).toBe(true);
    expect(canCreateTask(inactiveAdmin)).toBe(false);
  });

  it("restricts sensitive driver docs to admins and ops/management leads", () => {
    expect(canViewDriverSensitiveDocs(superAdmin)).toBe(true);
    expect(canViewDriverSensitiveDocs(admin)).toBe(true);
    expect(canViewDriverSensitiveDocs(opsLead)).toBe(true);
    expect(canViewDriverSensitiveDocs(devLead)).toBe(false);
    expect(canViewDriverSensitiveDocs(member)).toBe(false);
    expect(canDeleteDrivers(opsLead)).toBe(false);
    expect(canDeleteDrivers(admin)).toBe(true);
  });

  it("enforces task permissions accurately", () => {
    const devTask = makeTask({ department: "Development", assigneeIds: ["u1"], createdBy: "dl" });
    const opsTask = makeTask({ department: "Operations", assigneeIds: ["other"] });

    expect(canCreateTask(member)).toBe(false);
    expect(canCreateTask(devLead)).toBe(true);
    expect(canEditTaskFull(devLead, devTask)).toBe(true);
    expect(canEditTaskFull(devLead, opsTask)).toBe(false);
    expect(canUpdateTaskStatus(member, devTask)).toBe(true);
    expect(canUpdateTaskStatus(member, opsTask)).toBe(false);
    expect(canDeleteTask(devLead, devTask)).toBe(true);
    expect(canDeleteTask(member, devTask)).toBe(false);
    expect(canViewReports(member)).toBe(false);
    expect(canViewReports(devLead)).toBe(true);
  });
});

describe("Utils", () => {
  it("detects overdue tasks accurately", () => {
    expect(isTaskOverdue("2020-01-01", "In Progress")).toBe(true);
    expect(isTaskOverdue("2020-01-01", "Completed")).toBe(false);
    expect(isTaskOverdue("2099-12-31", "To Do")).toBe(false);
  });

  it("formats byte sizes cleanly", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
  });
});
