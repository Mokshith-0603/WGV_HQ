import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  Car,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  Clock,
  Flag,
  FolderOpen,
  History,
  Megaphone,
  Plus,
  RefreshCw,
  Settings,
  Smartphone,
  UserPlus,
  Users,
} from "lucide-react";
import { or, where } from "firebase/firestore";
import { configuredMobileProjectId, isAppFirebaseConfigured } from "@/lib/appFirebase";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { format, subMonths, startOfMonth, endOfMonth } from "date-fns";
import { useAuth } from "@/contexts/AuthContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import {
  canCreateTask,
  canManageAnnouncements,
  canManageDrivers,
  canManageMilestones,
  canManageTeamMember,
  canViewReports,
  isAdminOrAbove,
} from "@/lib/rbac";
import { formatDate, formatRelativeTime, isTaskOverdue, toJsDate } from "@/lib/utils";
import {
  DEPARTMENTS,
  ROLE_LABELS,
  type ActivityLog,
  type Announcement,
  type AppAnalyticsSnapshot,
  type Complaint,
  type Driver,
  type HQDocument,
  type Meeting,
  type Milestone,
  type Task,
  type TeamMember,
} from "@/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress, Skeleton } from "@/components/ui/primitives";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function DashboardPage() {
  const { member } = useAuth();
  const navigate = useNavigate();
  const [taskRange, setTaskRange] = useState<"all" | "month">("all");

  const enabled = Boolean(member);
  const { data: teamMembers, loading: loadingTeam } = useFirestoreCollection<TeamMember>("teamMembers", [], enabled);
  const { data: drivers, loading: loadingDrivers } = useFirestoreCollection<Driver>("drivers", [], enabled);
  const { data: tasks, loading: loadingTasks } = useFirestoreCollection<Task>("tasks", [], enabled);
  const { data: milestones, loading: loadingMilestones } = useFirestoreCollection<Milestone>("milestones", [], enabled);
  const { data: complaints, loading: loadingComplaints } = useFirestoreCollection<Complaint>("complaints", [], enabled);
  const { data: meetings } = useFirestoreCollection<Meeting>("meetings", [], enabled);
  const { data: announcements } = useFirestoreCollection<Announcement>("announcements", [], enabled);
  const docConstraints = useMemo(() => {
    if (!member || isAdminOrAbove(member)) return [];
    return or(where("accessLevel", "==", "all"), where("uploadedBy", "==", member.uid));
  }, [member]);
  const { data: documents } = useFirestoreCollection<HQDocument>(
    "documents",
    docConstraints,
    enabled,
    member ? `${member.uid}:${member.role}` : ""
  );
  const { data: activityLogs } = useFirestoreCollection<ActivityLog>("activityLogs", [], enabled);
  const { data: appSnapshots } = useFirestoreCollection<AppAnalyticsSnapshot>("appAnalyticsSnapshots", [], enabled);

  const isLoading = loadingTeam || loadingDrivers || loadingTasks || loadingMilestones || loadingComplaints;

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good Morning";
    if (hour < 17) return "Good Afternoon";
    return "Good Evening";
  }, []);

  const scopedTasks = useMemo(() => {
    if (taskRange === "all") return tasks;
    const now = new Date();
    const start = startOfMonth(now);
    const end = endOfMonth(now);
    return tasks.filter((t) => {
      const d = toJsDate(t.createdAt) ?? toJsDate(t.startDate);
      return d ? d >= start && d <= end : true;
    });
  }, [tasks, taskRange]);

  const stats = useMemo(() => {
    const activeMembers = teamMembers.filter((m) => m.isActive).length;
    const verifiedDrivers = drivers.filter((d) => d.verificationStatus === "Verified").length;
    const pendingTasks = tasks.filter((t) => t.status === "To Do" || t.status === "On Hold").length;
    const inProgressTasks = tasks.filter((t) => t.status === "In Progress").length;
    const completedTasks = tasks.filter((t) => t.status === "Completed").length;
    const overdueTasks = tasks.filter((t) => isTaskOverdue(t.dueDate, t.status)).length;
    const openComplaints = complaints.filter((c) => c.status !== "Resolved" && c.status !== "Closed").length;
    return {
      activeMembers,
      totalDrivers: drivers.length,
      verifiedDrivers,
      pendingTasks,
      inProgressTasks,
      completedTasks,
      overdueTasks,
      openComplaints,
    };
  }, [teamMembers, drivers, tasks, complaints]);

  const donutData = useMemo(() => {
    const completed = scopedTasks.filter((t) => t.status === "Completed").length;
    const inProgress = scopedTasks.filter((t) => t.status === "In Progress").length;
    const pending = scopedTasks.filter((t) => t.status === "To Do" || t.status === "On Hold").length;
    const total = completed + inProgress + pending;
    return {
      total,
      slices: [
        { name: "Completed", value: completed, color: "#F97316" },
        { name: "In Progress", value: inProgress, color: "#18181B" },
        { name: "Pending", value: pending, color: "#D4D4D8" },
      ],
    };
  }, [scopedTasks]);

  const overallCompletion = useMemo(() => {
    if (tasks.length === 0) return 0;
    const sum = tasks.reduce((acc, t) => acc + (t.status === "Completed" ? 100 : t.progress ?? 0), 0);
    return Math.round(sum / tasks.length);
  }, [tasks]);

  const departmentProgress = useMemo(() => {
    return DEPARTMENTS.map((dept) => {
      const deptTasks = tasks.filter((t) => t.department === dept);
      if (deptTasks.length === 0) return { department: dept, count: 0, pct: 0 };
      const completed = deptTasks.filter((t) => t.status === "Completed").length;
      return {
        department: dept,
        count: deptTasks.length,
        pct: Math.round((completed / deptTasks.length) * 100),
      };
    });
  }, [tasks]);

  const nextMilestone = useMemo(() => {
    return milestones
      .filter((m) => m.status !== "Completed")
      .sort((a, b) => (a.targetDate || "9999").localeCompare(b.targetDate || "9999"))[0];
  }, [milestones]);

  const nextMeeting = useMemo(() => {
    const nowIso = new Date().toISOString();
    return meetings
      .filter((m) => m.dateTime >= nowIso.slice(0, 10))
      .sort((a, b) => a.dateTime.localeCompare(b.dateTime))[0];
  }, [meetings]);

  const trendData = useMemo(() => {
    const months = Array.from({ length: 6 }, (_, idx) => subMonths(new Date(), 5 - idx));
    return months.map((monthDate) => {
      const start = startOfMonth(monthDate);
      const end = endOfMonth(monthDate);
      let completed = 0;
      let pending = 0;

      tasks.forEach((t) => {
        const created = toJsDate(t.createdAt) ?? toJsDate(t.startDate);
        if (!created) return;
        if (created >= start && created <= end) {
          if (t.status === "Completed") completed += 1;
          else pending += 1;
        }
      });

      return {
        month: format(monthDate, "MMM"),
        completed,
        pending,
      };
    });
  }, [tasks]);

  const recentLogs = useMemo(() => {
    return [...activityLogs]
      .sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
        return tb - ta;
      })
      .slice(0, 6);
  }, [activityLogs]);

  const latestAnnouncements = useMemo(() => {
    return [...announcements]
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
        return tb - ta;
      })
      .slice(0, 3);
  }, [announcements]);

  const latestAppSnapshot = useMemo(() => {
    if (appSnapshots.length === 0) return null;
    return [...appSnapshots].sort((a, b) => (a.date || "").localeCompare(b.date || ""))[appSnapshots.length - 1];
  }, [appSnapshots]);

  const connectedModules = useMemo(() => {
    const modules = [
      {
        title: "Team Management",
        description: isAdminOrAbove(member) ? "Staff directory & credentials" : "Internal staff directory",
        meta: `${stats.activeMembers} active`,
        to: "/team",
        icon: <Users className="h-4 w-4 text-orange-500" />,
      },
      {
        title: "Task Management",
        description: "Kanban, list & assignments",
        meta: `${tasks.length} tasks`,
        to: "/tasks",
        icon: <CheckSquare className="h-4 w-4 text-orange-500" />,
      },
      {
        title: "Driver Management",
        description: "Fleet profiles & verification",
        meta: `${drivers.length} drivers`,
        to: "/drivers",
        icon: <Car className="h-4 w-4 text-orange-500" />,
      },
      {
        title: "Milestones",
        description: "Roadmaps & release targets",
        meta: `${milestones.length} milestones`,
        to: "/milestones",
        icon: <Flag className="h-4 w-4 text-orange-500" />,
      },
      {
        title: "Complaints & Issues",
        description: "Support & escalation tracker",
        meta: `${stats.openComplaints} open`,
        to: "/complaints",
        icon: <AlertTriangle className="h-4 w-4 text-orange-500" />,
      },
      {
        title: "Announcements",
        description: "Company-wide notices",
        meta: `${announcements.length} posts`,
        to: "/announcements",
        icon: <Megaphone className="h-4 w-4 text-orange-500" />,
      },
      {
        title: "Meetings & Calendar",
        description: "Schedules & action items",
        meta: `${meetings.length} meetings`,
        to: "/meetings",
        icon: <CalendarDays className="h-4 w-4 text-orange-500" />,
      },
      {
        title: "Documents Hub",
        description: "Guides, specs & files",
        meta: `${documents.length} files`,
        to: "/documents",
        icon: <FolderOpen className="h-4 w-4 text-orange-500" />,
      },
      ...(canViewReports(member)
        ? [
            {
              title: "Reports & Analytics",
              description: "Exports & performance metrics",
              meta: "Insights",
              to: "/reports",
              icon: <BarChart3 className="h-4 w-4 text-orange-500" />,
            },
          ]
        : []),
      {
        title: "WeGoVroom Analytics",
        description: "Mobile app telemetry & GA4",
        meta: latestAppSnapshot ? `${latestAppSnapshot.dau} DAU` : configuredMobileProjectId,
        to: "/app-analytics",
        icon: <Smartphone className="h-4 w-4 text-orange-500" />,
      },
      {
        title: "Activity Logs",
        description: "Immutable audit trail",
        meta: `${activityLogs.length} events`,
        to: "/activity-logs",
        icon: <History className="h-4 w-4 text-orange-500" />,
      },
      {
        title: "Settings & Access",
        description: "Roles & portal configuration",
        meta: member ? ROLE_LABELS[member.role] : "Config",
        to: "/settings",
        icon: <Settings className="h-4 w-4 text-orange-500" />,
      },
    ];
    return modules;
  }, [
    member,
    stats.activeMembers,
    stats.openComplaints,
    tasks.length,
    drivers.length,
    milestones.length,
    announcements.length,
    meetings.length,
    documents.length,
    activityLogs.length,
    latestAppSnapshot,
  ]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-14 w-72" />
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {greeting}, {member?.name?.split(" ")[0] ?? "Team"}
          </h1>
          <p className="text-sm text-muted-foreground">
            Live operations snapshot across WeGoVroom teams, fleet, and milestones.
          </p>
        </div>
        <Badge variant="orange" className="w-fit px-3 py-1">
          {member?.department ?? "HQ"} · {tasks.length} Total Tasks
        </Badge>
      </div>

      {/* 6 KPI Stat Cards */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          title="Team Members"
          value={stats.activeMembers}
          subtext={`${teamMembers.length} total profiles`}
          icon={<Users className="h-4 w-4 text-orange-500" />}
          iconBg="bg-orange-500/10"
          onClick={() => navigate("/team")}
        />
        <KpiCard
          title="Drivers"
          value={stats.totalDrivers}
          subtext={`${stats.verifiedDrivers} verified`}
          icon={<Car className="h-4 w-4 text-orange-500" />}
          iconBg="bg-orange-500/10"
          onClick={() => navigate("/drivers")}
        />
        <KpiCard
          title="Pending Tasks"
          value={stats.pendingTasks}
          subtext="To Do & On Hold"
          icon={<Clock className="h-4 w-4 text-amber-600" />}
          iconBg="bg-amber-500/10"
          onClick={() => navigate("/tasks")}
        />
        <KpiCard
          title="In Progress"
          value={stats.inProgressTasks}
          subtext="Active workstreams"
          icon={<RefreshCw className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />}
          iconBg="bg-zinc-500/10"
          onClick={() => navigate("/tasks")}
        />
        <KpiCard
          title="Completed"
          value={stats.completedTasks}
          subtext="Finished tasks"
          icon={<CheckCircle2 className="h-4 w-4 text-emerald-600" />}
          iconBg="bg-emerald-500/10"
          onClick={() => navigate("/tasks")}
        />
        <KpiCard
          title="Overdue"
          value={stats.overdueTasks}
          subtext="Past due date"
          icon={<AlertTriangle className="h-4 w-4 text-red-600" />}
          iconBg="bg-red-500/10"
          highlight={stats.overdueTasks > 0}
          onClick={() => navigate("/tasks")}
        />
      </div>

      {/* Middle Row: Donut + Progress/Milestone + Quick Actions */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Task Overview Donut */}
        <Card className="lg:col-span-4">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-base font-semibold">Task Overview</CardTitle>
            <Select value={taskRange} onValueChange={(v: "all" | "month") => setTaskRange(v)}>
              <SelectTrigger className="h-8 w-32 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Time</SelectItem>
                <SelectItem value="month">This Month</SelectItem>
              </SelectContent>
            </Select>
          </CardHeader>
          <CardContent className="pt-2">
            {donutData.total === 0 ? (
              <div className="flex h-52 flex-col items-center justify-center text-center text-xs text-muted-foreground">
                <p>No tasks recorded yet.</p>
                {canCreateTask(member) && (
                  <Button size="sm" className="mt-3" onClick={() => navigate("/tasks?new=1")}>
                    Create First Task
                  </Button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
                <div className="relative h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={donutData.slices}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={70}
                        paddingAngle={2}
                        strokeWidth={0}
                      >
                        {donutData.slices.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-2xl font-bold">{donutData.total}</span>
                    <span className="text-[11px] text-muted-foreground">Total Tasks</span>
                  </div>
                </div>

                <div className="space-y-3">
                  {donutData.slices.map((s) => {
                    const pct = donutData.total > 0 ? Math.round((s.value / donutData.total) * 100) : 0;
                    return (
                      <div key={s.name} className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                          <span className="text-muted-foreground">{s.name}</span>
                        </div>
                        <div className="flex items-center gap-2 font-medium tabular-nums">
                          <span>{s.value}</span>
                          <span className="w-8 text-right text-muted-foreground">{pct}%</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Project Progress & Department Breakdown & Next Milestone */}
        <Card className="lg:col-span-5">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base font-semibold">Department & Project Progress</CardTitle>
              <span className="text-xl font-bold text-orange-500 tabular-nums">{overallCompletion}%</span>
            </div>
            <p className="text-xs text-muted-foreground">Overall task completion across active departments</p>
            <Progress value={overallCompletion} className="mt-2 h-2.5" />
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2.5">
              {departmentProgress.map((d) => (
                <div key={d.department} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">{d.department}</span>
                    <span className="text-muted-foreground tabular-nums">
                      {d.pct}% ({d.count} tasks)
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                    <div className="h-full bg-zinc-900 dark:bg-orange-500 transition-all" style={{ width: `${d.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t border-border pt-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Upcoming Milestone
                </span>
                <button
                  type="button"
                  onClick={() => navigate("/milestones")}
                  className="text-xs font-medium text-orange-500 hover:underline"
                >
                  View all
                </button>
              </div>
              {nextMilestone ? (
                <div
                  onClick={() => navigate("/milestones")}
                  className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2.5 transition-colors hover:bg-muted"
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate text-sm font-medium">{nextMilestone.title}</p>
                    <p className="text-xs text-muted-foreground">
                      Target: {formatDate(nextMilestone.targetDate)} · {nextMilestone.progress}% complete
                    </p>
                  </div>
                  <Badge variant="orange">{nextMilestone.status}</Badge>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No upcoming milestones scheduled.</p>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Quick Actions */}
        <Card className="lg:col-span-3">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold">Quick Actions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {canCreateTask(member) && (
              <Button className="w-full justify-start" onClick={() => navigate("/tasks?new=1")}>
                <Plus className="h-4 w-4" />
                Create Task
              </Button>
            )}
            {canManageTeamMember(member) && (
              <Button variant="outline" className="w-full justify-start" onClick={() => navigate("/team?new=1")}>
                <UserPlus className="h-4 w-4" />
                Add Team Member
              </Button>
            )}
            {canManageDrivers(member) && (
              <Button variant="outline" className="w-full justify-start" onClick={() => navigate("/drivers?new=1")}>
                <Car className="h-4 w-4" />
                Add Driver
              </Button>
            )}
            {canManageMilestones(member) && (
              <Button variant="outline" className="w-full justify-start" onClick={() => navigate("/milestones?new=1")}>
                <Flag className="h-4 w-4" />
                Create Milestone
              </Button>
            )}
            {canManageAnnouncements(member) && (
              <Button variant="outline" className="w-full justify-start" onClick={() => navigate("/announcements?new=1")}>
                <Megaphone className="h-4 w-4" />
                New Announcement
              </Button>
            )}
            <Button variant="ghost" className="w-full justify-start" onClick={() => navigate("/complaints?new=1")}>
              <AlertTriangle className="h-4 w-4 text-orange-500" />
              Log Complaint / Issue
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Bottom Row: Trend Chart + Complaints & Meetings + Recent Activities */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Task Status Trend */}
        <Card className="lg:col-span-5">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold">Task Status Trend (Last 6 Months)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
                  <defs>
                    <linearGradient id="orangeFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#F97316" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#F97316" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 12 }} stroke="hsl(var(--muted-foreground))" />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} stroke="hsl(var(--muted-foreground))" />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="completed"
                    name="Completed Tasks"
                    stroke="#F97316"
                    strokeWidth={2.5}
                    fill="url(#orangeFill)"
                  />
                  <Area
                    type="monotone"
                    dataKey="pending"
                    name="Open / Pending"
                    stroke="#52525B"
                    strokeWidth={2}
                    fill="transparent"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        {/* Open Complaints + Upcoming Meeting */}
        <div className="space-y-5 lg:col-span-3">
          <Card
            onClick={() => navigate("/complaints")}
            className="cursor-pointer transition-colors hover:border-orange-500/50"
          >
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-semibold">Open Complaints</CardTitle>
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-bold tabular-nums">{stats.openComplaints}</span>
                <span className="text-xs text-muted-foreground">of {complaints.length} total</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {stats.openComplaints === 0 ? "All issues resolved." : "Requires operational review."}
              </p>
            </CardContent>
          </Card>

          <Card
            onClick={() => navigate("/meetings")}
            className="cursor-pointer transition-colors hover:border-orange-500/50"
          >
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-semibold">Upcoming Meeting</CardTitle>
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              {nextMeeting ? (
                <div className="flex items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg bg-orange-500/10 text-orange-600">
                    <CalendarDays className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{nextMeeting.title}</p>
                    <p className="text-xs text-muted-foreground">{formatDate(nextMeeting.dateTime, "dd MMM · hh:mm a")}</p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No upcoming meetings scheduled.</p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Recent Activities */}
        <Card className="lg:col-span-4">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-base font-semibold">Recent Activities</CardTitle>
            <button
              type="button"
              onClick={() => navigate("/activity-logs")}
              className="text-xs font-medium text-orange-500 hover:underline"
            >
              View logs
            </button>
          </CardHeader>
          <CardContent>
            {recentLogs.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No activity recorded yet. Operations will appear here automatically.
              </p>
            ) : (
              <div className="space-y-3.5">
                {recentLogs.map((log) => (
                  <div key={log.id} className="flex items-start gap-3">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-orange-500" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium leading-snug">{log.summary}</p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {log.actorName} · {formatRelativeTime(log.createdAt)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Connected Modules & Latest Announcements */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base font-semibold">Connected HQ Modules</CardTitle>
              <Badge variant="outline" className="text-[11px]">
                {member ? ROLE_LABELS[member.role] : "Staff"} Access
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {connectedModules.map((mod) => (
                <button
                  key={mod.to}
                  type="button"
                  onClick={() => navigate(mod.to)}
                  className="flex items-start gap-3 rounded-xl border border-border bg-card p-3 text-left transition-all hover:border-orange-500/50 hover:bg-muted/40"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-orange-500/10">
                    {mod.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-semibold">{mod.title}</p>
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{mod.description}</p>
                    <p className="mt-1 text-[11px] font-medium text-orange-600 dark:text-orange-400">{mod.meta}</p>
                  </div>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-4">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-base font-semibold">Latest Announcements</CardTitle>
            <button
              type="button"
              onClick={() => navigate("/announcements")}
              className="text-xs font-medium text-orange-500 hover:underline"
            >
              View all
            </button>
          </CardHeader>
          <CardContent>
            {latestAnnouncements.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                <p>No announcements posted yet.</p>
                {canManageAnnouncements(member) && (
                  <Button size="sm" variant="outline" className="mt-3" onClick={() => navigate("/announcements?new=1")}>
                    Post Announcement
                  </Button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {latestAnnouncements.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate("/announcements")}
                    className="w-full rounded-lg border border-border bg-muted/30 p-3 text-left transition-colors hover:bg-muted/60"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-semibold">{item.title}</p>
                      {item.pinned && <Badge variant="orange" className="text-[10px]">Pinned</Badge>}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">{item.description}</p>
                    <p className="mt-1.5 text-[10px] text-muted-foreground">
                      {item.authorName} · {item.department}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* WeGoVroom Mobile App Analytics Summary */}
      <Card
        onClick={() => navigate("/app-analytics")}
        className="cursor-pointer border-orange-500/30 transition-colors hover:border-orange-500"
      >
        <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-orange-500 text-white">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold">WeGoVroom App Analytics</h3>
                <Badge variant={isAppFirebaseConfigured ? "success" : "orange"}>
                  {isAppFirebaseConfigured ? `Linked: ${configuredMobileProjectId}` : configuredMobileProjectId}
                </Badge>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {latestAppSnapshot
                  ? `Latest snapshot (${formatDate(latestAppSnapshot.date)}): ${latestAppSnapshot.dau} DAU · ${latestAppSnapshot.mau} MAU · ${latestAppSnapshot.totalTrips} trips (${latestAppSnapshot.completedTrips} completed)`
                  : "View live app telemetry, Firebase / Google Analytics links, Looker Studio embeds, and ride snapshots."}
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" className="shrink-0">
            Open App Analytics
            <ChevronRight className="h-4 w-4" />
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function KpiCard({
  title,
  value,
  subtext,
  icon,
  iconBg,
  highlight,
  onClick,
}: {
  title: string;
  value: number;
  subtext: string;
  icon: React.ReactNode;
  iconBg: string;
  highlight?: boolean;
  onClick?: () => void;
}) {
  return (
    <Card
      onClick={onClick}
      className={`cursor-pointer transition-all hover:border-orange-500/50 ${
        highlight ? "border-red-500/40 bg-red-500/[0.02]" : ""
      }`}
    >
      <CardContent className="p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">{title}</span>
          <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${iconBg}`}>{icon}</div>
        </div>
        <div className="mt-2 text-2xl font-bold tracking-tight tabular-nums">{value}</div>
        <p className="mt-0.5 text-[11px] text-muted-foreground">{subtext}</p>
      </CardContent>
    </Card>
  );
}
