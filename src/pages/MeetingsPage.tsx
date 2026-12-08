import { useMemo, useState } from "react";
import {
  ArrowRightCircle,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit,
  Plus,
  Trash2,
  Users,
} from "lucide-react";
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from "firebase/firestore";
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
import { db } from "@/lib/firebase";
import { useAuth } from "@/contexts/AuthContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { canManageMeetings, isAdminOrAbove } from "@/lib/rbac";
import { logActivity, notifyManyUsers } from "@/lib/audit";
import { cn, formatDate, toJsDate } from "@/lib/utils";
import { DEPARTMENTS, type ActionItem, type DepartmentName, type Meeting, type TeamMember } from "@/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton, Tabs, TabsList, TabsTrigger } from "@/components/ui/primitives";
import { ConfirmDialog, EmptyState, PageHeader } from "@/components/ui/shared";

export function MeetingsPage() {
  const { member: currentUser } = useAuth();
  const { data: meetings, loading } = useFirestoreCollection<Meeting>("meetings", [], Boolean(currentUser));
  const { data: teamMembers } = useFirestoreCollection<TeamMember>("teamMembers", [], Boolean(currentUser));

  const [view, setView] = useState<"list" | "calendar">("list");
  const [calendarMonth, setCalendarMonth] = useState(new Date());

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Meeting | null>(null);
  const [form, setForm] = useState({
    title: "",
    agenda: "",
    dateTime: new Date().toISOString().slice(0, 16),
    durationMinutes: 45,
    locationOrLink: "Google Meet",
    department: "All" as DepartmentName | "All",
    participantIds: [] as string[],
    notes: "",
    decisions: "",
  });
  const [saving, setSaving] = useState(false);

  const [activeMeeting, setActiveMeeting] = useState<Meeting | null>(null);
  const [newActionText, setNewActionText] = useState("");
  const [newActionAssignee, setNewActionAssignee] = useState("");

  const [deleteTarget, setDeleteTarget] = useState<Meeting | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canManage = canManageMeetings(currentUser);

  const liveMeeting = useMemo(
    () => (activeMeeting ? meetings.find((m) => m.id === activeMeeting.id) ?? activeMeeting : null),
    [activeMeeting, meetings]
  );

  const sortedMeetings = useMemo(
    () => [...meetings].sort((a, b) => (b.dateTime || "").localeCompare(a.dateTime || "")),
    [meetings]
  );

  const openCreateModal = () => {
    setEditing(null);
    setForm({
      title: "",
      agenda: "",
      dateTime: new Date().toISOString().slice(0, 16),
      durationMinutes: 45,
      locationOrLink: "Google Meet",
      department: "All",
      participantIds: currentUser ? [currentUser.uid] : [],
      notes: "",
      decisions: "",
    });
    setFormOpen(true);
  };

  const openEditModal = (m: Meeting) => {
    setEditing(m);
    setForm({
      title: m.title,
      agenda: m.agenda,
      dateTime: m.dateTime.slice(0, 16),
      durationMinutes: m.durationMinutes,
      locationOrLink: m.locationOrLink,
      department: m.department,
      participantIds: m.participantIds ?? [],
      notes: m.notes || "",
      decisions: m.decisions || "",
    });
    setFormOpen(true);
  };

  const toggleParticipant = (uid: string) => {
    setForm((prev) => ({
      ...prev,
      participantIds: prev.participantIds.includes(uid)
        ? prev.participantIds.filter((id) => id !== uid)
        : [...prev.participantIds, uid],
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !form.title.trim()) {
      toast.error("Meeting title is required.");
      return;
    }
    setSaving(true);
    try {
      const participantNames = form.participantIds.map(
        (id) => teamMembers.find((t) => t.uid === id)?.name ?? "Team Member"
      );

      if (editing) {
        await updateDoc(doc(db, "meetings", editing.id), {
          title: form.title.trim(),
          agenda: form.agenda.trim(),
          dateTime: form.dateTime,
          durationMinutes: Number(form.durationMinutes) || 30,
          locationOrLink: form.locationOrLink.trim(),
          department: form.department,
          participantIds: form.participantIds,
          participantNames,
          notes: form.notes.trim(),
          decisions: form.decisions.trim(),
          updatedAt: serverTimestamp(),
        });
        await logActivity({
          actor: currentUser,
          actionType: "update",
          entityType: "meeting",
          entityId: editing.id,
          entityTitle: form.title.trim(),
          summary: `Updated meeting "${form.title.trim()}"`,
        });
        toast.success("Meeting updated.");
      } else {
        const attendance: Record<string, "present" | "absent" | "pending"> = {};
        form.participantIds.forEach((id) => {
          attendance[id] = "pending";
        });

        const docRef = await addDoc(collection(db, "meetings"), {
          title: form.title.trim(),
          agenda: form.agenda.trim(),
          dateTime: form.dateTime,
          durationMinutes: Number(form.durationMinutes) || 30,
          locationOrLink: form.locationOrLink.trim(),
          department: form.department,
          participantIds: form.participantIds,
          participantNames,
          attendance,
          notes: form.notes.trim(),
          decisions: form.decisions.trim(),
          actionItems: [],
          createdBy: currentUser.uid,
          createdByName: currentUser.name,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await logActivity({
          actor: currentUser,
          actionType: "create",
          entityType: "meeting",
          entityId: docRef.id,
          entityTitle: form.title.trim(),
          summary: `Scheduled meeting "${form.title.trim()}" for ${formatDate(form.dateTime, "dd MMM, hh:mm a")}`,
        });

        const notifyIds = form.participantIds.filter((id) => id !== currentUser.uid);
        if (notifyIds.length > 0) {
          await notifyManyUsers(notifyIds, {
            type: "meeting",
            title: "Meeting Invitation",
            message: `${form.title.trim()} on ${formatDate(form.dateTime, "dd MMM, hh:mm a")}`,
            link: "/meetings",
          });
        }
        toast.success("Meeting scheduled.");
      }
      setFormOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save meeting.");
    } finally {
      setSaving(false);
    }
  };

  const handleAttendance = async (uid: string, status: "present" | "absent" | "pending") => {
    if (!liveMeeting) return;
    await updateDoc(doc(db, "meetings", liveMeeting.id), {
      [`attendance.${uid}`]: status,
      updatedAt: serverTimestamp(),
    });
  };

  const handleAddActionItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveMeeting || !newActionText.trim()) return;
    const assignee = teamMembers.find((m) => m.uid === newActionAssignee);
    const item: ActionItem = {
      id: `${Date.now()}`,
      text: newActionText.trim(),
      assigneeId: assignee?.uid,
      assigneeName: assignee?.name,
      completed: false,
    };
    await updateDoc(doc(db, "meetings", liveMeeting.id), {
      actionItems: [...(liveMeeting.actionItems ?? []), item],
      updatedAt: serverTimestamp(),
    });
    setNewActionText("");
    setNewActionAssignee("");
    toast.success("Action item added.");
  };

  const handleConvertActionToTask = async (item: ActionItem) => {
    if (!currentUser || !liveMeeting || item.convertedTaskId) return;
    try {
      const dueDate = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
      const taskRef = await addDoc(collection(db, "tasks"), {
        title: item.text,
        description: `Follow-up action item from meeting "${liveMeeting.title}" (${formatDate(liveMeeting.dateTime)})`,
        department: liveMeeting.department === "All" ? currentUser.department : liveMeeting.department,
        priority: "Medium",
        status: "To Do",
        startDate: new Date().toISOString().slice(0, 10),
        dueDate,
        assigneeIds: item.assigneeId ? [item.assigneeId] : [],
        assigneeNames: item.assigneeName ? [item.assigneeName] : [],
        progress: 0,
        attachments: [],
        history: [
          {
            action: "created",
            actorId: currentUser.uid,
            actorName: currentUser.name,
            timestamp: new Date().toISOString(),
            details: `Converted from meeting "${liveMeeting.title}"`,
          },
        ],
        createdBy: currentUser.uid,
        createdByName: currentUser.name,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const updatedItems = (liveMeeting.actionItems ?? []).map((a) =>
        a.id === item.id ? { ...a, convertedTaskId: taskRef.id } : a
      );
      await updateDoc(doc(db, "meetings", liveMeeting.id), {
        actionItems: updatedItems,
        updatedAt: serverTimestamp(),
      });

      if (item.assigneeId) {
        await notifyManyUsers([item.assigneeId], {
          type: "task_assigned",
          title: "Action Item Converted to Task",
          message: `"${item.text}" assigned from ${liveMeeting.title}`,
          link: "/tasks",
        });
      }
      toast.success("Converted action item into a live task!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not convert action item.");
    }
  };

  const handleDelete = async () => {
    if (!currentUser || !deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, "meetings", deleteTarget.id));
      await logActivity({
        actor: currentUser,
        actionType: "delete",
        entityType: "meeting",
        entityId: deleteTarget.id,
        entityTitle: deleteTarget.title,
        summary: `Deleted meeting "${deleteTarget.title}"`,
      });
      toast.success("Meeting deleted.");
      if (liveMeeting?.id === deleteTarget.id) setActiveMeeting(null);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Permission denied.");
    } finally {
      setDeleting(false);
    }
  };

  const calendarDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(calendarMonth), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(calendarMonth), { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end });
  }, [calendarMonth]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Meetings & Calendar"
        description="Coordinate syncs, track attendance, record decisions, and convert action items to tasks."
        actions={
          <div className="flex items-center gap-2">
            <Tabs value={view} onValueChange={(v) => setView(v as "list" | "calendar")}>
              <TabsList>
                <TabsTrigger value="list">List</TabsTrigger>
                <TabsTrigger value="calendar">Calendar</TabsTrigger>
              </TabsList>
            </Tabs>
            {canManage && (
              <Button onClick={openCreateModal}>
                <Plus className="h-4 w-4" />
                Schedule Meeting
              </Button>
            )}
          </div>
        }
      />

      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : sortedMeetings.length === 0 ? (
        <EmptyState
          icon={<CalendarDays className="h-5 w-5" />}
          title="No meetings scheduled"
          description="Schedule department syncs, product reviews, or sprint standups."
        />
      ) : view === "list" ? (
        <div className="grid gap-4 md:grid-cols-2">
          {sortedMeetings.map((m) => (
            <Card key={m.id} className="transition-colors hover:border-orange-500/40">
              <CardContent className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge variant="orange">{m.department === "All" ? "All Teams" : m.department}</Badge>
                      <span className="text-xs text-muted-foreground">{m.durationMinutes} min</span>
                    </div>
                    <h3 className="mt-2 text-base font-semibold">{m.title}</h3>
                  </div>
                  <div className="flex gap-1">
                    {canManage && (
                      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEditModal(m)}>
                        <Edit className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {(isAdminOrAbove(currentUser) || m.createdBy === currentUser?.uid) && (
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-red-600" onClick={() => setDeleteTarget(m)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>

                <p className="text-xs text-muted-foreground line-clamp-2">{m.agenda || "No agenda specified."}</p>

                <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-orange-500" />
                    {formatDate(m.dateTime, "dd MMM yyyy · hh:mm a")}
                  </span>
                  <span className="flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" />
                    {m.participantIds?.length ?? 0} participants
                  </span>
                </div>

                <div className="flex items-center justify-between border-t border-border pt-3">
                  <span className="text-xs text-muted-foreground">
                    {m.actionItems?.length ?? 0} action item(s)
                  </span>
                  <Button size="sm" variant="outline" onClick={() => setActiveMeeting(m)}>
                    Open Minutes & Actions
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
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
              const dayMeetings = sortedMeetings.filter((m) => {
                const d = toJsDate(m.dateTime);
                return d ? isSameDay(d, day) : false;
              });
              return (
                <div key={day.toISOString()} className={cn("min-h-[100px] p-2", !isSameMonth(day, calendarMonth) && "bg-muted/30")}>
                  <div className="mb-1 text-right text-xs font-medium">{format(day, "d")}</div>
                  <div className="space-y-1">
                    {dayMeetings.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setActiveMeeting(m)}
                        className="block w-full truncate rounded bg-zinc-900 px-1.5 py-0.5 text-left text-[11px] font-medium text-white dark:bg-orange-500"
                      >
                        {formatDate(m.dateTime, "HH:mm")} {m.title}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Create / Edit Meeting */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Meeting" : "Schedule Meeting"}</DialogTitle>
            <DialogDescription>Invite participants, set agenda, and record meeting notes.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Meeting Title</Label>
                <Input value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} required />
              </div>
              <div className="space-y-1.5">
                <Label>Department</Label>
                <Select value={form.department} onValueChange={(v: DepartmentName | "All") => setForm((p) => ({ ...p, department: v }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All">All Teams</SelectItem>
                    {DEPARTMENTS.map((d) => (
                      <SelectItem key={d} value={d}>
                        {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Date & Time</Label>
                <Input type="datetime-local" value={form.dateTime} onChange={(e) => setForm((p) => ({ ...p, dateTime: e.target.value }))} required />
              </div>
              <div className="space-y-1.5">
                <Label>Duration (minutes)</Label>
                <Input
                  type="number"
                  min={10}
                  value={form.durationMinutes}
                  onChange={(e) => setForm((p) => ({ ...p, durationMinutes: Number(e.target.value) }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Location / Meet Link</Label>
                <Input value={form.locationOrLink} onChange={(e) => setForm((p) => ({ ...p, locationOrLink: e.target.value }))} />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Agenda</Label>
              <Textarea value={form.agenda} onChange={(e) => setForm((p) => ({ ...p, agenda: e.target.value }))} />
            </div>

            <div className="space-y-1.5">
              <Label>Participants ({form.participantIds.length} selected)</Label>
              <div className="max-h-32 overflow-y-auto rounded-lg border border-border p-2 grid gap-1.5 sm:grid-cols-2">
                {teamMembers.map((m) => {
                  const selected = form.participantIds.includes(m.uid);
                  return (
                    <button
                      key={m.uid}
                      type="button"
                      onClick={() => toggleParticipant(m.uid)}
                      className={cn(
                        "rounded-md px-2.5 py-1.5 text-left text-xs transition-colors",
                        selected ? "bg-orange-500 text-white" : "hover:bg-muted"
                      )}
                    >
                      {m.name} ({m.department})
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Meeting Notes</Label>
                <Textarea value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>Decisions Taken</Label>
                <Textarea value={form.decisions} onChange={(e) => setForm((p) => ({ ...p, decisions: e.target.value }))} />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : editing ? "Save Changes" : "Schedule"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Minutes, Attendance & Action Items Modal */}
      <Dialog open={Boolean(liveMeeting)} onOpenChange={(open) => !open && setActiveMeeting(null)}>
        <DialogContent className="max-w-2xl">
          {liveMeeting && (
            <>
              <DialogHeader>
                <DialogTitle>{liveMeeting.title}</DialogTitle>
                <DialogDescription>
                  {formatDate(liveMeeting.dateTime, "dd MMM yyyy, hh:mm a")} · {liveMeeting.locationOrLink}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 text-xs">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border border-border bg-muted/30 p-3">
                    <p className="font-semibold uppercase tracking-wider text-muted-foreground">Notes</p>
                    <p className="mt-1 whitespace-pre-wrap">{liveMeeting.notes || "No meeting notes yet."}</p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/30 p-3">
                    <p className="font-semibold uppercase tracking-wider text-muted-foreground">Decisions Taken</p>
                    <p className="mt-1 whitespace-pre-wrap">{liveMeeting.decisions || "No decisions logged yet."}</p>
                  </div>
                </div>

                {/* Attendance */}
                <div>
                  <p className="mb-2 font-semibold uppercase tracking-wider text-muted-foreground">Attendance</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(liveMeeting.participantIds ?? []).map((uid, idx) => {
                      const name = liveMeeting.participantNames?.[idx] ?? "Member";
                      const att = liveMeeting.attendance?.[uid] ?? "pending";
                      return (
                        <div key={uid} className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
                          <span className="font-medium">{name}</span>
                          <div className="flex gap-1">
                            {(["present", "absent"] as const).map((st) => (
                              <button
                                key={st}
                                type="button"
                                onClick={() => handleAttendance(uid, st)}
                                className={cn(
                                  "rounded px-2 py-0.5 capitalize",
                                  att === st ? (st === "present" ? "bg-emerald-500 text-white" : "bg-red-500 text-white") : "bg-muted"
                                )}
                              >
                                {st}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Follow-up Action Items */}
                <div>
                  <p className="mb-2 font-semibold uppercase tracking-wider text-muted-foreground">
                    Follow-up Action Items
                  </p>
                  <div className="space-y-2">
                    {(liveMeeting.actionItems ?? []).map((item) => (
                      <div key={item.id} className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
                        <div>
                          <p className="font-medium">{item.text}</p>
                          {item.assigneeName && <p className="text-muted-foreground">Owner: {item.assigneeName}</p>}
                        </div>
                        {item.convertedTaskId ? (
                          <Badge variant="success">
                            <CheckCircle2 className="h-3 w-3" />
                            Converted to Task
                          </Badge>
                        ) : (
                          canManage && (
                            <Button size="sm" variant="outline" onClick={() => handleConvertActionToTask(item)}>
                              <ArrowRightCircle className="h-3.5 w-3.5 text-orange-500" />
                              Convert to Task
                            </Button>
                          )
                        )}
                      </div>
                    ))}
                  </div>

                  {canManage && (
                    <form onSubmit={handleAddActionItem} className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                      <Input
                        placeholder="Add follow-up action item..."
                        value={newActionText}
                        onChange={(e) => setNewActionText(e.target.value)}
                      />
                      <Select value={newActionAssignee} onValueChange={setNewActionAssignee}>
                        <SelectTrigger className="sm:w-44">
                          <SelectValue placeholder="Assignee" />
                        </SelectTrigger>
                        <SelectContent>
                          {teamMembers.map((m) => (
                            <SelectItem key={m.uid} value={m.uid}>
                              {m.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button type="submit" size="sm" disabled={!newActionText.trim()}>
                        Add
                      </Button>
                    </form>
                  )}
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete Meeting"
        description={`Delete "${deleteTarget?.title}"?`}
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={handleDelete}
      />
    </div>
  );
}
