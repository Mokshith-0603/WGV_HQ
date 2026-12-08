import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Car,
  Download,
  Edit,
  Eye,
  FileCheck2,
  Lock,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { toast } from "sonner";
import { db, storage } from "@/lib/firebase";
import { useAuth } from "@/contexts/AuthContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { canDeleteDrivers, canManageDrivers, canViewDriverSensitiveDocs } from "@/lib/rbac";
import { logActivity } from "@/lib/audit";
import { formatDate, generateShortCode } from "@/lib/utils";
import type {
  Driver,
  DriverSensitiveDocs,
  DriverStatus,
  VehicleType,
  VerificationStatus,
} from "@/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/primitives";
import { ConfirmDialog, EmptyState, PageHeader } from "@/components/ui/shared";

const VEHICLE_TYPES: VehicleType[] = ["Car", "Cab", "Auto", "Bike", "Bus", "Other"];
const DRIVER_STATUSES: DriverStatus[] = ["Active", "Inactive", "Suspended"];
const VERIFICATION_STATUSES: VerificationStatus[] = ["Pending", "Verified", "Rejected"];

export function DriversPage() {
  const { member: currentUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: drivers, loading } = useFirestoreCollection<Driver>("drivers", [], Boolean(currentUser));

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [verifFilter, setVerifFilter] = useState("all");
  const [vehicleFilter, setVehicleFilter] = useState("all");

  // Add/Edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingDriver, setEditingDriver] = useState<Driver | null>(null);
  const [form, setForm] = useState({
    driverCode: "",
    name: "",
    phone: "",
    email: "",
    vehicle: "",
    vehicleType: "Car" as VehicleType,
    registrationNumber: "",
    licenseVerificationStatus: "Pending" as VerificationStatus,
    verificationStatus: "Pending" as VerificationStatus,
    status: "Active" as DriverStatus,
    registrationDate: new Date().toISOString().slice(0, 10),
    rating: 5,
    city: "",
    notes: "",
  });
  const [saving, setSaving] = useState(false);

  // Driver profile + restricted sensitive docs modal
  const [viewingDriver, setViewingDriver] = useState<Driver | null>(null);
  const [sensitiveDocs, setSensitiveDocs] = useState<DriverSensitiveDocs>({ licenseNumber: "" });
  const [loadingSensitive, setLoadingSensitive] = useState(false);
  const [savingSensitive, setSavingSensitive] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<Driver | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canManage = canManageDrivers(currentUser);
  const canViewSensitive = canViewDriverSensitiveDocs(currentUser);

  useEffect(() => {
    if (searchParams.get("new") === "1" && canManage) {
      openCreateModal();
      setSearchParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, canManage]);

  const filteredDrivers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return drivers
      .filter((d) => {
        if (statusFilter !== "all" && d.status !== statusFilter) return false;
        if (verifFilter !== "all" && d.verificationStatus !== verifFilter) return false;
        if (vehicleFilter !== "all" && d.vehicleType !== vehicleFilter) return false;
        if (q) {
          return (
            d.name.toLowerCase().includes(q) ||
            d.driverCode.toLowerCase().includes(q) ||
            d.phone.toLowerCase().includes(q) ||
            d.registrationNumber.toLowerCase().includes(q) ||
            d.vehicle.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => (b.registrationDate || "").localeCompare(a.registrationDate || ""));
  }, [drivers, search, statusFilter, verifFilter, vehicleFilter]);

  const openCreateModal = () => {
    setEditingDriver(null);
    setForm({
      driverCode: generateShortCode("DRV"),
      name: "",
      phone: "",
      email: "",
      vehicle: "",
      vehicleType: "Car",
      registrationNumber: "",
      licenseVerificationStatus: "Pending",
      verificationStatus: "Pending",
      status: "Active",
      registrationDate: new Date().toISOString().slice(0, 10),
      rating: 5,
      city: "",
      notes: "",
    });
    setFormOpen(true);
  };

  const openEditModal = (d: Driver) => {
    setEditingDriver(d);
    setForm({
      driverCode: d.driverCode,
      name: d.name,
      phone: d.phone,
      email: d.email || "",
      vehicle: d.vehicle,
      vehicleType: d.vehicleType,
      registrationNumber: d.registrationNumber,
      licenseVerificationStatus: d.licenseVerificationStatus,
      verificationStatus: d.verificationStatus,
      status: d.status,
      registrationDate: d.registrationDate,
      rating: d.rating ?? 5,
      city: d.city || "",
      notes: d.notes || "",
    });
    setFormOpen(true);
  };

  const openProfileModal = async (d: Driver) => {
    setViewingDriver(d);
    setSensitiveDocs({ licenseNumber: "" });
    if (!canViewSensitive) return;

    setLoadingSensitive(true);
    try {
      const snap = await getDoc(doc(db, "drivers", d.id, "sensitive", "documents"));
      if (snap.exists()) {
        setSensitiveDocs(snap.data() as DriverSensitiveDocs);
      }
    } catch (err) {
      console.warn("Sensitive docs fetch failed:", err);
    } finally {
      setLoadingSensitive(false);
    }
  };

  const handleSaveDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    if (!form.name.trim() || !form.phone.trim() || !form.registrationNumber.trim()) {
      toast.error("Driver name, phone, and vehicle registration number are required.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        driverCode: form.driverCode.trim(),
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        vehicle: form.vehicle.trim() || form.vehicleType,
        vehicleType: form.vehicleType,
        registrationNumber: form.registrationNumber.trim().toUpperCase(),
        licenseVerificationStatus: form.licenseVerificationStatus,
        verificationStatus: form.verificationStatus,
        status: form.status,
        registrationDate: form.registrationDate,
        rating: Number(form.rating) || 5,
        city: form.city.trim(),
        notes: form.notes.trim(),
        updatedAt: serverTimestamp(),
      };

      if (editingDriver) {
        const verifChanged =
          editingDriver.verificationStatus !== form.verificationStatus ||
          editingDriver.licenseVerificationStatus !== form.licenseVerificationStatus;

        await updateDoc(doc(db, "drivers", editingDriver.id), payload);
        await logActivity({
          actor: currentUser,
          actionType: verifChanged ? "verification" : "update",
          entityType: "driver",
          entityId: editingDriver.id,
          entityTitle: `${form.name.trim()} (${form.driverCode})`,
          summary: verifChanged
            ? `Updated verification status for driver ${form.name.trim()} to ${form.verificationStatus}`
            : `Updated driver record ${form.name.trim()}`,
        });
        toast.success("Driver updated.");
      } else {
        const docRef = await addDoc(collection(db, "drivers"), {
          ...payload,
          createdBy: currentUser.uid,
          createdAt: serverTimestamp(),
        });
        await logActivity({
          actor: currentUser,
          actionType: "create",
          entityType: "driver",
          entityId: docRef.id,
          entityTitle: `${form.name.trim()} (${form.driverCode})`,
          summary: `Registered driver ${form.name.trim()} (${form.registrationNumber.toUpperCase()})`,
        });
        toast.success("Driver registered.");
      }
      setFormOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save driver.");
    } finally {
      setSaving(false);
    }
  };

  const handleSensitiveFileUpload = async (
    field: "license" | "rc" | "insurance" | "identity",
    file: File | undefined
  ) => {
    if (!file || !viewingDriver || !currentUser || !canViewSensitive) return;
    if (file.size > 20 * 1024 * 1024) {
      toast.error("File must be under 20 MB.");
      return;
    }
    setSavingSensitive(true);
    try {
      const storagePath = `driver-documents/${viewingDriver.id}/${field}_${Date.now()}_${file.name}`;
      const fileRef = ref(storage, storagePath);
      await uploadBytes(fileRef, file);
      const url = await getDownloadURL(fileRef);

      const updates: Partial<DriverSensitiveDocs> = {
        [`${field}DocUrl`]: url,
        [`${field}DocPath`]: storagePath,
        reviewedBy: currentUser.name,
        reviewedAt: new Date().toISOString(),
      };
      const merged = { ...sensitiveDocs, ...updates };
      await setDoc(doc(db, "drivers", viewingDriver.id, "sensitive", "documents"), merged, { merge: true });
      setSensitiveDocs(merged);
      await logActivity({
        actor: currentUser,
        actionType: "verification",
        entityType: "driver",
        entityId: viewingDriver.id,
        entityTitle: viewingDriver.name,
        summary: `Uploaded ${field.toUpperCase()} document for driver ${viewingDriver.name}`,
      });
      toast.success(`${field.toUpperCase()} document uploaded.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to upload document.");
    } finally {
      setSavingSensitive(false);
    }
  };

  const handleSaveSensitiveMeta = async () => {
    if (!viewingDriver || !currentUser || !canViewSensitive) return;
    setSavingSensitive(true);
    try {
      await setDoc(
        doc(db, "drivers", viewingDriver.id, "sensitive", "documents"),
        {
          ...sensitiveDocs,
          reviewedBy: currentUser.name,
          reviewedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      toast.success("Verification notes & licence number saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save verification notes.");
    } finally {
      setSavingSensitive(false);
    }
  };

  const handleDeleteDriver = async () => {
    if (!currentUser || !deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, "drivers", deleteTarget.id));
      await logActivity({
        actor: currentUser,
        actionType: "delete",
        entityType: "driver",
        entityId: deleteTarget.id,
        entityTitle: deleteTarget.name,
        summary: `Deleted driver ${deleteTarget.name} (${deleteTarget.driverCode})`,
      });
      toast.success("Driver deleted.");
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
        title="Driver Management"
        description="Manage WeGoVroom fleet drivers, vehicle details, and protected verification records."
        actions={
          canManage && (
            <Button onClick={openCreateModal}>
              <Plus className="h-4 w-4" />
              Add Driver
            </Button>
          )
        }
      />

      {/* Filters */}
      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search name, ID, plate, phone..."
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
              {DRIVER_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={verifFilter} onValueChange={setVerifFilter}>
            <SelectTrigger>
              <SelectValue placeholder="Verification" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Verifications</SelectItem>
              {VERIFICATION_STATUSES.map((v) => (
                <SelectItem key={v} value={v}>
                  {v}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={vehicleFilter} onValueChange={setVehicleFilter}>
            <SelectTrigger>
              <SelectValue placeholder="Vehicle Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Vehicles</SelectItem>
              {VEHICLE_TYPES.map((vt) => (
                <SelectItem key={vt} value={vt}>
                  {vt}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      {loading ? (
        <Skeleton className="h-72 w-full" />
      ) : filteredDrivers.length === 0 ? (
        <EmptyState
          icon={<Car className="h-5 w-5" />}
          title="No drivers found"
          description="Register fleet drivers or adjust your active filters."
        />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Driver</th>
                  <th className="px-4 py-3 font-medium">Contact</th>
                  <th className="px-4 py-3 font-medium">Vehicle & Plate</th>
                  <th className="px-4 py-3 font-medium">Licence</th>
                  <th className="px-4 py-3 font-medium">Verification</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredDrivers.map((d) => (
                  <tr key={d.id} className="hover:bg-muted/40">
                    <td className="px-4 py-3">
                      <p className="font-medium">{d.name}</p>
                      <p className="font-mono text-[11px] text-muted-foreground">{d.driverCode}</p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="flex items-center gap-1.5">
                        <Phone className="h-3 w-3 text-muted-foreground" />
                        {d.phone}
                      </div>
                      {d.email && <p className="text-muted-foreground">{d.email}</p>}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p className="font-medium">
                        {d.vehicle} ({d.vehicleType})
                      </p>
                      <p className="font-mono text-muted-foreground">{d.registrationNumber}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          d.licenseVerificationStatus === "Verified"
                            ? "success"
                            : d.licenseVerificationStatus === "Rejected"
                            ? "destructive"
                            : "warning"
                        }
                      >
                        {d.licenseVerificationStatus}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          d.verificationStatus === "Verified"
                            ? "success"
                            : d.verificationStatus === "Rejected"
                            ? "destructive"
                            : "orange"
                        }
                      >
                        {d.verificationStatus}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          d.status === "Active" ? "success" : d.status === "Suspended" ? "destructive" : "secondary"
                        }
                      >
                        {d.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1">
                        <Button variant="ghost" size="sm" onClick={() => openProfileModal(d)}>
                          <Eye className="h-3.5 w-3.5" />
                          View
                        </Button>
                        {canManage && (
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEditModal(d)}>
                            <Edit className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {canDeleteDrivers(currentUser) && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-red-600"
                            onClick={() => setDeleteTarget(d)}
                          >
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

      {/* Add / Edit Driver Modal */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingDriver ? "Edit Driver" : "Register Driver"}</DialogTitle>
            <DialogDescription>Schema aligned with WeGoVroom fleet data inside isolated WGVAPI portal database.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveDriver} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Driver ID</Label>
                <Input
                  value={form.driverCode}
                  onChange={(e) => setForm((p) => ({ ...p, driverCode: e.target.value }))}
                  className="font-mono"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Full Name</Label>
                <Input value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} required />
              </div>
              <div className="space-y-1.5">
                <Label>Phone</Label>
                <Input value={form.phone} onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))} required />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Email</Label>
                <Input type="email" value={form.email} onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>Vehicle Model</Label>
                <Input
                  value={form.vehicle}
                  onChange={(e) => setForm((p) => ({ ...p, vehicle: e.target.value }))}
                  placeholder="e.g. Swift Dzire"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Vehicle Type</Label>
                <Select value={form.vehicleType} onValueChange={(v: VehicleType) => setForm((p) => ({ ...p, vehicleType: v }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {VEHICLE_TYPES.map((vt) => (
                      <SelectItem key={vt} value={vt}>
                        {vt}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Registration Number</Label>
                <Input
                  value={form.registrationNumber}
                  onChange={(e) => setForm((p) => ({ ...p, registrationNumber: e.target.value }))}
                  placeholder="AP16AB1234"
                  className="font-mono uppercase"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Registration Date</Label>
                <Input
                  type="date"
                  value={form.registrationDate}
                  onChange={(e) => setForm((p) => ({ ...p, registrationDate: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>City / Zone</Label>
                <Input value={form.city} onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))} placeholder="Vijayawada" />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Licence Verification</Label>
                <Select
                  value={form.licenseVerificationStatus}
                  onValueChange={(v: VerificationStatus) => setForm((p) => ({ ...p, licenseVerificationStatus: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {VERIFICATION_STATUSES.map((v) => (
                      <SelectItem key={v} value={v}>
                        {v}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Overall Verification</Label>
                <Select
                  value={form.verificationStatus}
                  onValueChange={(v: VerificationStatus) => setForm((p) => ({ ...p, verificationStatus: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {VERIFICATION_STATUSES.map((v) => (
                      <SelectItem key={v} value={v}>
                        {v}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Driver Status</Label>
                <Select value={form.status} onValueChange={(v: DriverStatus) => setForm((p) => ({ ...p, status: v }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DRIVER_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Operational Notes</Label>
              <Textarea value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : editingDriver ? "Save Driver" : "Register Driver"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Driver Profile & Restricted Sensitive Documents Modal */}
      <Dialog open={Boolean(viewingDriver)} onOpenChange={(open) => !open && setViewingDriver(null)}>
        <DialogContent className="max-w-2xl">
          {viewingDriver && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2">
                  <Badge variant="orange" className="font-mono">
                    {viewingDriver.driverCode}
                  </Badge>
                  <Badge variant={viewingDriver.status === "Active" ? "success" : "destructive"}>
                    {viewingDriver.status}
                  </Badge>
                </div>
                <DialogTitle className="mt-1">{viewingDriver.name}</DialogTitle>
                <DialogDescription>
                  {viewingDriver.vehicle} ({viewingDriver.vehicleType}) · Plate {viewingDriver.registrationNumber}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/30 p-3.5 text-xs sm:grid-cols-3">
                  <div>
                    <p className="text-muted-foreground">Phone</p>
                    <p className="font-medium">{viewingDriver.phone}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Registered</p>
                    <p className="font-medium">{formatDate(viewingDriver.registrationDate)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Verification</p>
                    <p className="font-medium">{viewingDriver.verificationStatus}</p>
                  </div>
                </div>

                {/* Restricted Sensitive Documents Section */}
                <div className="rounded-xl border border-border p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-orange-500" />
                      <h4 className="text-xs font-semibold uppercase tracking-wider">
                        Protected Verification Documents
                      </h4>
                    </div>
                    <Badge variant="outline" className="text-[10px]">
                      Admins & Ops Leads Only
                    </Badge>
                  </div>

                  {!canViewSensitive ? (
                    <div className="flex items-center gap-2 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
                      <Lock className="h-4 w-4 shrink-0" />
                      Sensitive driver licence and identity documents are restricted to Admins and Operations Leads.
                    </div>
                  ) : loadingSensitive ? (
                    <Skeleton className="h-24 w-full" />
                  ) : (
                    <div className="space-y-3">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label>Driving Licence Number</Label>
                          <Input
                            value={sensitiveDocs.licenseNumber || ""}
                            onChange={(e) => setSensitiveDocs((p) => ({ ...p, licenseNumber: e.target.value }))}
                            placeholder="DL-XXXXXXXXX"
                            className="font-mono"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label>Verification Review Notes</Label>
                          <Input
                            value={sensitiveDocs.verificationNotes || ""}
                            onChange={(e) => setSensitiveDocs((p) => ({ ...p, verificationNotes: e.target.value }))}
                            placeholder="Checked original licence & RC"
                          />
                        </div>
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {(
                          [
                            ["license", "Driving Licence", sensitiveDocs.licenseDocUrl],
                            ["rc", "Vehicle RC", sensitiveDocs.rcDocUrl],
                            ["insurance", "Vehicle Insurance", sensitiveDocs.insuranceDocUrl],
                            ["identity", "Identity Proof", sensitiveDocs.identityDocUrl],
                          ] as const
                        ).map(([key, label, url]) => (
                          <div key={key} className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs">
                            <div className="flex items-center gap-2">
                              <FileCheck2 className={`h-4 w-4 ${url ? "text-emerald-600" : "text-muted-foreground"}`} />
                              <span>{label}</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {url && (
                                <a
                                  href={url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="rounded p-1 text-orange-500 hover:bg-orange-500/10"
                                  title="Download"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </a>
                              )}
                              <label className="cursor-pointer rounded border border-border px-2 py-1 text-[11px] font-medium hover:bg-muted">
                                <Upload className="inline h-3 w-3 mr-1" />
                                {url ? "Replace" : "Upload"}
                                <input
                                  type="file"
                                  className="hidden"
                                  disabled={savingSensitive}
                                  onChange={(e) => handleSensitiveFileUpload(key, e.target.files?.[0])}
                                />
                              </label>
                            </div>
                          </div>
                        ))}
                      </div>

                      <Button size="sm" onClick={handleSaveSensitiveMeta} disabled={savingSensitive}>
                        {savingSensitive ? "Saving..." : "Save Verification Review"}
                      </Button>
                    </div>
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
        title="Delete Driver"
        description={`Remove driver ${deleteTarget?.name} (${deleteTarget?.driverCode}) permanently?`}
        confirmLabel="Delete Driver"
        loading={deleting}
        onConfirm={handleDeleteDriver}
      />
    </div>
  );
}
