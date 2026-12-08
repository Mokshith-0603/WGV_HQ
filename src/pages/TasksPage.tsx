import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  AlertCircle,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  Edit,
  List,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Send,
  Trash2,
} from "lucide-react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns";
import { toast } from "sonner";
import { db, storage } from "@/lib/firebase";
import { useAuth } from "@/contexts/AuthContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import {
  allowedDepartmentsForAssignment,
  canCreateTask,
  canDeleteTask,
  canEditTaskFull,
  canUpdateTaskStatus,
} from "@/lib/rbac";
import { logActivity, notifyManyUsers } from "@/lib/audit";
import { cn, formatBytes, formatDate, formatRelativeTime, isTaskOverdue, toJsDate } from "@/lib/utils";
import {
  DEPARTMENTS,
  type DepartmentName,
  type FileAttachment,
  type Milestone,
  type Task,
  type TaskComment,
  type TaskPriority,
  type TaskStatus,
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

const STATUSES: TaskStatus[] = ["To Do", "In Progress", "On Hold", "Completed"];
const PRIORITIES: TaskPriority[] = ["Low", "Medium", "High", "Urgent"];

function priorityVariant(p: TaskPriority): "secondary" | "warning" | "orange" | "destructive" {
  if (p === "Urgent") return "destructive";
  if (p === "High") return "orange";
  if (p === "Medium") return "warning";
  return "secondary";
}

function statusVariant(s: TaskStatus): "secondary" | "orange" | "warning" | "success" {
  if (s === "Completed") return "success";
  if (s === "In Progress") return "orange";
  if (s === "On Hold") return "warning";
  return "secondary";
}

export function TasksPage() {
  const { member: currentUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: tasks, loading } = useFirestoreCollection<Task>("tasks", [], Boolean(currentUser));
  const { data: teamMembers } = useFirestoreCollection<TeamMember>("teamMembers", [], Boolean(currentUser));
  const { data: comments } = useFirestoreCollection<TaskComment>("taskComments", [], Boolean(currentUser));
  const { data: milestones } = useFirestoreCollection<Milestone>("milestones", [], Boolean(currentUser));

  const [viewMode, setViewMode] = useState<"kanban" | "table" | "calendar">("kanban");
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState<string>("all");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [sortBy, setSortBy] = useState<"dueDate" | "priority" | "updated">("dueDate");
  const [calendarMonth, setCalendarMonth] = useState(new Date());

  // Create / Edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [form, setForm] = useState({
    title: "",
    description: "",
    department: "Operations" as DepartmentName,
    priority: "Medium" as TaskPriority,
    status: "To Do" as TaskStatus,
    startDate: new Date().toISOString().slice(0, 10),
    dueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    assigneeIds: [] as string[],
    progress: 0,
    milestoneId: "",
  });
  const [saving, setSaving] = useState(false);

  // Task detail modal (comments, attachments, history, progress)
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [commentText, setCommentText] = useState("");
  const [postingComment, setPostingComment] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState(false);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  useEffect(() => {
    if (searchParams.get("new") === "1" && canCreateTask(currentUser)) {
      openCreateModal();
      setSearchParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, currentUser]);

  // Keep activeTask synced with live snapshot
  const liveActiveTask = useMemo(
    () => (activeTask ? tasks.find((t) => t.id === activeTask.id) ?? activeTask : null),
    [activeTask, tasks]
  );

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const prioWeight: Record<TaskPriority, number> = { Urgent: 4, High: 3, Medium: 2, Low: 1 };
    return tasks
      .filter((t) => {
        if (deptFilter !== "all" && t.department !== deptFilter) return false;
        if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
        if (statusFilter !== "all" && t.status !== statusFilter) return false;
        if (overdueOnly && !isTaskOverdue(t.dueDate, t.status)) return false;
        if (q) {
          return (
            t.title.toLowerCase().includes(q) ||
            t.description.toLowerCase().includes(q) ||
            t.department.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "priority") return prioWeight[b.priority] - prioWeight[a.priority];
        if (sortBy === "updated") {
          const ta = (a.updatedAt as { seconds?: number })?.seconds ?? 0;
          const tb = (b.updatedAt as { seconds?: number })?.seconds ?? 0;
          return tb - ta;
        }
        return (a.dueDate || "9999").localeCompare(b.dueDate || "9999");
      });
  }, [tasks, search, deptFilter, priorityFilter, statusFilter, overdueOnly, sortBy]);

  const activeMembers = useMemo(() => teamMembers.filter((m) => m.isActive), [teamMembers]);

  const memberNameMap = useMemo(() => {
    const map = new Map<string, string>();
    teamMembers.forEach((m) => map.set(m.uid, m.name));
    return map;
  }, [teamMembers]);

  const openCreateModal = () => {
    const allowedDepts = allowedDepartmentsForAssignment(currentUser);
    setEditingTask(null);
    setForm({
      title: "",
      description: "",
      department: allowedDepts[0] ?? "Operations",
      priority: "Medium",
      status: "To Do",
      startDate: new Date().toISOString().slice(0, 10),
      dueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      assigneeIds: [],
      progress: 0,
      milestoneId: "",
    });
    setFormOpen(true);
  };

  const openEditModal = (t: Task) => {
    setEditingTask(t);
    setForm({
      title: t.title,
      description: t.description,
      department: t.department,
      priority: t.priority,
      status: t.status,
      startDate: t.startDate,
      dueDate: t.dueDate,
      assigneeIds: t.assigneeIds ?? [],
      progress: t.progress ?? 0,
      milestoneId: t.milestoneId ?? "",
    });
    setFormOpen(true);
  };

  const toggleAssignee = (uid: string) => {
    setForm((prev) => ({
      ...prev,
      assigneeIds: prev.assigneeIds.includes(uid)
        ? prev.assigneeIds.filter((id) => id !== uid)
        : [...prev.assigneeIds, uid],
    }));
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    if (!form.title.trim()) {
      toast.error("Task title is required.");
      return;
    }
    if (form.startDate && form.dueDate && form.dueDate < form.startDate) {
      toast.error("Due date cannot be earlier than start date.");
      return;
    }

    setSaving(true);
    try {
      const assigneeNames = form.assigneeIds.map((id) => memberNameMap.get(id) ?? "Staff");
      const effectiveProgress = form.status === "Completed" ? 100 : form.progress;
      const nowIso = new Date().toISOString();

      if (editingTask) {
        const nextHistory = [
          ...(editingTask.history ?? []),
          {
            action: "updated",
            actorId: currentUser.uid,
            actorName: currentUser.name,
            timestamp: nowIso,
            details: `Status: ${form.status}, Progress: ${effectiveProgress}%`,
          },
        ];
        await updateDoc(doc(db, "tasks", editingTask.id), {
          title: form.title.trim(),
          description: form.description.trim(),
          department: form.department,
          priority: form.priority,
          status: form.status,
          startDate: form.startDate,
          dueDate: form.dueDate,
          assigneeIds: form.assigneeIds,
          assigneeNames,
          progress: effectiveProgress,
          milestoneId: form.milestoneId || null,
          history: nextHistory,
          completedAt: form.status === "Completed" ? nowIso : null,
          updatedAt: serverTimestamp(),
        });

        await logActivity({
          actor: currentUser,
          actionType: editingTask.status !== form.status ? "status_change" : "update",
          entityType: "task",
          entityId: editingTask.id,
          entityTitle: form.title.trim(),
          summary: `Updated task "${form.title.trim()}" (${form.status})`,
        });

        const newAssignees = form.assigneeIds.filter((id) => !editingTask.assigneeIds.includes(id));
        if (newAssignees.length > 0) {
          await notifyManyUsers(newAssignees, {
            type: "task_assigned",
            title: "Task Assigned",
            message: `${currentUser.name} assigned you to "${form.title.trim()}"`,
            link: "/tasks",
          });
        }
        toast.success("Task updated.");
      } else {
        const docRef = await addDoc(collection(db, "tasks"), {
          title: form.title.trim(),
          description: form.description.trim(),
          department: form.department,
          priority: form.priority,
          status: form.status,
          startDate: form.startDate,
          dueDate: form.dueDate,
          assigneeIds: form.assigneeIds,
          assigneeNames,
          progress: effectiveProgress,
          milestoneId: form.milestoneId || null,
          attachments: [],
          history: [
            {
              action: "created",
              actorId: currentUser.uid,
              actorName: currentUser.name,
              timestamp: nowIso,
              details: `Created in ${form.department} with ${form.priority} priority`,
            },
          ],
          createdBy: currentUser.uid,
          createdByName: currentUser.name,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          completedAt: form.status === "Completed" ? nowIso : null,
        });

        await logActivity({
          actor: currentUser,
          actionType: "create",
          entityType: "task",
          entityId: docRef.id,
          entityTitle: form.title.trim(),
          summary: `Created task "${form.title.trim()}" for ${form.department}`,
        });

        if (form.assigneeIds.length > 0) {
          await notifyManyUsers(form.assigneeIds, {
            type: "task_assigned",
            title: "New Task Assignment",
            message: `${currentUser.name} assigned "${form.title.trim()}" (Due ${formatDate(form.dueDate)})`,
            link: "/tasks",
          });
        }
        toast.success("Task created.");
      }

      setFormOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save task.");
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (task: Task, newStatus: TaskStatus) => {
    if (!currentUser) return;
    if (!canUpdateTaskStatus(currentUser, task)) {
      toast.error("You do not have permission to update this task.");
      return;
    }
    if (task.status === newStatus) return;

    const nowIso = new Date().toISOString();
    const newProgress = newStatus === "Completed" ? 100 : newStatus === "To Do" ? 0 : Math.max(task.progress || 25, 25);

    try {
      await updateDoc(doc(db, "tasks", task.id), {
        status: newStatus,
        progress: newProgress,
        completedAt: newStatus === "Completed" ? nowIso : null,
        history: [
          ...(task.history ?? []),
          {
            action: "status_change",
            actorId: currentUser.uid,
            actorName: currentUser.name,
            timestamp: nowIso,
            details: `${task.status} → ${newStatus}`,
          },
        ],
        updatedAt: serverTimestamp(),
      });

      await logActivity({
        actor: currentUser,
        actionType: "status_change",
        entityType: "task",
        entityId: task.id,
        entityTitle: task.title,
        summary: `Moved "${task.title}" from ${task.status} to ${newStatus}`,
      });

      const recipients = [task.createdBy, ...task.assigneeIds].filter((uid) => uid !== currentUser.uid);
      if (recipients.length > 0) {
        await notifyManyUsers(recipients, {
          type: "task_updated",
          title: "Task Status Updated",
          message: `${currentUser.name} moved "${task.title}" to ${newStatus}`,
          link: "/tasks",
        });
      }
      toast.success(`Task moved to ${newStatus}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update task status.");
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over) return;
    const taskId = String(active.id);
    const targetStatus = String(over.id) as TaskStatus;
    if (!STATUSES.includes(targetStatus)) return;
    const task = tasks.find((t) => t.id === taskId);
    if (task) {
      handleStatusChange(task, targetStatus);
    }
  };

  const handleProgressUpdate = async (task: Task, newProgress: number) => {
    if (!currentUser || !canUpdateTaskStatus(currentUser, task)) return;
    const nowIso = new Date().toISOString();
    const autoStatus: TaskStatus = newProgress === 100 ? "Completed" : task.status === "To Do" && newProgress > 0 ? "In Progress" : task.status;
    try {
      await updateDoc(doc(db, "tasks", task.id), {
        progress: newProgress,
        status: autoStatus,
        completedAt: autoStatus === "Completed" ? nowIso : null,
        updatedAt: serverTimestamp(),
      });
      toast.success("Progress updated.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update progress.");
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !liveActiveTask || !commentText.trim()) return;
    setPostingComment(true);
    try {
      await addDoc(collection(db, "taskComments"), {
        taskId: liveActiveTask.id,
        authorId: currentUser.uid,
        authorName: currentUser.name,
        authorAvatar: currentUser.avatarUrl ?? "",
        body: commentText.trim(),
        createdAt: serverTimestamp(),
      });
      setCommentText("");
      const recipients = [liveActiveTask.createdBy, ...liveActiveTask.assigneeIds].filter((id) => id !== currentUser.uid);
      if (recipients.length > 0) {
        await notifyManyUsers(recipients, {
          type: "task_updated",
          title: "New Task Comment",
          message: `${currentUser.name} commented on "${liveActiveTask.title}"`,
          link: "/tasks",
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to post comment.");
    } finally {
      setPostingComment(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !currentUser || !liveActiveTask) return;
    if (file.size > 20 * 1024 * 1024) {
      toast.error("Attachment must be under 20 MB.");
      return;
    }
    setUploadingFile(true);
    try {
      const storagePath = `task-attachments/${liveActiveTask.id}/${Date.now()}_${file.name}`;
      const fileRef = ref(storage, storagePath);
      await uploadBytes(fileRef, file);
      const url = await getDownloadURL(fileRef);
      const attachment: FileAttachment = {
        name: file.name,
        url,
        path: storagePath,
        size: file.size,
        contentType: file.type || "application/octet-stream",
        uploadedBy: currentUser.name,
        uploadedAt: new Date().toISOString(),
      };
      await updateDoc(doc(db, "tasks", liveActiveTask.id), {
        attachments: [...(liveActiveTask.attachments ?? []), attachment],
        updatedAt: serverTimestamp(),
      });
      toast.success("Attachment uploaded.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to upload file.");
    } finally {
      setUploadingFile(false);
      e.target.value = "";
    }
  };

  const handleDeleteTask = async () => {
    if (!currentUser || !deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, "tasks", deleteTarget.id));
      await logActivity({
        actor: currentUser,
        actionType: "delete",
        entityType: "task",
        entityId: deleteTarget.id,
        entityTitle: deleteTarget.title,
        summary: `Deleted task "${deleteTarget.title}"`,
      });
      toast.success("Task deleted.");
      if (liveActiveTask?.id === deleteTarget.id) setActiveTask(null);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Permission denied.");
    } finally {
      setDeleting(false);
    }
  };

  const activeTaskComments = useMemo(() => {
    if (!liveActiveTask) return [];
    return comments
      .filter((c) => c.taskId === liveActiveTask.id)
      .sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
        return ta - tb;
      });
  }, [comments, liveActiveTask]);

  const calendarDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(calendarMonth), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(calendarMonth), { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end });
  }, [calendarMonth]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Task Management"
        description="Assign, track, and complete team deliverables across Kanban, Table, and Calendar views."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Tabs value={viewMode} onValueChange={(v) => setViewMode(v as "kanban" | "table" | "calendar")}>
              <TabsList>
                <TabsTrigger value="kanban" className="gap-1.5">
                  <Columns3 className="h-3.5 w-3.5" />
                  Kanban
                </TabsTrigger>
                <TabsTrigger value="table" className="gap-1.5">
                  <List className="h-3.5 w-3.5" />
                  Table
                </TabsTrigger>
                <TabsTrigger value="calendar" className="gap-1.5">
                  <CalendarIcon className="h-3.5 w-3.5" />
                  Calendar
                </TabsTrigger>
              </TabsList>
            </Tabs>
            {canCreateTask(currentUser) && (
              <Button onClick={openCreateModal}>
                <Plus className="h-4 w-4" />
                Create Task
              </Button>
            )}
          </div>
        }
      />

      {/* Filters */}
      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search tasks..." className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>

          <Select value={deptFilter} onValueChange={setDeptFilter}>
            <SelectTrigger>
              <SelectValue placeholder="Department" />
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

          <Select value={priorityFilter} onValueChange={setPriorityFilter}>
            <SelectTrigger>
              <SelectValue placeholder="Priority" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Priorities</SelectItem>
              {PRIORITIES.map((p) => (
                <SelectItem key={p} value={p}>
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger>
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              {STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant={overdueOnly ? "destructive" : "outline"}
              size="sm"
              className="w-full"
              onClick={() => setOverdueOnly((v) => !v)}
            >
              <AlertCircle className="h-3.5 w-3.5" />
              {overdueOnly ? "Overdue Only" : "Filter Overdue"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <div className="grid gap-4 md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-80 w-full" />
          ))}
        </div>
      ) : viewMode === "kanban" ? (
        <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {STATUSES.map((status) => {
              const colTasks = filteredTasks.filter((t) => t.status === status);
              return (
                <KanbanColumn key={status} status={status} count={colTasks.length}>
                  {colTasks.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                      No tasks in {status}
                    </div>
                  ) : (
                    colTasks.map((t) => (
                      <DraggableTaskCard
                        key={t.id}
                        task={t}
                        canDrag={canUpdateTaskStatus(currentUser, t)}
                        onOpen={() => setActiveTask(t)}
                      />
                    ))
                  )}
                </KanbanColumn>
              );
            })}
          </div>
        </DndContext>
      ) : viewMode === "table" ? (
        <Card>
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <span className="text-xs font-medium text-muted-foreground">{filteredTasks.length} tasks shown</span>
            <Select value={sortBy} onValueChange={(v: "dueDate" | "priority" | "updated") => setSortBy(v)}>
              <SelectTrigger className="h-8 w-44 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="dueDate">Sort by Due Date</SelectItem>
                <SelectItem value="priority">Sort by Priority</SelectItem>
                <SelectItem value="updated">Sort by Recently Updated</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {filteredTasks.length === 0 ? (
            <div className="p-6">
              <EmptyState title="No tasks match filters" description="Create a new task or adjust your search filters." />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="px-4 py-3 font-medium">Task</th>
                    <th className="px-4 py-3 font-medium">Department</th>
                    <th className="px-4 py-3 font-medium">Priority</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Progress</th>
                    <th className="px-4 py-3 font-medium">Due Date</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredTasks.map((t) => {
                    const overdue = isTaskOverdue(t.dueDate, t.status);
                    return (
                      <tr key={t.id} className="hover:bg-muted/40">
                        <td className="px-4 py-3">
                          <button type="button" onClick={() => setActiveTask(t)} className="text-left font-medium hover:text-orange-500">
                            {t.title}
                          </button>
                          <p className="text-xs text-muted-foreground">
                            {(t.assigneeNames ?? []).join(", ") || "Unassigned"}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-xs">{t.department}</td>
                        <td className="px-4 py-3">
                          <Badge variant={priorityVariant(t.priority)}>{t.priority}</Badge>
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={statusVariant(t.status)}>{t.status}</Badge>
                        </td>
                        <td className="px-4 py-3 w-32">
                          <div className="flex items-center gap-2">
                            <Progress value={t.progress} className="h-1.5" />
                            <span className="text-xs tabular-nums">{t.progress}%</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <span className={cn(overdue && "font-semibold text-red-600")}>
                            {formatDate(t.dueDate)} {overdue && "· Overdue"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex gap-1">
                            {canEditTaskFull(currentUser, t) && (
                              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEditModal(t)}>
                                <Edit className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {canDeleteTask(currentUser, t) && (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-red-600"
                                onClick={() => setDeleteTarget(t)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        /* Calendar View */
        <Card>
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <h3 className="text-sm font-semibold">{format(calendarMonth, "MMMM yyyy")}</h3>
            <div className="flex items-center gap-1.5">
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setCalendarMonth((m) => subMonths(m, 1))}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="sm" onClick={() => setCalendarMonth(new Date())}>
                Today
              </Button>
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setCalendarMonth((m) => addMonths(m, 1))}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-7 border-b border-border text-center text-xs font-medium text-muted-foreground">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
              <div key={day} className="py-2">
                {day}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-border">
            {calendarDays.map((day) => {
              const dayTasks = filteredTasks.filter((t) => {
                const due = toJsDate(t.dueDate);
                return due ? isSameDay(due, day) : false;
              });
              const inMonth = isSameMonth(day, calendarMonth);
              return (
                <div
                  key={day.toISOString()}
                  className={cn("min-h-[104px] p-2", !inMonth && "bg-muted/30 text-muted-foreground/50")}
                >
                  <div className="mb-1 text-right text-xs font-medium">{format(day, "d")}</div>
                  <div className="space-y-1">
                    {dayTasks.slice(0, 3).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setActiveTask(t)}
                        className="block w-full truncate rounded bg-orange-500/15 px-1.5 py-0.5 text-left text-[11px] font-medium text-orange-700 dark:text-orange-300 hover:bg-orange-500/25"
                      >
                        {t.title}
                      </button>
                    ))}
                    {dayTasks.length > 3 && (
                      <div className="text-[10px] text-muted-foreground">+{dayTasks.length - 3} more</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Create / Edit Task Modal */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingTask ? "Edit Task" : "Create New Task"}</DialogTitle>
            <DialogDescription>Assign owners, deadlines, priority, and milestone linkage.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveTask} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Task Title</Label>
              <Input
                value={form.title}
                onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                placeholder="e.g. Complete driver license verification batch"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Detailed requirements and acceptance criteria..."
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Department</Label>
                <Select value={form.department} onValueChange={(v: DepartmentName) => setForm((p) => ({ ...p, department: v }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {allowedDepartmentsForAssignment(currentUser).map((d) => (
                      <SelectItem key={d} value={d}>
                        {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
                <Select value={form.status} onValueChange={(v: TaskStatus) => setForm((p) => ({ ...p, status: v }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Start Date</Label>
                <Input type="date" value={form.startDate} onChange={(e) => setForm((p) => ({ ...p, startDate: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>Due Date</Label>
                <Input type="date" value={form.dueDate} onChange={(e) => setForm((p) => ({ ...p, dueDate: e.target.value }))} required />
              </div>
              <div className="space-y-1.5">
                <Label>Linked Milestone</Label>
                <Select
                  value={form.milestoneId || "none"}
                  onValueChange={(v) => setForm((p) => ({ ...p, milestoneId: v === "none" ? "" : v }))}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Optional" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {milestones.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Assign Team Members ({form.assigneeIds.length} selected)</Label>
              <div className="max-h-36 overflow-y-auto rounded-lg border border-border p-2 grid gap-1.5 sm:grid-cols-2">
                {activeMembers.map((m) => {
                  const selected = form.assigneeIds.includes(m.uid);
                  return (
                    <button
                      key={m.uid}
                      type="button"
                      onClick={() => toggleAssignee(m.uid)}
                      className={cn(
                        "flex items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors",
                        selected ? "bg-orange-500 text-white" : "hover:bg-muted"
                      )}
                    >
                      <span className="truncate font-medium">{m.name}</span>
                      <span className={cn("text-[10px]", selected ? "text-orange-100" : "text-muted-foreground")}>
                        {m.department}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : editingTask ? "Save Changes" : "Create Task"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Task Details Drawer / Modal */}
      <Dialog open={Boolean(liveActiveTask)} onOpenChange={(open) => !open && setActiveTask(null)}>
        <DialogContent className="max-w-2xl">
          {liveActiveTask && (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={priorityVariant(liveActiveTask.priority)}>{liveActiveTask.priority}</Badge>
                  <Badge variant={statusVariant(liveActiveTask.status)}>{liveActiveTask.status}</Badge>
                  <Badge variant="outline">{liveActiveTask.department}</Badge>
                  {isTaskOverdue(liveActiveTask.dueDate, liveActiveTask.status) && (
                    <Badge variant="destructive">Overdue</Badge>
                  )}
                </div>
                <DialogTitle className="mt-2">{liveActiveTask.title}</DialogTitle>
                <DialogDescription>
                  Due {formatDate(liveActiveTask.dueDate)} · Created by {liveActiveTask.createdByName}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-5 text-sm">
                <p className="whitespace-pre-wrap rounded-lg border border-border bg-muted/30 p-3 text-xs leading-relaxed">
                  {liveActiveTask.description || "No detailed description provided."}
                </p>

                {/* Status & Progress controls */}
                {canUpdateTaskStatus(currentUser, liveActiveTask) && (
                  <div className="grid gap-4 rounded-xl border border-border p-3.5 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label>Quick Status Update</Label>
                      <Select
                        value={liveActiveTask.status}
                        onValueChange={(v: TaskStatus) => handleStatusChange(liveActiveTask, v)}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {STATUSES.map((s) => (
                            <SelectItem key={s} value={s}>
                              {s}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Label>Progress</Label>
                        <span className="text-xs font-semibold tabular-nums">{liveActiveTask.progress}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={10}
                        value={liveActiveTask.progress}
                        onChange={(e) => handleProgressUpdate(liveActiveTask, Number(e.target.value))}
                        className="w-full accent-orange-500"
                      />
                    </div>
                  </div>
                )}

                {/* Attachments */}
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      <Paperclip className="h-3.5 w-3.5" />
                      Attachments ({liveActiveTask.attachments?.length ?? 0})
                    </h4>
                    <Label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted">
                      {uploadingFile ? "Uploading..." : "+ Attach File"}
                      <input type="file" className="hidden" onChange={handleFileUpload} disabled={uploadingFile} />
                    </Label>
                  </div>
                  {(liveActiveTask.attachments ?? []).length === 0 ? (
                    <p className="text-xs text-muted-foreground">No attachments uploaded.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {liveActiveTask.attachments.map((att, idx) => (
                        <a
                          key={idx}
                          href={att.url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs hover:bg-muted/50"
                        >
                          <span className="truncate font-medium">{att.name}</span>
                          <span className="flex items-center gap-2 text-muted-foreground">
                            {formatBytes(att.size)}
                            <Download className="h-3.5 w-3.5 text-orange-500" />
                          </span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>

                {/* Comments */}
                <div>
                  <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    <MessageSquare className="h-3.5 w-3.5" />
                    Discussion ({activeTaskComments.length})
                  </h4>
                  <div className="max-h-44 space-y-2 overflow-y-auto rounded-lg border border-border p-3">
                    {activeTaskComments.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No comments yet. Start the discussion below.</p>
                    ) : (
                      activeTaskComments.map((c) => (
                        <div key={c.id} className="rounded-lg bg-muted/50 px-3 py-2 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">{c.authorName}</span>
                            <span className="text-[10px] text-muted-foreground">{formatRelativeTime(c.createdAt)}</span>
                          </div>
                          <p className="mt-1">{c.body}</p>
                        </div>
                      ))
                    )}
                  </div>
                  <form onSubmit={handleAddComment} className="mt-2 flex gap-2">
                    <Input
                      placeholder="Write a comment..."
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                    />
                    <Button type="submit" size="sm" disabled={postingComment || !commentText.trim()}>
                      <Send className="h-3.5 w-3.5" />
                    </Button>
                  </form>
                </div>

                {/* History */}
                <div>
                  <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Task History
                  </h4>
                  <div className="max-h-28 space-y-1 overflow-y-auto text-xs text-muted-foreground">
                    {(liveActiveTask.history ?? []).map((h, i) => (
                      <div key={i}>
                        <span className="font-medium text-foreground">{h.actorName}</span> · {h.details || h.action} ·{" "}
                        {formatRelativeTime(h.timestamp)}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <DialogFooter className="justify-between">
                <div>
                  {canDeleteTask(currentUser, liveActiveTask) && (
                    <Button variant="destructive" size="sm" onClick={() => setDeleteTarget(liveActiveTask)}>
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete Task
                    </Button>
                  )}
                </div>
                <div className="flex gap-2">
                  {canEditTaskFull(currentUser, liveActiveTask) && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setActiveTask(null);
                        openEditModal(liveActiveTask);
                      }}
                    >
                      <Edit className="h-3.5 w-3.5" />
                      Edit Task
                    </Button>
                  )}
                  <Button size="sm" onClick={() => setActiveTask(null)}>
                    Close
                  </Button>
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete Task"
        description={`Delete "${deleteTarget?.title}" permanently? This action cannot be undone.`}
        confirmLabel="Delete Task"
        loading={deleting}
        onConfirm={handleDeleteTask}
      />
    </div>
  );
}

function KanbanColumn({
  status,
  count,
  children,
}: {
  status: TaskStatus;
  count: number;
  children: React.ReactNode;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: status });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex flex-col rounded-xl border border-border bg-muted/30 p-3 min-h-[420px] transition-colors",
        isOver && "border-orange-500 bg-orange-500/[0.04]"
      )}
    >
      <div className="mb-3 flex items-center justify-between px-1">
        <span className="text-xs font-semibold uppercase tracking-wider">{status}</span>
        <Badge variant="outline">{count}</Badge>
      </div>
      <div className="space-y-2.5 flex-1">{children}</div>
    </div>
  );
}

function DraggableTaskCard({
  task,
  canDrag,
  onOpen,
}: {
  task: Task;
  canDrag: boolean;
  onOpen: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: task.id,
    disabled: !canDrag,
  });

  const style = transform
    ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` }
    : undefined;

  const overdue = isTaskOverdue(task.dueDate, task.status);

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      onClick={onOpen}
      className={cn(
        "cursor-pointer rounded-xl border border-border bg-card p-3.5 shadow-sm transition-all hover:border-orange-500/50",
        isDragging && "z-50 opacity-80 shadow-xl ring-2 ring-orange-500"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <Badge variant={priorityVariant(task.priority)} className="text-[10px]">
          {task.priority}
        </Badge>
        <span className="text-[11px] text-muted-foreground">{task.department}</span>
      </div>

      <h4 className="mt-2 text-sm font-semibold leading-snug">{task.title}</h4>

      <div className="mt-3 flex items-center gap-2">
        <Progress value={task.progress} className="h-1.5" />
        <span className="text-[11px] font-medium tabular-nums text-muted-foreground">{task.progress}%</span>
      </div>

      <div className="mt-3 flex items-center justify-between text-[11px] text-muted-foreground">
        <span className="truncate max-w-[140px]">
          {(task.assigneeNames ?? []).join(", ") || "Unassigned"}
        </span>
        <span className={cn(overdue && "font-semibold text-red-600")}>
          {formatDate(task.dueDate, "dd MMM")}
          {overdue && " !"}
        </span>
      </div>
    </div>
  );
}
