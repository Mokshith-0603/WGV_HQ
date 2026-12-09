import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  Car,
  Download,
  Edit,
  ExternalLink,
  Link2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { addDoc, collection, deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { toast } from "sonner";
import { db } from "@/lib/firebase";
import {
  configuredMobileProjectId,
  fetchMobileAppSummary,
  isAppFirebaseConfigured,
  type MobileLiveSummary,
} from "@/lib/appFirebase";
import { useAuth } from "@/contexts/AuthContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { isAdminOrAbove } from "@/lib/rbac";
import { logActivity } from "@/lib/audit";
import { exportToCSV } from "@/lib/export";
import { formatDate } from "@/lib/utils";
import type { AppAnalyticsConfig, AppAnalyticsSnapshot } from "@/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog, EmptyState, PageHeader } from "@/components/ui/shared";

const DEFAULT_CONFIG: AppAnalyticsConfig = {
  mobileProjectId: configuredMobileProjectId,
  firebaseAnalyticsUrl: `https://console.firebase.google.com/project/${configuredMobileProjectId}/analytics`,
  ga4Url: "https://analytics.google.com/",
  embedUrl: import.meta.env.VITE_APP_ANALYTICS_EMBED_URL || "",
  tripsCollection: "trips",
  usersCollection: "users",
  driversCollection: "drivers",
};

export function AppAnalyticsPage() {
  const { member: currentUser } = useAuth();
  const isAdmin = isAdminOrAbove(currentUser);
  const { data: snapshots } = useFirestoreCollection<AppAnalyticsSnapshot>(
    "appAnalyticsSnapshots",
    [],
    Boolean(currentUser)
  );

  const [config, setConfig] = useState<AppAnalyticsConfig>(DEFAULT_CONFIG);
  const [liveSummary, setLiveSummary] = useState<MobileLiveSummary | null>(null);
  const [loadingLive, setLoadingLive] = useState(false);

  // Configure link modal
  const [configOpen, setConfigOpen] = useState(false);
  const [configForm, setConfigForm] = useState<AppAnalyticsConfig>(DEFAULT_CONFIG);
  const [savingConfig, setSavingConfig] = useState(false);

  // Record / Edit snapshot modal
  const [snapshotOpen, setSnapshotOpen] = useState(false);
  const [editingSnapshot, setEditingSnapshot] = useState<AppAnalyticsSnapshot | null>(null);
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const [snapshotForm, setSnapshotForm] = useState({
    date: new Date().toISOString().slice(0, 10),
    dau: "",
    mau: "",
    totalTrips: "",
    completedTrips: "",
    cancelledTrips: "",
    activeRiders: "",
    activeDrivers: "",
    crashFreeRate: "99.5",
    avgRating: "4.6",
    notes: "",
  });

  const [deleteTarget, setDeleteTarget] = useState<AppAnalyticsSnapshot | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    getDoc(doc(db, "settings", "appAnalytics"))
      .then((snap) => {
        if (snap.exists()) {
          const merged = { ...DEFAULT_CONFIG, ...(snap.data() as Partial<AppAnalyticsConfig>) };
          setConfig(merged);
          setConfigForm(merged);
        }
      })
      .catch(() => {});
  }, []);

  const refreshLiveMobileStats = useCallback(
    async (cfg: AppAnalyticsConfig, notifyOnFailure = false) => {
      setLoadingLive(true);
      try {
        const res = await fetchMobileAppSummary({
          tripsCollection: cfg.tripsCollection,
          usersCollection: cfg.usersCollection,
          driversCollection: cfg.driversCollection,
        });
        setLiveSummary(res);
        if (res.connected) {
          toast.success(`Synced live counts from ${res.projectId}.`);
        } else if (notifyOnFailure) {
          toast.info(
            `${res.projectId} requires mobile user authentication for direct reads. Use HQ Snapshots or Link Analytics embed instead.`
          );
        }
      } finally {
        setLoadingLive(false);
      }
    },
    []
  );

  useEffect(() => {
    if (isAppFirebaseConfigured) {
      refreshLiveMobileStats(config, false);
    }
  }, [config, refreshLiveMobileStats]);

  const orderedSnapshots = useMemo(
    () => [...snapshots].sort((a, b) => (a.date || "").localeCompare(b.date || "")),
    [snapshots]
  );

  const latestSnapshot = useMemo(
    () => (orderedSnapshots.length > 0 ? orderedSnapshots[orderedSnapshots.length - 1] : null),
    [orderedSnapshots]
  );

  const openNewSnapshotModal = () => {
    setEditingSnapshot(null);
    setSnapshotForm({
      date: new Date().toISOString().slice(0, 10),
      dau: latestSnapshot ? String(latestSnapshot.dau) : "",
      mau: latestSnapshot ? String(latestSnapshot.mau) : "",
      totalTrips: latestSnapshot ? String(latestSnapshot.totalTrips) : "",
      completedTrips: latestSnapshot ? String(latestSnapshot.completedTrips) : "",
      cancelledTrips: latestSnapshot ? String(latestSnapshot.cancelledTrips) : "",
      activeRiders: latestSnapshot ? String(latestSnapshot.activeRiders) : "",
      activeDrivers: latestSnapshot ? String(latestSnapshot.activeDrivers) : "",
      crashFreeRate: latestSnapshot ? String(latestSnapshot.crashFreeRate) : "99.5",
      avgRating: latestSnapshot ? String(latestSnapshot.avgRating) : "4.6",
      notes: "",
    });
    setSnapshotOpen(true);
  };

  const openEditSnapshotModal = (snap: AppAnalyticsSnapshot) => {
    setEditingSnapshot(snap);
    setSnapshotForm({
      date: snap.date,
      dau: String(snap.dau),
      mau: String(snap.mau),
      totalTrips: String(snap.totalTrips),
      completedTrips: String(snap.completedTrips),
      cancelledTrips: String(snap.cancelledTrips),
      activeRiders: String(snap.activeRiders),
      activeDrivers: String(snap.activeDrivers),
      crashFreeRate: String(snap.crashFreeRate),
      avgRating: String(snap.avgRating),
      notes: snap.notes || "",
    });
    setSnapshotOpen(true);
  };

  const metrics = useMemo(() => {
    const totalTrips = liveSummary?.connected ? liveSummary.tripsCount : latestSnapshot?.totalTrips ?? 0;
    const completedTrips = liveSummary?.connected
      ? liveSummary.completedTripsCount
      : latestSnapshot?.completedTrips ?? 0;
    const cancelledTrips = liveSummary?.connected
      ? liveSummary.cancelledTripsCount
      : latestSnapshot?.cancelledTrips ?? 0;
    const activeRiders = liveSummary?.connected
      ? liveSummary.usersCount
      : latestSnapshot?.activeRiders ?? 0;
    const activeDrivers = liveSummary?.connected
      ? liveSummary.driversCount
      : latestSnapshot?.activeDrivers ?? 0;

    const completionRate = totalTrips > 0 ? Math.round((completedTrips / totalTrips) * 100) : 0;

    return {
      dau: latestSnapshot?.dau ?? 0,
      mau: latestSnapshot?.mau ?? 0,
      totalTrips,
      completedTrips,
      cancelledTrips,
      completionRate,
      activeRiders,
      activeDrivers,
      crashFreeRate: latestSnapshot?.crashFreeRate ?? 0,
      avgRating: latestSnapshot?.avgRating ?? 0,
    };
  }, [liveSummary, latestSnapshot]);

  const trendChartData = useMemo(
    () =>
      orderedSnapshots.slice(-14).map((s) => ({
        date: formatDate(s.date, "dd MMM"),
        dau: s.dau,
        mau: s.mau,
        totalTrips: s.totalTrips,
        completedTrips: s.completedTrips,
        cancelledTrips: s.cancelledTrips,
      })),
    [orderedSnapshots]
  );

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !isAdmin) return;
    setSavingConfig(true);
    try {
      const next: AppAnalyticsConfig = {
        ...configForm,
        mobileProjectId: configForm.mobileProjectId.trim() || "wegovroom-e77c2",
        firebaseAnalyticsUrl: configForm.firebaseAnalyticsUrl.trim(),
        ga4Url: configForm.ga4Url.trim(),
        embedUrl: configForm.embedUrl.trim(),
        tripsCollection: configForm.tripsCollection.trim() || "trips",
        usersCollection: configForm.usersCollection.trim() || "users",
        driversCollection: configForm.driversCollection.trim() || "drivers",
      };

      await setDoc(
        doc(db, "settings", "appAnalytics"),
        {
          ...next,
          updatedBy: currentUser.uid,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await logActivity({
        actor: currentUser,
        actionType: "update",
        entityType: "appAnalytics",
        entityId: "appAnalytics",
        entityTitle: "WeGoVroom App Analytics Config",
        summary: `Updated WeGoVroom App Analytics connection settings (${next.mobileProjectId})`,
      });
      setConfig(next);
      setConfigOpen(false);
      toast.success("Analytics link settings saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save settings.");
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !isAdmin) return;
    setSavingSnapshot(true);
    try {
      const payload = {
        date: snapshotForm.date,
        dau: Number(snapshotForm.dau) || 0,
        mau: Number(snapshotForm.mau) || 0,
        totalTrips: Number(snapshotForm.totalTrips) || 0,
        completedTrips: Number(snapshotForm.completedTrips) || 0,
        cancelledTrips: Number(snapshotForm.cancelledTrips) || 0,
        activeRiders: Number(snapshotForm.activeRiders) || 0,
        activeDrivers: Number(snapshotForm.activeDrivers) || 0,
        crashFreeRate: Number(snapshotForm.crashFreeRate) || 0,
        avgRating: Number(snapshotForm.avgRating) || 0,
        notes: snapshotForm.notes.trim(),
        recordedBy: currentUser.uid,
        recordedByName: currentUser.name,
      };

      if (editingSnapshot) {
        await updateDoc(doc(db, "appAnalyticsSnapshots", editingSnapshot.id), {
          ...payload,
          updatedAt: serverTimestamp(),
        });
        await logActivity({
          actor: currentUser,
          actionType: "update",
          entityType: "appAnalytics",
          entityId: editingSnapshot.id,
          entityTitle: `App Snapshot ${payload.date}`,
          summary: `Updated WeGoVroom App Analytics snapshot for ${payload.date}`,
        });
        toast.success("App analytics snapshot updated.");
      } else {
        const docRef = await addDoc(collection(db, "appAnalyticsSnapshots"), {
          ...payload,
          createdAt: serverTimestamp(),
        });
        await logActivity({
          actor: currentUser,
          actionType: "create",
          entityType: "appAnalytics",
          entityId: docRef.id,
          entityTitle: `App Snapshot ${payload.date}`,
          summary: `Recorded WeGoVroom App Analytics snapshot for ${payload.date} (${payload.totalTrips} trips, ${payload.dau} DAU)`,
        });
        toast.success("App analytics snapshot saved.");
      }
      setSnapshotOpen(false);
      setEditingSnapshot(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save snapshot.");
    } finally {
      setSavingSnapshot(false);
    }
  };

  const handleDeleteSnapshot = async () => {
    if (!currentUser || !deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, "appAnalyticsSnapshots", deleteTarget.id));
      toast.success("Snapshot removed.");
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete snapshot.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="WeGoVroom App Analytics"
        description="Live mobile app telemetry, Firebase / Google Analytics links, and ride performance snapshots."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {config.firebaseAnalyticsUrl && (
              <Button variant="outline" size="sm" asChild>
                <a href={config.firebaseAnalyticsUrl} target="_blank" rel="noreferrer">
                  <ExternalLink className="h-3.5 w-3.5" />
                  Firebase Analytics
                </a>
              </Button>
            )}
            {config.ga4Url && (
              <Button variant="outline" size="sm" asChild>
                <a href={config.ga4Url} target="_blank" rel="noreferrer">
                  <BarChart3 className="h-3.5 w-3.5" />
                  Google Analytics
                </a>
              </Button>
            )}
            {orderedSnapshots.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  exportToCSV(
                    "wegovroom-app-analytics",
                    orderedSnapshots.map((s) => ({
                      Date: s.date,
                      DAU: s.dau,
                      MAU: s.mau,
                      TotalTrips: s.totalTrips,
                      CompletedTrips: s.completedTrips,
                      CancelledTrips: s.cancelledTrips,
                      ActiveRiders: s.activeRiders,
                      ActiveDrivers: s.activeDrivers,
                      CrashFreeRate: s.crashFreeRate,
                      AvgRating: s.avgRating,
                      Notes: s.notes || "",
                    }))
                  )
                }
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </Button>
            )}
            {isAdmin && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setConfigForm(config);
                    setConfigOpen(true);
                  }}
                >
                  <Link2 className="h-3.5 w-3.5" />
                  Link Analytics
                </Button>
                <Button size="sm" onClick={openNewSnapshotModal}>
                  <Plus className="h-3.5 w-3.5" />
                  Record Snapshot
                </Button>
              </>
            )}
          </div>
        }
      />

      {/* Connection & Snapshots Status Card */}
      <Card className="border-orange-500/30 bg-orange-500/[0.03]">
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-500/10 text-orange-500">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold">
                  Mobile App Project: <span className="font-mono">{config.mobileProjectId}</span>
                </h2>
                {liveSummary?.connected ? (
                  <Badge variant="success">Live Read-Only Connected</Badge>
                ) : orderedSnapshots.length > 0 ? (
                  <Badge variant="success">HQ Snapshots Active ({orderedSnapshots.length})</Badge>
                ) : (
                  <Badge variant="orange">Ready — Record First Snapshot</Badge>
                )}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {liveSummary?.connected
                  ? `Streaming read-only counts from ${config.tripsCollection}, ${config.usersCollection}, and ${config.driversCollection}${liveSummary.sampleTruncated ? " (capped at 500 recent docs)" : ""}.`
                  : latestSnapshot
                    ? `Latest snapshot recorded for ${formatDate(latestSnapshot.date)} by ${latestSnapshot.recordedByName}. Click Record Snapshot anytime to log new metrics from Firebase Analytics.`
                    : "Track DAU, MAU, ride volumes, active riders/drivers, crash-free rate, and app rating directly inside HQ via Record Snapshot."}
              </p>
            </div>
          </div>

          {isAppFirebaseConfigured && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => refreshLiveMobileStats(config, true)}
              disabled={loadingLive}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingLive ? "animate-spin" : ""}`} />
              {loadingLive ? "Syncing..." : "Sync Mobile DB"}
            </Button>
          )}
        </CardContent>
      </Card>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <MetricCard
          title="Daily Active Users"
          value={metrics.dau.toLocaleString()}
          sub="Latest snapshot DAU"
          icon={<Users className="h-4 w-4 text-orange-500" />}
        />
        <MetricCard
          title="Monthly Active Users"
          value={metrics.mau.toLocaleString()}
          sub="Latest snapshot MAU"
          icon={<Activity className="h-4 w-4 text-orange-500" />}
        />
        <MetricCard
          title="Total Rides / Trips"
          value={metrics.totalTrips.toLocaleString()}
          sub={liveSummary?.connected ? "Live from mobile DB" : "Latest snapshot"}
          icon={<Car className="h-4 w-4 text-orange-500" />}
        />
        <MetricCard
          title="Completion Rate"
          value={`${metrics.completionRate}%`}
          sub={`${metrics.completedTrips} completed · ${metrics.cancelledTrips} cancelled`}
          icon={<Sparkles className="h-4 w-4 text-emerald-600" />}
        />
        <MetricCard
          title="Riders / Drivers"
          value={`${metrics.activeRiders} / ${metrics.activeDrivers}`}
          sub={liveSummary?.connected ? "Live app profiles" : "Active accounts"}
          icon={<Users className="h-4 w-4 text-zinc-600 dark:text-zinc-300" />}
        />
        <MetricCard
          title="Crash-Free / Rating"
          value={`${metrics.crashFreeRate}%`}
          sub={metrics.avgRating ? `${metrics.avgRating} ★ store rating` : "App stability"}
          icon={<ShieldCheck className="h-4 w-4 text-emerald-600" />}
        />
      </div>

      {/* Embedded Looker Studio / Custom Analytics Dashboard */}
      {config.embedUrl && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base">Embedded WeGoVroom Analytics Report</CardTitle>
              <CardDescription>Live embedded view from your linked Looker Studio / GA4 / Analytics URL.</CardDescription>
            </div>
            <Button variant="outline" size="sm" asChild>
              <a href={config.embedUrl} target="_blank" rel="noreferrer">
                <ExternalLink className="h-3.5 w-3.5" />
                Open Fullscreen
              </a>
            </Button>
          </CardHeader>
          <CardContent>
            <div className="overflow-hidden rounded-xl border border-border bg-muted/20">
              <iframe
                src={config.embedUrl}
                title="WeGoVroom App Analytics"
                className="h-[520px] w-full border-0"
                allowFullScreen
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Charts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Active Users Trend (DAU & MAU)</CardTitle>
          </CardHeader>
          <CardContent>
            {trendChartData.length === 0 ? (
              <EmptyState
                title="No analytics snapshots yet"
                description="Admins can click Record Snapshot to log daily/weekly app metrics, or link an embedded Looker Studio report."
              />
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trendChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    <Area type="monotone" dataKey="dau" name="DAU" stroke="#F97316" fill="#F97316" fillOpacity={0.2} />
                    <Area type="monotone" dataKey="mau" name="MAU" stroke="#18181B" fill="#18181B" fillOpacity={0.08} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Ride Volume & Completion</CardTitle>
          </CardHeader>
          <CardContent>
            {trendChartData.length === 0 ? (
              <EmptyState
                title="No ride metrics recorded"
                description="Record your first snapshot or connect your mobile app Firebase project to view ride trends."
              />
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={trendChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="completedTrips" name="Completed" fill="#F97316" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="cancelledTrips" name="Cancelled" fill="#71717A" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Snapshot History Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">App Analytics Snapshot History</CardTitle>
          <CardDescription>
            Periodic app metrics tracked inside HQ ({orderedSnapshots.length} entries).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {orderedSnapshots.length === 0 ? (
            <EmptyState
              title="No snapshots logged yet"
              description="Click Record Snapshot to log your first WeGoVroom mobile app metrics."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2.5 pr-4 font-medium">Date</th>
                    <th className="py-2.5 pr-4 font-medium">DAU / MAU</th>
                    <th className="py-2.5 pr-4 font-medium">Trips (Done / Cancel)</th>
                    <th className="py-2.5 pr-4 font-medium">Riders / Drivers</th>
                    <th className="py-2.5 pr-4 font-medium">Crash-Free</th>
                    <th className="py-2.5 pr-4 font-medium">Notes</th>
                    {isAdmin && <th className="py-2.5 text-right font-medium">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {[...orderedSnapshots].reverse().map((snap) => (
                    <tr key={snap.id}>
                      <td className="py-3 pr-4 font-medium">{formatDate(snap.date)}</td>
                      <td className="py-3 pr-4 tabular-nums">
                        {snap.dau} / {snap.mau}
                      </td>
                      <td className="py-3 pr-4 tabular-nums">
                        {snap.totalTrips} ({snap.completedTrips} / {snap.cancelledTrips})
                      </td>
                      <td className="py-3 pr-4 tabular-nums">
                        {snap.activeRiders} / {snap.activeDrivers}
                      </td>
                      <td className="py-3 pr-4 tabular-nums">{snap.crashFreeRate}%</td>
                      <td className="py-3 pr-4 text-xs text-muted-foreground max-w-xs truncate">
                        {snap.notes || "—"}
                      </td>
                      {isAdmin && (
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              onClick={() => openEditSnapshotModal(snap)}
                              title="Edit snapshot"
                            >
                              <Edit className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-red-600 hover:text-red-600"
                              onClick={() => setDeleteTarget(snap)}
                              title="Delete snapshot"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Link / Configure Analytics Modal */}
      <Dialog open={configOpen} onOpenChange={setConfigOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Link WeGoVroom Analytics</DialogTitle>
            <DialogDescription>
              Connect your Firebase Analytics console, Google Analytics (GA4), Looker Studio embed URL, and mobile Firestore collection names.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveConfig} className="space-y-3.5">
            <div className="space-y-1.5">
              <Label>Mobile App Firebase Project ID</Label>
              <Input
                value={configForm.mobileProjectId}
                onChange={(e) => setConfigForm((p) => ({ ...p, mobileProjectId: e.target.value }))}
                placeholder="wegovroom-e77c2"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Firebase Analytics Console URL</Label>
              <Input
                type="url"
                value={configForm.firebaseAnalyticsUrl}
                onChange={(e) => setConfigForm((p) => ({ ...p, firebaseAnalyticsUrl: e.target.value }))}
                placeholder="https://console.firebase.google.com/project/wegovroom-e77c2/analytics"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Google Analytics (GA4) URL</Label>
              <Input
                type="url"
                value={configForm.ga4Url}
                onChange={(e) => setConfigForm((p) => ({ ...p, ga4Url: e.target.value }))}
                placeholder="https://analytics.google.com/..."
              />
            </div>
            <div className="space-y-1.5">
              <Label>Embedded Dashboard URL (Looker Studio / Custom)</Label>
              <Input
                type="url"
                value={configForm.embedUrl}
                onChange={(e) => setConfigForm((p) => ({ ...p, embedUrl: e.target.value }))}
                placeholder="https://lookerstudio.google.com/embed/reporting/..."
              />
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div className="space-y-1.5">
                <Label className="text-xs">Trips Collection</Label>
                <Input
                  value={configForm.tripsCollection}
                  onChange={(e) => setConfigForm((p) => ({ ...p, tripsCollection: e.target.value }))}
                  placeholder="trips"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Users Collection</Label>
                <Input
                  value={configForm.usersCollection}
                  onChange={(e) => setConfigForm((p) => ({ ...p, usersCollection: e.target.value }))}
                  placeholder="users"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Drivers Collection</Label>
                <Input
                  value={configForm.driversCollection}
                  onChange={(e) => setConfigForm((p) => ({ ...p, driversCollection: e.target.value }))}
                  placeholder="drivers"
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setConfigOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingConfig}>
                {savingConfig ? "Saving..." : "Save Links"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Record / Edit Snapshot Modal */}
      <Dialog
        open={snapshotOpen}
        onOpenChange={(open) => {
          setSnapshotOpen(open);
          if (!open) setEditingSnapshot(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingSnapshot ? "Edit App Analytics Snapshot" : "Record App Analytics Snapshot"}</DialogTitle>
            <DialogDescription>
              Log metrics from Firebase Analytics or Play Console into WeGoVroom HQ.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveSnapshot} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Date</Label>
                <Input
                  type="date"
                  value={snapshotForm.date}
                  onChange={(e) => setSnapshotForm((p) => ({ ...p, date: e.target.value }))}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>DAU</Label>
                <Input
                  type="number"
                  min={0}
                  value={snapshotForm.dau}
                  onChange={(e) => setSnapshotForm((p) => ({ ...p, dau: e.target.value }))}
                  placeholder="0"
                />
              </div>
              <div className="space-y-1.5">
                <Label>MAU</Label>
                <Input
                  type="number"
                  min={0}
                  value={snapshotForm.mau}
                  onChange={(e) => setSnapshotForm((p) => ({ ...p, mau: e.target.value }))}
                  placeholder="0"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Total Trips</Label>
                <Input
                  type="number"
                  min={0}
                  value={snapshotForm.totalTrips}
                  onChange={(e) => setSnapshotForm((p) => ({ ...p, totalTrips: e.target.value }))}
                  placeholder="0"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Completed Trips</Label>
                <Input
                  type="number"
                  min={0}
                  value={snapshotForm.completedTrips}
                  onChange={(e) => setSnapshotForm((p) => ({ ...p, completedTrips: e.target.value }))}
                  placeholder="0"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Cancelled Trips</Label>
                <Input
                  type="number"
                  min={0}
                  value={snapshotForm.cancelledTrips}
                  onChange={(e) => setSnapshotForm((p) => ({ ...p, cancelledTrips: e.target.value }))}
                  placeholder="0"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1.5">
                <Label>Active Riders</Label>
                <Input
                  type="number"
                  min={0}
                  value={snapshotForm.activeRiders}
                  onChange={(e) => setSnapshotForm((p) => ({ ...p, activeRiders: e.target.value }))}
                  placeholder="0"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Active Drivers</Label>
                <Input
                  type="number"
                  min={0}
                  value={snapshotForm.activeDrivers}
                  onChange={(e) => setSnapshotForm((p) => ({ ...p, activeDrivers: e.target.value }))}
                  placeholder="0"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Crash-Free %</Label>
                <Input
                  type="number"
                  step="0.1"
                  min={0}
                  max={100}
                  value={snapshotForm.crashFreeRate}
                  onChange={(e) => setSnapshotForm((p) => ({ ...p, crashFreeRate: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>App Rating</Label>
                <Input
                  type="number"
                  step="0.1"
                  min={0}
                  max={5}
                  value={snapshotForm.avgRating}
                  onChange={(e) => setSnapshotForm((p) => ({ ...p, avgRating: e.target.value }))}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Notes</Label>
              <Textarea
                value={snapshotForm.notes}
                onChange={(e) => setSnapshotForm((p) => ({ ...p, notes: e.target.value }))}
                placeholder="Release notes, campaign impact, or key observations..."
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSnapshotOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingSnapshot}>
                {savingSnapshot ? "Saving..." : "Save Snapshot"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete Analytics Snapshot"
        description={`Remove the snapshot for ${deleteTarget?.date}?`}
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={handleDeleteSnapshot}
      />
    </div>
  );
}

function MetricCard({
  title,
  value,
  sub,
  icon,
}: {
  title: string;
  value: string;
  sub: string;
  icon: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">{title}</span>
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-500/10">{icon}</div>
        </div>
        <div className="mt-2 text-2xl font-bold tracking-tight tabular-nums">{value}</div>
        <p className="mt-0.5 text-[11px] text-muted-foreground">{sub}</p>
      </CardContent>
    </Card>
  );
}
