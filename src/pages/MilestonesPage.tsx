import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CalendarClock, Edit, Flag, List, Plus, Trash2 } from "lucide-react";
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { differenceInDays } from "date-fns";
import { toast } from "sonner";
import { db } from "@/lib/firebase";
import { useAuth } from "@/contexts/AuthContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { canDeleteMilestones, canManageMilestones } from "@/lib/rbac";
import { createNotification, logActivity } from "@/lib/audit";
import { formatDate, toJsDate } from "@/lib/utils";
import {
  DEPARTMENTS,
  type DepartmentName,
  type Milestone,
  type MilestoneStatus,
  type Task,
  type TaskPriority,
  type TeamMember,
} from "@/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress, Skeleton, Tabs, TabsList, TabsTrigger } from "@/components/ui/primitives";
import { ConfirmDialog, EmptyState, PageHeader } from "@/components/ui/shared";

const MILESTONE_STATUSES: MilestoneStatus[] = ["Planned", "In Progress", "Completed", "Delayed"];
const PRIORITIES: TaskPriority[] = ["Low", "Medium", "High", "Urgent"];

export function MilestonesPage() {
  const { member: currentUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: milestones, loading } = useFirestoreCollection<Milestone>("milestones", [], Boolean(currentUser));
  const { data: teamMembers } = useFirestoreCollection<TeamMember>("teamMembers", [], Boolean(currentUser));
  const { data: tasks } = useFirestoreCollection<Task>("tasks", [], Boolean(currentUser));

  const [view, setView] = useState<"timeline" | "grid">("timeline");
  const [statusFilter, setStatusFilter] = useState("all");

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Milestone | null>(null);
  const [form, setForm] = useState({
    title: "",
    description: "",
    department: "Development" as DepartmentName,
    ownerId: "",
    targetDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    priority: "High" as TaskPriority,
    progress: 0,
    status: "Planned" as MilestoneStatus,
  });
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Milestone | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canManage = canManageMilestones(currentUser);

  useEffect(() => {
    if (searchParams.get("new") === "1" && canManage) {
      openCreateModal();
      setSearchParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, canManage]);

  const sortedMilestones = useMemo(() => {
    return milestones
      .filter((m) => statusFilter === "all" || m.status === statusFilter)
      .sort((a, b) => (a.targetDate || "9999").localeCompare(b.targetDate || "9999"));
  }, [milestones, statusFilter]);

  const upcomingReminders = useMemo(() => {
    const today = new Date();
    return milestones.filter((m) => {
      if (m.status === "Completed") return false;
      const d = toJsDate(m.targetDate);
      if (!d) return false;
      return differenceInDays(d, today) <= 7;
    });
  }, [milestones]);

  const openCreateModal = () => {
    setEditing(null);
    setForm({
      title: "",
      description: "",
      department: currentUser?.department ?? "Development",
      ownerId: currentUser?.uid ?? "",
      targetDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
      priority: "High",
      progress: 0,
      status: "Planned",
    });
    setFormOpen(true);
  };

  const openEditModal = (m: Milestone) => {
    setEditing(m);
    setForm({
      title: m.title,
      description: m.description,
      department: m.department,
      ownerId: m.ownerId,
      targetDate: m.targetDate,
      priority: m.priority,
      progress: m.progress,
      status: m.status,
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !form.title.trim()) {
      toast.error("Milestone title is required.");
      return;
    }
    setSaving(true);
    try {
      const owner = teamMembers.find((t) => t.uid === form.ownerId);
      const ownerName = owner?.name ?? currentUser.name;
      const effectiveProgress = form.status === "Completed" ? 100 : Number(form.progress) || 0;

      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        department: form.department,
        ownerId: form.ownerId || currentUser.uid,
        ownerName,
        targetDate: form.targetDate,
        priority: form.priority,
        progress: effectiveProgress,
        status: form.status,
        relatedTaskIds: tasks.filter((t) => editing && t.milestoneId === editing.id).map((t) => t.id),
        updatedAt: serverTimestamp(),
      };

      if (editing) {
        await updateDoc(doc(db, "milestones", editing.id), payload);
        await logActivity({
          actor: currentUser,
          actionType: "update",
          entityType: "milestone",
          entityId: editing.id,
          entityTitle: form.title.trim(),
          summary: `Updated milestone "${form.title.trim()}" (${effectiveProgress}% · ${form.status})`,
        });
        toast.success("Milestone updated.");
      } else {
        const docRef = await addDoc(collection(db, "milestones"), {
          ...payload,
          createdBy: currentUser.uid,
          createdAt: serverTimestamp(),
        });
        await logActivity({
          actor: currentUser,
          actionType: "create",
          entityType: "milestone",
          entityId: docRef.id,
          entityTitle: form.title.trim(),
          summary: `Created milestone "${form.title.trim()}" targeting ${formatDate(form.targetDate)}`,
        });
        await createNotification({
          recipientId: "all",
          department: form.department,
          type: "milestone",
          title: "New Milestone Scheduled",
          message: `"${form.title.trim()}" targets ${formatDate(form.targetDate)}`,
          link: "/milestones",
        });
        toast.success("Milestone created.");
      }
      setFormOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save milestone.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!currentUser || !deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, "milestones", deleteTarget.id));
      await logActivity({
        actor: currentUser,
        actionType: "delete",
        entityType: "milestone",
        entityId: deleteTarget.id,
        entityTitle: deleteTarget.title,
        summary: `Deleted milestone "${deleteTarget.title}"`,
      });
      toast.success("Milestone deleted.");
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Permission denied.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Upcoming Milestones"
        description="Track WeGoVroom product launches, fleet targets, and operational deadlines."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                {MILESTONE_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Tabs value={view} onValueChange={(v) => setView(v as "timeline" | "grid")}>
              <TabsList>
                <TabsTrigger value="timeline" className="gap-1.5">
                  <CalendarClock className="h-3.5 w-3.5" />
                  Timeline
                </TabsTrigger>
                <TabsTrigger value="grid" className="gap-1.5">
                  <List className="h-3.5 w-3.5" />
                  Cards
                </TabsTrigger>
              </TabsList>
            </Tabs>
            {canManage && (
              <Button onClick={openCreateModal}>
                <Plus className="h-4 w-4" />
                Add Milestone
              </Button>
            )}
          </div>
        }
      />

      {/* Upcoming Deadline Reminders */}
      {upcomingReminders.length > 0 && (
        <div className="rounded-xl border border-orange-500/30 bg-orange-500/5 px-4 py-3 text-xs">
          <p className="font-semibold text-orange-600 dark:text-orange-400">
            Deadline Reminders ({upcomingReminders.length} due within 7 days or overdue)
          </p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {upcomingReminders.map((m) => (
              <Badge key={m.id} variant="orange">
                {m.title} · {formatDate(m.targetDate)}
              </Badge>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : sortedMilestones.length === 0 ? (
        <EmptyState
          icon={<Flag className="h-5 w-5" />}
          title="No milestones defined"
          description="Create milestones such as launching v2.0, driver verification campaigns, or user growth goals."
        />
      ) : view === "timeline" ? (
        <div className="relative space-y-4 pl-6 before:absolute before:bottom-2 before:left-2.5 before:top-2 before:w-px before:bg-border">
          {sortedMilestones.map((m) => {
            const linkedTasks = tasks.filter((t) => t.milestoneId === m.id);
            return (
              <div key={m.id} className="relative">
                <span className="absolute -left-[21px] top-5 h-3.5 w-3.5 rounded-full border-2 border-background bg-orange-500" />
                <Card>
                  <CardContent className="p-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={m.status === "Completed" ? "success" : m.status === "Delayed" ? "destructive" : "orange"}>
                            {m.status}
                          </Badge>
                          <Badge variant="outline">{m.department}</Badge>
                          <Badge variant="secondary">{m.priority}</Badge>
                        </div>
                        <h3 className="text-base font-semibold">{m.title}</h3>
                        <p className="text-xs text-muted-foreground">{m.description}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-medium text-muted-foreground">Target: {formatDate(m.targetDate)}</span>
                        {canManage && (
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEditModal(m)}>
                            <Edit className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {canDeleteMilestones(currentUser) && (
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-red-600" onClick={() => setDeleteTarget(m)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex-1 space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">Owner: {m.ownerName}</span>
                          <span className="font-semibold tabular-nums">{m.progress}%</span>
                        </div>
                        <Progress value={m.progress} className="h-2" />
                      </div>
                      <span className="text-xs text-muted-foreground shrink-0">
                        {linkedTasks.length} linked task{linkedTasks.length === 1 ? "" : "s"}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sortedMilestones.map((m) => (
            <Card key={m.id}>
              <CardContent className="p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <Badge variant={m.status === "Completed" ? "success" : m.status === "Delayed" ? "destructive" : "orange"}>
                    {m.status}
                  </Badge>
                  <span className="text-xs text-muted-foreground">{formatDate(m.targetDate)}</span>
                </div>
                <h3 className="text-base font-semibold">{m.title}</h3>
                <p className="text-xs text-muted-foreground line-clamp-2">{m.description}</p>
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span>{m.ownerName}</span>
                    <span className="font-semibold">{m.progress}%</span>
                  </div>
                  <Progress value={m.progress} className="h-2" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Modal */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Milestone" : "Create Milestone"}</DialogTitle>
            <DialogDescription>Set target dates, ownership, and completion percentage.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-3.5">
            <div className="space-y-1.5">
              <Label>Milestone Title</Label>
              <Input
                value={form.title}
                onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                placeholder="e.g. Reach 1,000 verified drivers"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Department</Label>
                <Select value={form.department} onValueChange={(v: DepartmentName) => setForm((p) => ({ ...p, department: v }))}>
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
                <Label>Responsible Owner</Label>
                <Select value={form.ownerId} onValueChange={(v) => setForm((p) => ({ ...p, ownerId: v }))}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select owner" />
                  </SelectTrigger>
                  <SelectContent>
                    {teamMembers.map((t) => (
                      <SelectItem key={t.uid} value={t.uid}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Target Date</Label>
                <Input type="date" value={form.targetDate} onChange={(e) => setForm((p) => ({ ...p, targetDate: e.target.value }))} required />
              </div>
              <div className="space-y-1.5">
                <Label>Priority</Label>
                <Select value={form.priority} onValueChange={(v: TaskPriority) => setForm((p) => ({ ...p, priority: v }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p}>
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Status</Label>
                <Select value={form.status} onValueChange={(v: MilestoneStatus) => setForm((p) => ({ ...p, status: v }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MILESTONE_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between">
                <Label>Progress Percentage</Label>
                <span className="text-xs font-semibold tabular-nums">{form.progress}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={form.progress}
                onChange={(e) => setForm((p) => ({ ...p, progress: Number(e.target.value) }))}
                className="w-full accent-orange-500"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : editing ? "Save Milestone" : "Create Milestone"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete Milestone"
        description={`Delete "${deleteTarget?.title}" permanently?`}
        confirmLabel="Delete Milestone"
        loading={deleting}
        onConfirm={handleDelete}
      />
    </div>
  );
}
