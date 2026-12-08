import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertTriangle, Download, Edit, MessageSquare, Paperclip, Plus, Search, Send, Trash2 } from "lucide-react";
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { toast } from "sonner";
import { db, storage } from "@/lib/firebase";
import { useAuth } from "@/contexts/AuthContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { isAdminOrAbove, isTeamLeadOrAbove } from "@/lib/rbac";
import { createNotification, logActivity } from "@/lib/audit";
import { formatBytes, formatDate, formatRelativeTime, generateShortCode } from "@/lib/utils";
import {
  DEPARTMENTS,
  type Complaint,
  type ComplaintCategory,
  type ComplaintStatus,
  type DepartmentName,
  type Driver,
  type FileAttachment,
  type TaskPriority,
  type TeamMember,
} from "@/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/primitives";
import { ConfirmDialog, EmptyState, PageHeader } from "@/components/ui/shared";

const CATEGORIES: ComplaintCategory[] = [
  "Driver Conduct",
  "Payment & Fare",
  "App Bug",
  "Safety & Verification",
  "Operations",
  "Other",
];
const STATUSES: ComplaintStatus[] = ["New", "Assigned", "Under Investigation", "Resolved", "Closed"];
const PRIORITIES: TaskPriority[] = ["Low", "Medium", "High", "Urgent"];

export function ComplaintsPage() {
  const { member: currentUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: complaints, loading } = useFirestoreCollection<Complaint>("complaints", [], Boolean(currentUser));
  const { data: teamMembers } = useFirestoreCollection<TeamMember>("teamMembers", [], Boolean(currentUser));
  const { data: drivers } = useFirestoreCollection<Driver>("drivers", [], Boolean(currentUser));

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Complaint | null>(null);
  const [form, setForm] = useState({
    issueCode: "",
    title: "",
    description: "",
    category: "Operations" as ComplaintCategory,
    reportedDate: new Date().toISOString().slice(0, 10),
    priority: "High" as TaskPriority,
    status: "New" as ComplaintStatus,
    department: "Customer Support" as DepartmentName,
    assigneeId: "",
    driverId: "",
    resolutionNotes: "",
  });
  const [saving, setSaving] = useState(false);

  const [activeComplaint, setActiveComplaint] = useState<Complaint | null>(null);
  const [commentText, setCommentText] = useState("");
  const [uploading, setUploading] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Complaint | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      openCreateModal();
      setSearchParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const liveActive = useMemo(
    () => (activeComplaint ? complaints.find((c) => c.id === activeComplaint.id) ?? activeComplaint : null),
    [activeComplaint, complaints]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return complaints
      .filter((c) => {
        if (statusFilter !== "all" && c.status !== statusFilter) return false;
        if (priorityFilter !== "all" && c.priority !== priorityFilter) return false;
        if (q) {
          return (
            c.title.toLowerCase().includes(q) ||
            c.issueCode.toLowerCase().includes(q) ||
            (c.driverName || "").toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => (b.reportedDate || "").localeCompare(a.reportedDate || ""));
  }, [complaints, search, statusFilter, priorityFilter]);

  const openCreateModal = () => {
    setEditing(null);
    setForm({
      issueCode: generateShortCode("CMP"),
      title: "",
      description: "",
      category: "Operations",
      reportedDate: new Date().toISOString().slice(0, 10),
      priority: "High",
      status: "New",
      department: "Customer Support",
      assigneeId: "",
      driverId: "",
      resolutionNotes: "",
    });
    setFormOpen(true);
  };

  const openEditModal = (c: Complaint) => {
    setEditing(c);
    setForm({
      issueCode: c.issueCode,
      title: c.title,
      description: c.description,
      category: c.category,
      reportedDate: c.reportedDate,
      priority: c.priority,
      status: c.status,
      department: c.department,
      assigneeId: c.assigneeId || "",
      driverId: c.driverId || "",
      resolutionNotes: c.resolutionNotes || "",
    });
    setFormOpen(true);
  };

  const canEditComplaint = (c: Complaint) =>
    Boolean(currentUser && (isTeamLeadOrAbove(currentUser) || c.assigneeId === currentUser.uid));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !form.title.trim()) {
      toast.error("Complaint title is required.");
      return;
    }
    setSaving(true);
    try {
      const assignee = teamMembers.find((m) => m.uid === form.assigneeId);
      const driver = drivers.find((d) => d.id === form.driverId);
      const nowIso = new Date().toISOString();

      const payload = {
        issueCode: form.issueCode.trim(),
        title: form.title.trim(),
        description: form.description.trim(),
        category: form.category,
        reportedDate: form.reportedDate,
        priority: form.priority,
        status: form.assigneeId && form.status === "New" ? ("Assigned" as ComplaintStatus) : form.status,
        department: form.department,
        assigneeId: form.assigneeId || null,
        assigneeName: assignee?.name || null,
        driverId: form.driverId || null,
        driverName: driver ? `${driver.name} (${driver.driverCode})` : null,
        resolutionNotes: form.resolutionNotes.trim(),
        updatedAt: serverTimestamp(),
      };

      if (editing) {
        await updateDoc(doc(db, "complaints", editing.id), {
          ...payload,
          history: [
            ...(editing.history ?? []),
            {
              action: "updated",
              actorId: currentUser.uid,
              actorName: currentUser.name,
              timestamp: nowIso,
              details: `Status: ${payload.status}${payload.resolutionNotes ? " · Resolution updated" : ""}`,
            },
          ],
        });
        await logActivity({
          actor: currentUser,
          actionType: editing.status !== payload.status ? "status_change" : "update",
          entityType: "complaint",
          entityId: editing.id,
          entityTitle: `${payload.issueCode} — ${payload.title}`,
          summary: `Updated complaint ${payload.issueCode} (${payload.status})`,
        });
        toast.success("Complaint updated.");
      } else {
        const docRef = await addDoc(collection(db, "complaints"), {
          ...payload,
          attachments: [],
          comments: [],
          history: [
            {
              action: "created",
              actorId: currentUser.uid,
              actorName: currentUser.name,
              timestamp: nowIso,
              details: `Logged ${payload.issueCode} (${payload.priority})`,
            },
          ],
          createdBy: currentUser.uid,
          createdByName: currentUser.name,
          createdAt: serverTimestamp(),
        });
        await logActivity({
          actor: currentUser,
          actionType: "create",
          entityType: "complaint",
          entityId: docRef.id,
          entityTitle: `${payload.issueCode} — ${payload.title}`,
          summary: `Logged complaint ${payload.issueCode}: "${payload.title}"`,
        });
        await createNotification({
          recipientId: payload.assigneeId || "all",
          department: payload.assigneeId ? null : payload.department,
          type: "complaint",
          title: `New Complaint ${payload.issueCode}`,
          message: payload.title,
          link: "/complaints",
        });
        toast.success("Complaint recorded.");
      }
      setFormOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save complaint.");
    } finally {
      setSaving(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !liveActive || !commentText.trim()) return;
    try {
      const nextComment = {
        id: `${Date.now()}`,
        authorId: currentUser.uid,
        authorName: currentUser.name,
        body: commentText.trim(),
        createdAt: new Date().toISOString(),
      };
      await updateDoc(doc(db, "complaints", liveActive.id), {
        comments: [...(liveActive.comments ?? []), nextComment],
        updatedAt: serverTimestamp(),
      });
      setCommentText("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add comment.");
    }
  };

  const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !currentUser || !liveActive) return;
    if (file.size > 20 * 1024 * 1024) {
      toast.error("File must be under 20 MB.");
      return;
    }
    setUploading(true);
    try {
      const storagePath = `complaint-attachments/${liveActive.id}/${Date.now()}_${file.name}`;
      const fileRef = ref(storage, storagePath);
      await uploadBytes(fileRef, file);
      const url = await getDownloadURL(fileRef);
      const att: FileAttachment = {
        name: file.name,
        url,
        path: storagePath,
        size: file.size,
        contentType: file.type || "application/octet-stream",
        uploadedBy: currentUser.name,
        uploadedAt: new Date().toISOString(),
      };
      await updateDoc(doc(db, "complaints", liveActive.id), {
        attachments: [...(liveActive.attachments ?? []), att],
        updatedAt: serverTimestamp(),
      });
      toast.success("Attachment added.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async () => {
    if (!currentUser || !deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, "complaints", deleteTarget.id));
      await logActivity({
        actor: currentUser,
        actionType: "delete",
        entityType: "complaint",
        entityId: deleteTarget.id,
        entityTitle: deleteTarget.issueCode,
        summary: `Deleted complaint ${deleteTarget.issueCode}`,
      });
      toast.success("Complaint deleted.");
      if (liveActive?.id === deleteTarget.id) setActiveComplaint(null);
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
        title="Complaints & Issues"
        description="Log, investigate, and resolve operational, driver, and customer issues."
        actions={
          <Button onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            Log Complaint
          </Button>
        }
      />

      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search issue ID, title, driver..."
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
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
        </CardContent>
      </Card>

      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<AlertTriangle className="h-5 w-5" />}
          title="No complaints logged"
          description="Operational and customer complaints will appear here."
        />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Issue</th>
                  <th className="px-4 py-3 font-medium">Category</th>
                  <th className="px-4 py-3 font-medium">Assignee / Driver</th>
                  <th className="px-4 py-3 font-medium">Priority</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Reported</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-muted/40">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setActiveComplaint(c)}
                        className="text-left font-medium hover:text-orange-500"
                      >
                        <span className="mr-2 font-mono text-xs text-orange-500">{c.issueCode}</span>
                        {c.title}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-xs">{c.category}</td>
                    <td className="px-4 py-3 text-xs">
                      <p>{c.assigneeName || "Unassigned"}</p>
                      {c.driverName && <p className="text-muted-foreground">{c.driverName}</p>}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={c.priority === "Urgent" ? "destructive" : c.priority === "High" ? "orange" : "secondary"}>
                        {c.priority}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          c.status === "Resolved" || c.status === "Closed"
                            ? "success"
                            : c.status === "Under Investigation"
                            ? "orange"
                            : "warning"
                        }
                      >
                        {c.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{formatDate(c.reportedDate)}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1">
                        {canEditComplaint(c) && (
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEditModal(c)}>
                            <Edit className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {isAdminOrAbove(currentUser) && (
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-red-600" onClick={() => setDeleteTarget(c)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Create / Edit Modal */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? `Update ${editing.issueCode}` : "Log Complaint / Issue"}</DialogTitle>
            <DialogDescription>Record issue details, owner, related driver, and resolution status.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Issue ID</Label>
                <Input value={form.issueCode} onChange={(e) => setForm((p) => ({ ...p, issueCode: e.target.value }))} className="font-mono" required />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Title</Label>
                <Input value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} required />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Category</Label>
                <Select value={form.category} onValueChange={(v: ComplaintCategory) => setForm((p) => ({ ...p, category: v }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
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
                <Select value={form.status} onValueChange={(v: ComplaintStatus) => setForm((p) => ({ ...p, status: v }))}>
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
                <Label>Assign Owner</Label>
                <Select
                  value={form.assigneeId || "none"}
                  onValueChange={(v) => setForm((p) => ({ ...p, assigneeId: v === "none" ? "" : v }))}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Unassigned" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Unassigned</SelectItem>
                    {teamMembers.map((m) => (
                      <SelectItem key={m.uid} value={m.uid}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Related Driver</Label>
                <Select
                  value={form.driverId || "none"}
                  onValueChange={(v) => setForm((p) => ({ ...p, driverId: v === "none" ? "" : v }))}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Optional" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {drivers.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.name} ({d.driverCode})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Resolution Notes</Label>
              <Textarea
                value={form.resolutionNotes}
                onChange={(e) => setForm((p) => ({ ...p, resolutionNotes: e.target.value }))}
                placeholder="Investigation findings or resolution summary..."
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : editing ? "Save Changes" : "Submit Complaint"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Complaint Detail Modal */}
      <Dialog open={Boolean(liveActive)} onOpenChange={(open) => !open && setActiveComplaint(null)}>
        <DialogContent className="max-w-2xl">
          {liveActive && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2">
                  <Badge variant="orange" className="font-mono">
                    {liveActive.issueCode}
                  </Badge>
                  <Badge variant="outline">{liveActive.status}</Badge>
                  <Badge variant="secondary">{liveActive.category}</Badge>
                </div>
                <DialogTitle className="mt-1">{liveActive.title}</DialogTitle>
                <DialogDescription>
                  Reported {formatDate(liveActive.reportedDate)} by {liveActive.createdByName}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 text-xs">
                <p className="rounded-lg border border-border bg-muted/30 p-3 text-sm">{liveActive.description || "No description."}</p>

                {liveActive.resolutionNotes && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
                    <p className="font-semibold text-emerald-700 dark:text-emerald-400">Resolution Notes</p>
                    <p className="mt-1">{liveActive.resolutionNotes}</p>
                  </div>
                )}

                {/* Attachments */}
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-muted-foreground">
                      <Paperclip className="h-3.5 w-3.5" />
                      Evidence / Attachments
                    </span>
                    <label className="cursor-pointer rounded-md border border-border px-2.5 py-1 font-medium hover:bg-muted">
                      {uploading ? "Uploading..." : "+ Attach File"}
                      <input type="file" className="hidden" onChange={handleUploadAttachment} disabled={uploading} />
                    </label>
                  </div>
                  {(liveActive.attachments ?? []).map((att, idx) => (
                    <a
                      key={idx}
                      href={att.url}
                      target="_blank"
                      rel="noreferrer"
                      className="mb-1 flex items-center justify-between rounded-lg border border-border px-3 py-2 hover:bg-muted/50"
                    >
                      <span>{att.name}</span>
                      <span className="flex items-center gap-2 text-muted-foreground">
                        {formatBytes(att.size)}
                        <Download className="h-3.5 w-3.5 text-orange-500" />
                      </span>
                    </a>
                  ))}
                </div>

                {/* Comments */}
                <div>
                  <span className="mb-2 flex items-center gap-1.5 font-semibold uppercase tracking-wider text-muted-foreground">
                    <MessageSquare className="h-3.5 w-3.5" />
                    Case Notes ({liveActive.comments?.length ?? 0})
                  </span>
                  <div className="max-h-40 space-y-2 overflow-y-auto rounded-lg border border-border p-3">
                    {(liveActive.comments ?? []).length === 0 ? (
                      <p className="text-muted-foreground">No case notes yet.</p>
                    ) : (
                      liveActive.comments.map((c) => (
                        <div key={c.id} className="rounded bg-muted/50 px-3 py-2">
                          <div className="flex justify-between font-semibold">
                            <span>{c.authorName}</span>
                            <span className="font-normal text-muted-foreground">{formatRelativeTime(c.createdAt)}</span>
                          </div>
                          <p className="mt-1">{c.body}</p>
                        </div>
                      ))
                    )}
                  </div>
                  <form onSubmit={handleAddComment} className="mt-2 flex gap-2">
                    <Input placeholder="Add case update..." value={commentText} onChange={(e) => setCommentText(e.target.value)} />
                    <Button type="submit" size="sm" disabled={!commentText.trim()}>
                      <Send className="h-3.5 w-3.5" />
                    </Button>
                  </form>
                </div>

                {/* History */}
                <div>
                  <span className="font-semibold uppercase tracking-wider text-muted-foreground">Complaint History</span>
                  <div className="mt-1 space-y-1 text-muted-foreground">
                    {(liveActive.history ?? []).map((h, i) => (
                      <div key={i}>
                        {h.actorName}: {h.details} ({formatRelativeTime(h.timestamp)})
                      </div>
                    ))}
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
        title="Delete Complaint"
        description={`Delete complaint ${deleteTarget?.issueCode} permanently?`}
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={handleDelete}
      />
    </div>
  );
}
