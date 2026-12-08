import { useMemo, useState } from "react";
import { Download, FileText, FolderOpen, Lock, Plus, Search, Trash2, Upload } from "lucide-react";
import { addDoc, collection, deleteDoc, doc, serverTimestamp } from "firebase/firestore";
import { deleteObject, getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { toast } from "sonner";
import { db, storage } from "@/lib/firebase";
import { useAuth } from "@/contexts/AuthContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { canAccessDocument, isAdminOrAbove } from "@/lib/rbac";
import { logActivity } from "@/lib/audit";
import { formatBytes, formatDate } from "@/lib/utils";
import {
  DEPARTMENTS,
  type DepartmentName,
  type DocumentAccessLevel,
  type DocumentCategory,
  type HQDocument,
} from "@/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/primitives";
import { ConfirmDialog, EmptyState, PageHeader } from "@/components/ui/shared";

const FOLDERS: DocumentCategory[] = [
  "Project Documentation",
  "API Documentation",
  "UI/UX Designs",
  "Technical Guides",
  "Meeting Minutes",
  "Release Notes",
];

export function DocumentsPage() {
  const { member: currentUser } = useAuth();
  const { data: documents, loading } = useFirestoreCollection<HQDocument>("documents", [], Boolean(currentUser));

  const [search, setSearch] = useState("");
  const [folderFilter, setFolderFilter] = useState("all");
  const [deptFilter, setDeptFilter] = useState("all");

  const [uploadOpen, setUploadOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState({
    title: "",
    description: "",
    folder: "Project Documentation" as DocumentCategory,
    department: "General" as DepartmentName | "General",
    accessLevel: "all" as DocumentAccessLevel,
  });
  const [uploading, setUploading] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<HQDocument | null>(null);
  const [deleting, setDeleting] = useState(false);

  const accessibleDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents
      .filter((d) => canAccessDocument(currentUser, d))
      .filter((d) => {
        if (folderFilter !== "all" && d.folder !== folderFilter) return false;
        if (deptFilter !== "all" && d.department !== deptFilter) return false;
        if (q) {
          return (
            d.title.toLowerCase().includes(q) ||
            d.fileName.toLowerCase().includes(q) ||
            d.description.toLowerCase().includes(q)
          );
        }
        return true;
      });
  }, [documents, currentUser, folderFilter, deptFilter, search]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !file) {
      toast.error("Choose a file to upload.");
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      toast.error("File size must be under 30 MB.");
      return;
    }
    setUploading(true);
    try {
      const storagePath = `hq-documents/${form.department}/${Date.now()}_${file.name}`;
      const storageRef = ref(storage, storagePath);
      await uploadBytes(storageRef, file);
      const url = await getDownloadURL(storageRef);

      const docRef = await addDoc(collection(db, "documents"), {
        title: form.title.trim() || file.name,
        description: form.description.trim(),
        folder: form.folder,
        department: form.department,
        accessLevel: form.accessLevel,
        fileName: file.name,
        fileUrl: url,
        storagePath,
        fileSize: file.size,
        contentType: file.type || "application/octet-stream",
        uploadedBy: currentUser.uid,
        uploadedByName: currentUser.name,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await logActivity({
        actor: currentUser,
        actionType: "create",
        entityType: "document",
        entityId: docRef.id,
        entityTitle: form.title.trim() || file.name,
        summary: `Uploaded document "${form.title.trim() || file.name}" to ${form.folder}`,
      });

      toast.success("Document uploaded.");
      setUploadOpen(false);
      setFile(null);
      setForm({
        title: "",
        description: "",
        folder: "Project Documentation",
        department: "General",
        accessLevel: "all",
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to upload document.");
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async () => {
    if (!currentUser || !deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.storagePath) {
        await deleteObject(ref(storage, deleteTarget.storagePath)).catch(() => {});
      }
      await deleteDoc(doc(db, "documents", deleteTarget.id));
      await logActivity({
        actor: currentUser,
        actionType: "delete",
        entityType: "document",
        entityId: deleteTarget.id,
        entityTitle: deleteTarget.title,
        summary: `Deleted document "${deleteTarget.title}"`,
      });
      toast.success("Document deleted.");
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
        title="Documents"
        description="Centralized knowledge base, API docs, UI/UX specs, and release notes stored in Firebase Storage."
        actions={
          <Button onClick={() => setUploadOpen(true)}>
            <Plus className="h-4 w-4" />
            Upload Document
          </Button>
        }
      />

      {/* Folder Quick Pills */}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={folderFilter === "all" ? "default" : "outline"} onClick={() => setFolderFilter("all")}>
          All Folders ({documents.filter((d) => canAccessDocument(currentUser, d)).length})
        </Button>
        {FOLDERS.map((folder) => {
          const count = documents.filter((d) => canAccessDocument(currentUser, d) && d.folder === folder).length;
          return (
            <Button
              key={folder}
              size="sm"
              variant={folderFilter === folder ? "default" : "outline"}
              onClick={() => setFolderFilter(folder)}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              {folder} ({count})
            </Button>
          );
        })}
      </div>

      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search documents..." className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select value={deptFilter} onValueChange={setDeptFilter}>
            <SelectTrigger>
              <SelectValue placeholder="All Departments" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Departments</SelectItem>
              <SelectItem value="General">General</SelectItem>
              {DEPARTMENTS.map((d) => (
                <SelectItem key={d} value={d}>
                  {d}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : accessibleDocs.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title="No documents in this folder"
          description="Upload project guides, API references, or meeting minutes to share with your team."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {accessibleDocs.map((d) => {
            const canDelete = isAdminOrAbove(currentUser) || d.uploadedBy === currentUser?.uid;
            return (
              <Card key={d.id} className="flex flex-col justify-between">
                <CardContent className="p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <Badge variant="orange">{d.folder}</Badge>
                    <Badge variant="outline" className="text-[10px]">
                      <Lock className="h-3 w-3" />
                      {d.accessLevel === "all"
                        ? "All Staff"
                        : d.accessLevel === "leads_only"
                        ? "Leads & Admins"
                        : d.department}
                    </Badge>
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold">{d.title}</h3>
                    <p className="mt-1 text-xs text-muted-foreground line-clamp-2">{d.description || d.fileName}</p>
                  </div>
                  <div className="text-[11px] text-muted-foreground space-y-0.5">
                    <p>
                      {d.fileName} · {formatBytes(d.fileSize)}
                    </p>
                    <p>
                      Uploaded by {d.uploadedByName} · {formatDate(d.createdAt)}
                    </p>
                  </div>
                </CardContent>
                <div className="flex items-center justify-between border-t border-border px-4 py-2.5">
                  <a
                    href={d.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    download={d.fileName}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-orange-500 hover:underline"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download
                  </a>
                  {canDelete && (
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-red-600" onClick={() => setDeleteTarget(d)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Upload Document</DialogTitle>
            <DialogDescription>Select folder, department, and role access permissions.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleUpload} className="space-y-3.5">
            <div className="space-y-1.5">
              <Label>Document Title</Label>
              <Input value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} placeholder="e.g. Driver Onboarding SOP" required />
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Folder</Label>
                <Select value={form.folder} onValueChange={(v: DocumentCategory) => setForm((p) => ({ ...p, folder: v }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FOLDERS.map((f) => (
                      <SelectItem key={f} value={f}>
                        {f}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Department</Label>
                <Select value={form.department} onValueChange={(v: DepartmentName | "General") => setForm((p) => ({ ...p, department: v }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="General">General</SelectItem>
                    {DEPARTMENTS.map((d) => (
                      <SelectItem key={d} value={d}>
                        {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Access Level</Label>
                <Select
                  value={form.accessLevel}
                  onValueChange={(v: DocumentAccessLevel) => setForm((p) => ({ ...p, accessLevel: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Staff</SelectItem>
                    <SelectItem value="department">Department Only</SelectItem>
                    <SelectItem value="leads_only">Leads & Admins</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>File (max 30 MB)</Label>
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border p-4 text-xs hover:bg-muted/40">
                <Upload className="h-4 w-4 text-orange-500" />
                <span>{file ? `${file.name} (${formatBytes(file.size)})` : "Click to select file"}</span>
                <input type="file" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </label>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setUploadOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={uploading || !file}>
                {uploading ? "Uploading..." : "Upload Document"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete Document"
        description={`Delete "${deleteTarget?.title}" permanently from Storage and Firestore?`}
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={handleDelete}
      />
    </div>
  );
}
