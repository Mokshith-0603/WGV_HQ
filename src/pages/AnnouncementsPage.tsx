import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Check, Edit, Megaphone, Pin, Plus, Trash2 } from "lucide-react";
import { addDoc, arrayUnion, collection, deleteDoc, doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { toast } from "sonner";
import { db } from "@/lib/firebase";
import { useAuth } from "@/contexts/AuthContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { canManageAnnouncements, isAdminOrAbove } from "@/lib/rbac";
import { createNotification, logActivity } from "@/lib/audit";
import { formatDateTime } from "@/lib/utils";
import { DEPARTMENTS, type Announcement, type DepartmentName } from "@/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton, Switch } from "@/components/ui/primitives";
import { ConfirmDialog, EmptyState, PageHeader } from "@/components/ui/shared";

export function AnnouncementsPage() {
  const { member: currentUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: announcements, loading } = useFirestoreCollection<Announcement>("announcements", [], Boolean(currentUser));

  const [deptFilter, setDeptFilter] = useState("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [form, setForm] = useState({
    title: "",
    description: "",
    department: "All" as DepartmentName | "All",
    pinned: false,
  });
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Announcement | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canManage = canManageAnnouncements(currentUser);

  useEffect(() => {
    if (searchParams.get("new") === "1" && canManage) {
      openCreateModal();
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, canManage]);

  const sortedAnnouncements = useMemo(() => {
    return announcements
      .filter((a) => {
        if (deptFilter !== "all" && a.department !== deptFilter) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
        return tb - ta;
      });
  }, [announcements, deptFilter]);

  const openCreateModal = () => {
    setEditing(null);
    setForm({ title: "", description: "", department: "All", pinned: false });
    setFormOpen(true);
  };

  const openEditModal = (a: Announcement) => {
    setEditing(a);
    setForm({
      title: a.title,
      description: a.description,
      department: a.department,
      pinned: a.pinned,
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !form.title.trim()) {
      toast.error("Announcement title is required.");
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateDoc(doc(db, "announcements", editing.id), {
          title: form.title.trim(),
          description: form.description.trim(),
          department: form.department,
          pinned: form.pinned,
          updatedAt: serverTimestamp(),
        });
        await logActivity({
          actor: currentUser,
          actionType: "update",
          entityType: "announcement",
          entityId: editing.id,
          entityTitle: form.title.trim(),
          summary: `Updated announcement "${form.title.trim()}"`,
        });
        toast.success("Announcement updated.");
      } else {
        const docRef = await addDoc(collection(db, "announcements"), {
          title: form.title.trim(),
          description: form.description.trim(),
          department: form.department,
          pinned: form.pinned,
          authorId: currentUser.uid,
          authorName: currentUser.name,
          readBy: [currentUser.uid],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logActivity({
          actor: currentUser,
          actionType: "create",
          entityType: "announcement",
          entityId: docRef.id,
          entityTitle: form.title.trim(),
          summary: `Published announcement "${form.title.trim()}" (${form.department})`,
        });
        await createNotification({
          recipientId: "all",
          department: form.department === "All" ? null : form.department,
          type: "announcement",
          title: `Announcement: ${form.title.trim()}`,
          message: form.description.trim().slice(0, 120),
          link: "/announcements",
        });
        toast.success("Announcement published.");
      }
      setFormOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save announcement.");
    } finally {
      setSaving(false);
    }
  };

  const markAsRead = async (a: Announcement) => {
    if (!currentUser || (a.readBy ?? []).includes(currentUser.uid)) return;
    await updateDoc(doc(db, "announcements", a.id), {
      readBy: arrayUnion(currentUser.uid),
    }).catch(() => {});
  };

  const handleDelete = async () => {
    if (!currentUser || !deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, "announcements", deleteTarget.id));
      await logActivity({
        actor: currentUser,
        actionType: "delete",
        entityType: "announcement",
        entityId: deleteTarget.id,
        entityTitle: deleteTarget.title,
        summary: `Deleted announcement "${deleteTarget.title}"`,
      });
      toast.success("Announcement deleted.");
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
        title="Announcements"
        description="Company-wide and department broadcasts with pinned updates and read tracking."
        actions={
          <div className="flex items-center gap-2">
            <Select value={deptFilter} onValueChange={setDeptFilter}>
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Feeds</SelectItem>
                <SelectItem value="All">Company-Wide</SelectItem>
                {DEPARTMENTS.map((d) => (
                  <SelectItem key={d} value={d}>
                    {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {canManage && (
              <Button onClick={openCreateModal}>
                <Plus className="h-4 w-4" />
                New Announcement
              </Button>
            )}
          </div>
        }
      />

      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : sortedAnnouncements.length === 0 ? (
        <EmptyState
          icon={<Megaphone className="h-5 w-5" />}
          title="No announcements yet"
          description="Publish team updates, release notices, or department memos."
        />
      ) : (
        <div className="space-y-4">
          {sortedAnnouncements.map((a) => {
            const isRead = currentUser ? (a.readBy ?? []).includes(currentUser.uid) : true;
            const canEditThis = canManage && (isAdminOrAbove(currentUser) || a.authorId === currentUser?.uid);
            return (
              <Card
                key={a.id}
                onClick={() => markAsRead(a)}
                className={a.pinned ? "border-orange-500/40 bg-orange-500/[0.02]" : ""}
              >
                <CardContent className="p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {a.pinned && (
                          <Badge variant="orange">
                            <Pin className="h-3 w-3" />
                            Pinned
                          </Badge>
                        )}
                        <Badge variant="outline">{a.department === "All" ? "Company-Wide" : a.department}</Badge>
                        {!isRead && <Badge variant="default">Unread</Badge>}
                      </div>
                      <h3 className="text-base font-semibold">{a.title}</h3>
                      <p className="whitespace-pre-wrap text-sm text-muted-foreground leading-relaxed">{a.description}</p>
                      <p className="text-xs text-muted-foreground">
                        Posted by <span className="font-medium text-foreground">{a.authorName}</span> ·{" "}
                        {formatDateTime(a.createdAt)} · {(a.readBy ?? []).length} read
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {!isRead && (
                        <Button variant="outline" size="sm" onClick={() => markAsRead(a)}>
                          <Check className="h-3.5 w-3.5" />
                          Mark Read
                        </Button>
                      )}
                      {canEditThis && (
                        <>
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEditModal(a)}>
                            <Edit className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-red-600" onClick={() => setDeleteTarget(a)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Announcement" : "Publish Announcement"}</DialogTitle>
            <DialogDescription>Send a company-wide or department-specific announcement.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-3.5">
            <div className="space-y-1.5">
              <Label>Title</Label>
              <Input value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} required />
            </div>
            <div className="space-y-1.5">
              <Label>Message</Label>
              <Textarea value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} required />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Audience</Label>
                <Select
                  value={form.department}
                  onValueChange={(v: DepartmentName | "All") => setForm((p) => ({ ...p, department: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All">All Teams (Company-Wide)</SelectItem>
                    {DEPARTMENTS.map((d) => (
                      <SelectItem key={d} value={d}>
                        {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2 mt-5">
                <Label htmlFor="pin-switch" className="cursor-pointer">
                  Pin to top
                </Label>
                <Switch
                  id="pin-switch"
                  checked={form.pinned}
                  onCheckedChange={(checked) => setForm((p) => ({ ...p, pinned: checked }))}
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Publishing..." : editing ? "Save Changes" : "Publish"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete Announcement"
        description={`Delete "${deleteTarget?.title}"?`}
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={handleDelete}
      />
    </div>
  );
}
