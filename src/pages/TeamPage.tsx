import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Check,
  Copy,
  Edit,
  Eye,
  EyeOff,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  Users,
} from "lucide-react";
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { toast } from "sonner";
import { createSecondaryAuthUser, db, storage } from "@/lib/firebase";
import { useAuth } from "@/contexts/AuthContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { canManageTeamMember, isSuperAdmin } from "@/lib/rbac";
import { logActivity } from "@/lib/audit";
import { formatDate, getInitials, toJsDate } from "@/lib/utils";
import {
  DEPARTMENTS,
  ROLE_LABELS,
  type DepartmentName,
  type Role,
  type Task,
  type TeamMember,
} from "@/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage, Skeleton } from "@/components/ui/primitives";
import { ConfirmDialog, EmptyState, PageHeader } from "@/components/ui/shared";

function generateInitialPassword(length = 12): string {
  const charset = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%";
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => charset[b % charset.length]).join("");
}

export function TeamPage() {
  const { member: currentUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: members, loading } = useFirestoreCollection<TeamMember>("teamMembers", [], Boolean(currentUser));
  const { data: tasks } = useFirestoreCollection<Task>("tasks", [], Boolean(currentUser));

  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"name" | "department" | "joiningDate">("name");

  // Add member modal (Admin creates email + password credentials directly)
  const [addOpen, setAddOpen] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newDept, setNewDept] = useState<DepartmentName>("Operations");
  const [newDesig, setNewDesig] = useState("");
  const [newRole, setNewRole] = useState<Role>("team_member");
  const [savingMember, setSavingMember] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<{
    name: string;
    email: string;
    password: string;
    role: Role;
    department: DepartmentName;
  } | null>(null);

  // Edit member modal
  const [editingMember, setEditingMember] = useState<TeamMember | null>(null);
  const [editForm, setEditForm] = useState({
    name: "",
    phone: "",
    department: "Operations" as DepartmentName,
    designation: "",
    role: "team_member" as Role,
    joiningDate: "",
    responsibilities: "",
    isActive: true,
    avatarUrl: "",
  });
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Profile viewer modal
  const [viewingMember, setViewingMember] = useState<TeamMember | null>(null);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<TeamMember | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (searchParams.get("new") === "1" && canManageTeamMember(currentUser)) {
      setCreatedCredentials(null);
      setAddOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams, currentUser]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members
      .filter((m) => {
        if (deptFilter !== "all" && m.department !== deptFilter) return false;
        if (statusFilter === "active" && !m.isActive) return false;
        if (statusFilter === "inactive" && m.isActive) return false;
        if (q) {
          return (
            m.name.toLowerCase().includes(q) ||
            m.email.toLowerCase().includes(q) ||
            m.designation.toLowerCase().includes(q) ||
            m.department.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "department") return a.department.localeCompare(b.department);
        if (sortBy === "joiningDate") {
          const bTime = toJsDate(b.joiningDate)?.getTime() ?? 0;
          const aTime = toJsDate(a.joiningDate)?.getTime() ?? 0;
          return bTime - aTime;
        }
        return a.name.localeCompare(b.name);
      });
  }, [members, search, deptFilter, statusFilter, sortBy]);

  const openEditModal = (m: TeamMember) => {
    setEditingMember(m);
    setEditForm({
      name: m.name,
      phone: m.phone || "",
      department: m.department,
      designation: m.designation || "",
      role: m.role,
      joiningDate: m.joiningDate || "",
      responsibilities: m.responsibilities || "",
      isActive: m.isActive,
      avatarUrl: m.avatarUrl || "",
    });
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingMember) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Avatar image must be under 5 MB.");
      return;
    }
    setUploadingAvatar(true);
    try {
      const storageRef = ref(storage, `avatars/${editingMember.uid}/${Date.now()}_${file.name}`);
      await uploadBytes(storageRef, file);
      const url = await getDownloadURL(storageRef);
      setEditForm((prev) => ({ ...prev, avatarUrl: url }));
      toast.success("Profile photo uploaded.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to upload photo.");
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleCreateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    const emailLower = newEmail.trim().toLowerCase();
    if (!emailLower || !newName.trim() || !newDesig.trim()) {
      toast.error("Name, work email, and designation are required.");
      return;
    }
    if (newPassword.length < 8) {
      toast.error("Password must be at least 8 characters.");
      return;
    }
    if (newRole === "super_admin" && !isSuperAdmin(currentUser)) {
      toast.error("Only a Super Admin can create another Super Admin.");
      return;
    }
    if (members.some((m) => m.email.toLowerCase() === emailLower)) {
      toast.error("A team member with this email already exists.");
      return;
    }

    setSavingMember(true);
    try {
      const uid = await createSecondaryAuthUser(emailLower, newPassword);
      const today = new Date().toISOString().slice(0, 10);

      await setDoc(doc(db, "teamMembers", uid), {
        uid,
        name: newName.trim(),
        email: emailLower,
        phone: newPhone.trim(),
        department: newDept,
        designation: newDesig.trim(),
        role: newRole,
        joiningDate: today,
        responsibilities: "",
        avatarUrl: "",
        bio: "",
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await logActivity({
        actor: currentUser,
        actionType: "create",
        entityType: "teamMember",
        entityId: uid,
        entityTitle: newName.trim(),
        summary: `Created account for ${newName.trim()} (${ROLE_LABELS[newRole]}) in ${newDept}`,
      });

      setCreatedCredentials({
        name: newName.trim(),
        email: emailLower,
        password: newPassword,
        role: newRole,
        department: newDept,
      });
      toast.success("Team member account created.");
      setNewEmail("");
      setNewPassword("");
      setNewName("");
      setNewPhone("");
      setNewDesig("");
      setNewRole("team_member");
      setShowNewPassword(false);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === "auth/email-already-in-use") {
        toast.error("This email already exists in Firebase Authentication.");
      } else {
        toast.error(err instanceof Error ? err.message : "Failed to create team member.");
      }
    } finally {
      setSavingMember(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !editingMember) return;
    if (!editForm.name.trim()) {
      toast.error("Name is required.");
      return;
    }
    setSavingEdit(true);
    try {
      await updateDoc(doc(db, "teamMembers", editingMember.id), {
        name: editForm.name.trim(),
        phone: editForm.phone.trim(),
        department: editForm.department,
        designation: editForm.designation.trim(),
        role: editForm.role,
        joiningDate: editForm.joiningDate,
        responsibilities: editForm.responsibilities.trim(),
        isActive: editForm.isActive,
        avatarUrl: editForm.avatarUrl,
        updatedAt: serverTimestamp(),
      });
      await logActivity({
        actor: currentUser,
        actionType: "update",
        entityType: "teamMember",
        entityId: editingMember.id,
        entityTitle: editForm.name.trim(),
        summary: `Updated team profile for ${editForm.name.trim()} (${editForm.department})`,
      });
      toast.success("Team member updated.");
      setEditingMember(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update team member.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (m: TeamMember) => {
    if (!currentUser) return;
    try {
      await updateDoc(doc(db, "teamMembers", m.id), {
        isActive: !m.isActive,
        updatedAt: serverTimestamp(),
      });
      await logActivity({
        actor: currentUser,
        actionType: "status_change",
        entityType: "teamMember",
        entityId: m.id,
        entityTitle: m.name,
        summary: `${!m.isActive ? "Activated" : "Deactivated"} ${m.name}`,
      });
      toast.success(`${m.name} marked as ${!m.isActive ? "Active" : "Inactive"}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Permission denied.");
    }
  };

  const handleDeleteMember = async () => {
    if (!currentUser || !deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, "teamMembers", deleteTarget.id));
      await logActivity({
        actor: currentUser,
        actionType: "delete",
        entityType: "teamMember",
        entityId: deleteTarget.id,
        entityTitle: deleteTarget.name,
        summary: `Removed team member ${deleteTarget.name}`,
      });
      toast.success("Team member record removed.");
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete member.");
    } finally {
      setDeleting(false);
    }
  };

  const memberTasks = (uid: string) => tasks.filter((t) => t.assigneeIds.includes(uid));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Team Management"
        description="Manage WeGoVroom internal staff, departments, roles, and login credentials."
        actions={
          canManageTeamMember(currentUser) && (
            <Button
              onClick={() => {
                setCreatedCredentials(null);
                setAddOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Add Member
            </Button>
          )
        }
      />

      <div className="space-y-4">
          {/* Filters Bar */}
          <Card>
            <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search name, email, role..."
                  className="pl-9"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>

              <Select value={deptFilter} onValueChange={setDeptFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="All Departments" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Departments</SelectItem>
                  {DEPARTMENTS.map((d) => (
                    <SelectItem key={d} value={d}>
                      {d}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="All Statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  <SelectItem value="active">Active Only</SelectItem>
                  <SelectItem value="inactive">Inactive Only</SelectItem>
                </SelectContent>
              </Select>

              <Select value={sortBy} onValueChange={(v: "name" | "department" | "joiningDate") => setSortBy(v)}>
                <SelectTrigger>
                  <SelectValue placeholder="Sort by" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="name">Sort by Name</SelectItem>
                  <SelectItem value="department">Sort by Department</SelectItem>
                  <SelectItem value="joiningDate">Sort by Joining Date</SelectItem>
                </SelectContent>
              </Select>
            </CardContent>
          </Card>

          {loading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-44 w-full" />
              ))}
            </div>
          ) : filteredMembers.length === 0 ? (
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title="No matching team members"
              description="Adjust your filters or add a new team member to WeGoVroom HQ."
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filteredMembers.map((m) => {
                const assigned = memberTasks(m.uid);
                const completedCount = assigned.filter((t) => t.status === "Completed").length;
                const canEdit = canManageTeamMember(currentUser, m);

                return (
                  <Card key={m.id} className="flex flex-col justify-between transition-colors hover:border-orange-500/40">
                    <CardContent className="p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar className="h-11 w-11 border border-border">
                            {m.avatarUrl && <AvatarImage src={m.avatarUrl} alt={m.name} />}
                            <AvatarFallback>{getInitials(m.name)}</AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <h3 className="truncate text-sm font-semibold">{m.name}</h3>
                            <p className="truncate text-xs text-muted-foreground">{m.designation || "Team Staff"}</p>
                          </div>
                        </div>
                        <Badge variant={m.isActive ? "success" : "secondary"}>
                          {m.isActive ? "Active" : "Inactive"}
                        </Badge>
                      </div>

                      <div className="mt-4 flex flex-wrap gap-1.5">
                        <Badge variant="orange">{m.department}</Badge>
                        <Badge variant="outline">
                          <Shield className="h-3 w-3" />
                          {ROLE_LABELS[m.role]}
                        </Badge>
                      </div>

                      <div className="mt-4 space-y-1.5 text-xs text-muted-foreground">
                        <div className="flex items-center gap-2 truncate">
                          <Mail className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{m.email}</span>
                        </div>
                        {m.phone && (
                          <div className="flex items-center gap-2">
                            <Phone className="h-3.5 w-3.5 shrink-0" />
                            <span>{m.phone}</span>
                          </div>
                        )}
                      </div>

                      <div className="mt-4 flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2 text-xs">
                        <span className="text-muted-foreground">Assigned Tasks</span>
                        <span className="font-semibold tabular-nums">
                          {completedCount}/{assigned.length} completed
                        </span>
                      </div>
                    </CardContent>

                    <div className="flex items-center justify-between border-t border-border px-4 py-2.5">
                      <Button variant="ghost" size="sm" onClick={() => setViewingMember(m)}>
                        <Eye className="h-3.5 w-3.5" />
                        Profile
                      </Button>
                      {canEdit && (
                        <div className="flex items-center gap-1">
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEditModal(m)} title="Edit">
                            <Edit className="h-3.5 w-3.5" />
                          </Button>
                          {m.uid !== currentUser?.uid && (
                            <>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                onClick={() => handleToggleActive(m)}
                                title={m.isActive ? "Deactivate" : "Activate"}
                              >
                                {m.isActive ? <UserX className="h-3.5 w-3.5 text-amber-600" /> : <UserCheck className="h-3.5 w-3.5 text-emerald-600" />}
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-red-600 hover:text-red-600"
                                onClick={() => setDeleteTarget(m)}
                                title="Delete"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
      </div>

      {/* Add Team Member Modal */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Add Team Member</DialogTitle>
            <DialogDescription>
              Create login credentials and a staff profile. The user can sign in immediately with this email and password.
            </DialogDescription>
          </DialogHeader>

          {createdCredentials ? (
            <div className="space-y-4 rounded-xl border border-orange-500/30 bg-orange-500/5 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-orange-600">
                <Check className="h-4 w-4" />
                Account Created
              </div>
              <p className="text-xs text-muted-foreground">
                Share these login credentials securely with <strong>{createdCredentials.name}</strong>. They can change their password later from their Profile page.
              </p>
              <div className="rounded-lg border border-border bg-card p-3 font-mono text-xs space-y-1">
                <div>Email: {createdCredentials.email}</div>
                <div>Password: {createdCredentials.password}</div>
                <div>Role: {ROLE_LABELS[createdCredentials.role]} · {createdCredentials.department}</div>
              </div>
              <DialogFooter>
                <Button
                  variant="outline"
                  onClick={() => {
                    navigator.clipboard.writeText(
                      `WeGoVroom HQ Login Credentials\nEmail: ${createdCredentials.email}\nPassword: ${createdCredentials.password}`
                    );
                    toast.success("Copied to clipboard.");
                  }}
                >
                  <Copy className="h-4 w-4" />
                  Copy Credentials
                </Button>
                <Button onClick={() => setAddOpen(false)}>Done</Button>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={handleCreateMember} className="space-y-3.5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Full Name</Label>
                  <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Neha Gupta" required />
                </div>
                <div className="space-y-1.5">
                  <Label>Work Email</Label>
                  <Input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="neha@wegovroom.com" required />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label>Initial Password (min 8 chars)</Label>
                  <button
                    type="button"
                    onClick={() => {
                      setNewPassword(generateInitialPassword());
                      setShowNewPassword(true);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-orange-500 hover:underline"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Generate strong password
                  </button>
                </div>
                <div className="relative">
                  <Input
                    type={showNewPassword ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter or generate a password"
                    minLength={8}
                    required
                    className="pr-10 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                    title={showNewPassword ? "Hide password" : "Show password"}
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Department</Label>
                  <Select value={newDept} onValueChange={(v: DepartmentName) => setNewDept(v)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DEPARTMENTS.map((d) => (
                        <SelectItem key={d} value={d}>
                          {d}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Role</Label>
                  <Select value={newRole} onValueChange={(v: Role) => setNewRole(v)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {isSuperAdmin(currentUser) && <SelectItem value="super_admin">Super Admin</SelectItem>}
                      <SelectItem value="admin">Admin</SelectItem>
                      <SelectItem value="team_lead">Team Lead</SelectItem>
                      <SelectItem value="team_member">Team Member</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Designation</Label>
                  <Input value={newDesig} onChange={(e) => setNewDesig(e.target.value)} placeholder="Operations Lead" required />
                </div>
                <div className="space-y-1.5">
                  <Label>Phone</Label>
                  <Input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="+91 98..." />
                </div>
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={savingMember}>
                  {savingMember ? "Creating..." : "Create Member Account"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit Team Member Modal */}
      <Dialog open={Boolean(editingMember)} onOpenChange={(open) => !open && setEditingMember(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Team Member</DialogTitle>
            <DialogDescription>Update role, department, contact info, or responsibilities.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="flex items-center gap-4">
              <Avatar className="h-14 w-14 border border-border">
                {editForm.avatarUrl && <AvatarImage src={editForm.avatarUrl} alt={editForm.name} />}
                <AvatarFallback>{getInitials(editForm.name)}</AvatarFallback>
              </Avatar>
              <div>
                <Label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingAvatar ? "Uploading..." : "Upload Photo"}
                  <input type="file" accept="image/*" className="hidden" onChange={handleAvatarUpload} disabled={uploadingAvatar} />
                </Label>
                <p className="mt-1 text-[11px] text-muted-foreground">PNG or JPG up to 5 MB.</p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Full Name</Label>
                <Input value={editForm.name} onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))} required />
              </div>
              <div className="space-y-1.5">
                <Label>Phone</Label>
                <Input value={editForm.phone} onChange={(e) => setEditForm((p) => ({ ...p, phone: e.target.value }))} />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Department</Label>
                <Select
                  value={editForm.department}
                  onValueChange={(v: DepartmentName) => setEditForm((p) => ({ ...p, department: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DEPARTMENTS.map((d) => (
                      <SelectItem key={d} value={d}>
                        {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Role</Label>
                <Select value={editForm.role} onValueChange={(v: Role) => setEditForm((p) => ({ ...p, role: v }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {isSuperAdmin(currentUser) && <SelectItem value="super_admin">Super Admin</SelectItem>}
                    <SelectItem value="admin">Admin</SelectItem>
                    <SelectItem value="team_lead">Team Lead</SelectItem>
                    <SelectItem value="team_member">Team Member</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Designation</Label>
                <Input value={editForm.designation} onChange={(e) => setEditForm((p) => ({ ...p, designation: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>Joining Date</Label>
                <Input type="date" value={editForm.joiningDate} onChange={(e) => setEditForm((p) => ({ ...p, joiningDate: e.target.value }))} />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Responsibilities</Label>
              <Textarea
                value={editForm.responsibilities}
                onChange={(e) => setEditForm((p) => ({ ...p, responsibilities: e.target.value }))}
                placeholder="Key operational responsibilities..."
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditingMember(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingEdit}>
                {savingEdit ? "Saving..." : "Save Changes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Profile View Modal */}
      <Dialog open={Boolean(viewingMember)} onOpenChange={(open) => !open && setViewingMember(null)}>
        <DialogContent className="max-w-lg">
          {viewingMember && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-3">
                  <Avatar className="h-12 w-12">
                    {viewingMember.avatarUrl && <AvatarImage src={viewingMember.avatarUrl} alt={viewingMember.name} />}
                    <AvatarFallback>{getInitials(viewingMember.name)}</AvatarFallback>
                  </Avatar>
                  <div>
                    <DialogTitle>{viewingMember.name}</DialogTitle>
                    <DialogDescription>
                      {viewingMember.designation} · {viewingMember.department}
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <div className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/30 p-3.5 text-xs">
                  <div>
                    <p className="text-muted-foreground">Email</p>
                    <p className="font-medium break-all">{viewingMember.email}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Phone</p>
                    <p className="font-medium">{viewingMember.phone || "—"}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Role</p>
                    <p className="font-medium">{ROLE_LABELS[viewingMember.role]}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Joining Date</p>
                    <p className="font-medium">{formatDate(viewingMember.joiningDate)}</p>
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Responsibilities</h4>
                  <p className="mt-1 text-xs leading-relaxed text-foreground/90">
                    {viewingMember.responsibilities || "No responsibilities documented yet."}
                  </p>
                </div>

                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Assigned Tasks ({memberTasks(viewingMember.uid).length})
                  </h4>
                  <div className="mt-2 max-h-44 space-y-2 overflow-y-auto">
                    {memberTasks(viewingMember.uid).length === 0 ? (
                      <p className="text-xs text-muted-foreground">No tasks assigned to this member.</p>
                    ) : (
                      memberTasks(viewingMember.uid).map((t) => (
                        <div key={t.id} className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs">
                          <span className="truncate pr-2 font-medium">{t.title}</span>
                          <Badge variant={t.status === "Completed" ? "success" : "orange"}>{t.status}</Badge>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Remove Team Member"
        description={`Are you sure you want to remove ${deleteTarget?.name} from WeGoVroom HQ?`}
        confirmLabel="Remove Member"
        loading={deleting}
        onConfirm={handleDeleteMember}
      />
    </div>
  );
}
