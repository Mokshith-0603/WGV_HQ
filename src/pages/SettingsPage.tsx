import { useEffect, useState } from "react";
import { Check, Database, Lock, ShieldCheck } from "lucide-react";
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { toast } from "sonner";
import { db } from "@/lib/firebase";
import { useAuth } from "@/contexts/AuthContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { canManageSettings, isSuperAdmin } from "@/lib/rbac";
import { logActivity } from "@/lib/audit";
import { ROLE_LABELS, type Role, type SystemSettings, type TeamMember } from "@/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/primitives";
import { PageHeader } from "@/components/ui/shared";

const PERMISSION_MATRIX = [
  { capability: "Dashboard & Assigned Tasks", super_admin: true, admin: true, team_lead: true, team_member: true },
  { capability: "Create & Assign Tasks", super_admin: true, admin: true, team_lead: true, team_member: false },
  { capability: "Manage Team Members & Access", super_admin: true, admin: true, team_lead: false, team_member: false },
  { capability: "View Sensitive Driver Documents", super_admin: true, admin: true, team_lead: "Ops/Mgmt", team_member: false },
  { capability: "Manage Milestones & Meetings", super_admin: true, admin: true, team_lead: true, team_member: false },
  { capability: "Reports & Analytics Exports", super_admin: true, admin: true, team_lead: true, team_member: false },
  { capability: "Manage Admins, Roles & Settings", super_admin: true, admin: false, team_lead: false, team_member: false },
];

export function SettingsPage() {
  const { member: currentUser } = useAuth();
  const { data: teamMembers } = useFirestoreCollection<TeamMember>("teamMembers", [], Boolean(currentUser));
  const superAdmin = isSuperAdmin(currentUser);

  const [settings, setSettings] = useState<SystemSettings>({
    portalName: "WeGoVroom HQ",
    supportEmail: "minnatkumar2005@gmail.com",
    requireTwoStepInvite: true,
    defaultTaskDueDays: 7,
    allowTeamLeadDriverAccess: true,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getDoc(doc(db, "settings", "portal"))
      .then((snap) => {
        if (snap.exists()) {
          setSettings((prev) => ({ ...prev, ...(snap.data() as SystemSettings) }));
        }
      })
      .catch(() => {});
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !canManageSettings(currentUser)) return;
    setSaving(true);
    try {
      await setDoc(
        doc(db, "settings", "portal"),
        {
          ...settings,
          updatedBy: currentUser.uid,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await logActivity({
        actor: currentUser,
        actionType: "update",
        entityType: "settings",
        entityId: "portal",
        entityTitle: "Portal Settings",
        summary: `Updated WeGoVroom HQ system settings`,
      });
      toast.success("System settings saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Permission denied.");
    } finally {
      setSaving(false);
    }
  };

  const handleRoleChange = async (target: TeamMember, newRole: Role) => {
    if (!currentUser || !superAdmin || target.uid === currentUser.uid) return;
    try {
      await updateDoc(doc(db, "teamMembers", target.id), {
        role: newRole,
        updatedAt: serverTimestamp(),
      });
      await logActivity({
        actor: currentUser,
        actionType: "update",
        entityType: "teamMember",
        entityId: target.id,
        entityTitle: target.name,
        summary: `Changed ${target.name}'s role to ${ROLE_LABELS[newRole]}`,
      });
      toast.success(`Updated ${target.name} to ${ROLE_LABELS[newRole]}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update role.");
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings & Role-Based Access"
        description="Portal governance, role permission matrix, and Firebase isolation configuration."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Portal Configuration */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Portal Configuration</CardTitle>
              {!superAdmin && (
                <Badge variant="outline">
                  <Lock className="h-3 w-3" />
                  Super Admin Only
                </Badge>
              )}
            </div>
            <CardDescription>System-wide defaults enforced for all WeGoVroom HQ users.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div className="space-y-1.5">
                <Label>Portal Display Name</Label>
                <Input
                  value={settings.portalName}
                  onChange={(e) => setSettings((p) => ({ ...p, portalName: e.target.value }))}
                  disabled={!superAdmin}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Internal Support Email</Label>
                <Input
                  type="email"
                  value={settings.supportEmail}
                  onChange={(e) => setSettings((p) => ({ ...p, supportEmail: e.target.value }))}
                  disabled={!superAdmin}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border px-3.5 py-2.5">
                <div>
                  <p className="text-xs font-medium">Admin-Provisioned Access Only</p>
                  <p className="text-[11px] text-muted-foreground">Public self-registration is blocked; only admins can add user credentials.</p>
                </div>
                <Switch
                  checked={settings.requireTwoStepInvite}
                  onCheckedChange={(v) => setSettings((p) => ({ ...p, requireTwoStepInvite: v }))}
                  disabled={!superAdmin}
                />
              </div>
              {superAdmin && (
                <Button type="submit" disabled={saving}>
                  {saving ? "Saving..." : "Save System Settings"}
                </Button>
              )}
            </form>
          </CardContent>
        </Card>

        {/* Isolation & Firebase Status */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-orange-500" />
              <CardTitle className="text-base">Firebase Isolation & Security</CardTitle>
            </div>
            <CardDescription>WeGoVroom HQ runs on its dedicated Firebase project so mobile app data stays untouched.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Portal Project ID</span>
                <span className="font-mono font-semibold">{import.meta.env.VITE_FIREBASE_PROJECT_ID || "wgvapi-c0366"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Mobile App Project</span>
                <span className="font-mono">wegovroom-e77c2 (Isolated / Untouched)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Your Active Role</span>
                <Badge variant="orange">{currentUser ? ROLE_LABELS[currentUser.role] : "—"}</Badge>
              </div>
            </div>
            <p className="text-muted-foreground leading-relaxed">
              Firestore & Storage security rules enforce role-based access server-side on every read/write, restrict sensitive driver documents to Admins and Operations Leads, and keep Activity Logs append-only.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Role Management (Super Admin) */}
      {superAdmin && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-orange-500" />
              <CardTitle className="text-base">Administrator & Role Assignment</CardTitle>
            </div>
            <CardDescription>Only Super Admins can promote or modify user roles.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2.5 pr-4 font-medium">Member</th>
                    <th className="py-2.5 pr-4 font-medium">Department</th>
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    <th className="py-2.5 font-medium">Assigned Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {teamMembers.map((m) => (
                    <tr key={m.id}>
                      <td className="py-2.5 pr-4">
                        <p className="font-medium">{m.name}</p>
                        <p className="text-xs text-muted-foreground">{m.email}</p>
                      </td>
                      <td className="py-2.5 pr-4 text-xs">{m.department}</td>
                      <td className="py-2.5 pr-4">
                        <Badge variant={m.isActive ? "success" : "secondary"}>{m.isActive ? "Active" : "Inactive"}</Badge>
                      </td>
                      <td className="py-2.5 w-48">
                        <Select
                          value={m.role}
                          disabled={m.uid === currentUser?.uid}
                          onValueChange={(v: Role) => handleRoleChange(m, v)}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="super_admin">Super Admin</SelectItem>
                            <SelectItem value="admin">Admin</SelectItem>
                            <SelectItem value="team_lead">Team Lead</SelectItem>
                            <SelectItem value="team_member">Team Member</SelectItem>
                          </SelectContent>
                        </Select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Permissions Matrix */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Role Permissions Matrix</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border text-left text-muted-foreground">
                  <th className="py-2.5 pr-4 font-medium">Capability</th>
                  <th className="py-2.5 px-4 text-center font-medium">Super Admin</th>
                  <th className="py-2.5 px-4 text-center font-medium">Admin</th>
                  <th className="py-2.5 px-4 text-center font-medium">Team Lead</th>
                  <th className="py-2.5 px-4 text-center font-medium">Team Member</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {PERMISSION_MATRIX.map((row) => (
                  <tr key={row.capability}>
                    <td className="py-2.5 pr-4 font-medium">{row.capability}</td>
                    {(["super_admin", "admin", "team_lead", "team_member"] as const).map((r) => {
                      const val = row[r];
                      return (
                        <td key={r} className="py-2.5 px-4 text-center">
                          {val === true ? (
                            <Check className="mx-auto h-4 w-4 text-orange-500" />
                          ) : val === false ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <Badge variant="outline">{val}</Badge>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
