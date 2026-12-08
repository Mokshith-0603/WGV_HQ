import { useMemo, useState } from "react";
import { Download, FileSpreadsheet, Printer } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { format, startOfMonth, subMonths, endOfMonth } from "date-fns";
import { useAuth } from "@/contexts/AuthContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { exportToCSV, exportToExcel } from "@/lib/export";
import { toJsDate } from "@/lib/utils";
import {
  DEPARTMENTS,
  type Complaint,
  type Driver,
  type Milestone,
  type Task,
  type TeamMember,
} from "@/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/primitives";
import { PageHeader } from "@/components/ui/shared";

export function ReportsPage() {
  const { member: currentUser } = useAuth();
  const enabled = Boolean(currentUser);
  const { data: tasks, loading: lt } = useFirestoreCollection<Task>("tasks", [], enabled);
  const { data: teamMembers } = useFirestoreCollection<TeamMember>("teamMembers", [], enabled);
  const { data: drivers, loading: ld } = useFirestoreCollection<Driver>("drivers", [], enabled);
  const { data: milestones } = useFirestoreCollection<Milestone>("milestones", [], enabled);
  const { data: complaints } = useFirestoreCollection<Complaint>("complaints", [], enabled);

  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const inDateRange = (value: unknown) => {
    const d = toJsDate(value);
    if (!d) return true;
    const iso = d.toISOString().slice(0, 10);
    if (dateFrom && iso < dateFrom) return false;
    if (dateTo && iso > dateTo) return false;
    return true;
  };

  const filteredTasks = useMemo(
    () => tasks.filter((t) => inDateRange(t.createdAt ?? t.startDate)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks, dateFrom, dateTo]
  );

  const filteredDrivers = useMemo(
    () => drivers.filter((d) => inDateRange(d.registrationDate ?? d.createdAt)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drivers, dateFrom, dateTo]
  );

  const filteredComplaints = useMemo(
    () => complaints.filter((c) => inDateRange(c.reportedDate ?? c.createdAt)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [complaints, dateFrom, dateTo]
  );

  // 1. Tasks Completed vs Pending
  const completedVsPending = useMemo(() => {
    const completed = filteredTasks.filter((t) => t.status === "Completed").length;
    const inProgress = filteredTasks.filter((t) => t.status === "In Progress").length;
    const pending = filteredTasks.filter((t) => t.status === "To Do" || t.status === "On Hold").length;
    return [
      { name: "Completed", value: completed, color: "#F97316" },
      { name: "In Progress", value: inProgress, color: "#18181B" },
      { name: "Pending / Hold", value: pending, color: "#A1A1AA" },
    ];
  }, [filteredTasks]);

  // 2. Department-wise performance
  const deptPerformance = useMemo(() => {
    return DEPARTMENTS.map((dept) => {
      const deptTasks = filteredTasks.filter((t) => t.department === dept);
      return {
        department: dept,
        completed: deptTasks.filter((t) => t.status === "Completed").length,
        pending: deptTasks.filter((t) => t.status !== "Completed").length,
      };
    });
  }, [filteredTasks]);

  // 3. Individual team member progress
  const memberProgress = useMemo(() => {
    return teamMembers
      .filter((m) => m.isActive)
      .map((m) => {
        const assigned = filteredTasks.filter((t) => t.assigneeIds.includes(m.uid));
        const completed = assigned.filter((t) => t.status === "Completed").length;
        const rate = assigned.length > 0 ? Math.round((completed / assigned.length) * 100) : 0;
        return {
          name: m.name,
          department: m.department,
          assigned: assigned.length,
          completed,
          rate,
        };
      })
      .sort((a, b) => b.assigned - a.assigned);
  }, [teamMembers, filteredTasks]);

  // 4. Driver growth & monthly progress (6 months)
  const monthlyProgress = useMemo(() => {
    const months = Array.from({ length: 6 }, (_, i) => subMonths(new Date(), 5 - i));
    return months.map((mDate) => {
      const start = startOfMonth(mDate);
      const end = endOfMonth(mDate);
      const completedTasks = tasks.filter((t) => {
        const d = toJsDate(t.completedAt ?? t.updatedAt ?? t.createdAt);
        return d && t.status === "Completed" && d >= start && d <= end;
      }).length;
      const newDrivers = drivers.filter((drv) => {
        const d = toJsDate(drv.registrationDate ?? drv.createdAt);
        return d && d >= start && d <= end;
      }).length;
      return {
        month: format(mDate, "MMM yy"),
        completedTasks,
        newDrivers,
      };
    });
  }, [tasks, drivers]);

  // 5. Milestone completion rate & 6. Complaint resolution stats
  const milestoneRate = useMemo(() => {
    if (milestones.length === 0) return 0;
    const completed = milestones.filter((m) => m.status === "Completed").length;
    return Math.round((completed / milestones.length) * 100);
  }, [milestones]);

  const complaintStats = useMemo(() => {
    const resolved = filteredComplaints.filter((c) => c.status === "Resolved" || c.status === "Closed").length;
    const open = filteredComplaints.length - resolved;
    return [
      { status: "Open / Investigating", count: open },
      { status: "Resolved / Closed", count: resolved },
    ];
  }, [filteredComplaints]);

  const handleExportCSV = () => {
    exportToCSV(
      `wegovroom-tasks-report-${new Date().toISOString().slice(0, 10)}`,
      filteredTasks.map((t) => ({
        Title: t.title,
        Department: t.department,
        Priority: t.priority,
        Status: t.status,
        Progress: `${t.progress}%`,
        DueDate: t.dueDate,
        Assignees: (t.assigneeNames ?? []).join("; "),
      }))
    );
  };

  const handleExportExcel = () => {
    exportToExcel(`wegovroom-hq-analytics-${new Date().toISOString().slice(0, 10)}`, [
      {
        name: "Tasks",
        rows: filteredTasks.map((t) => ({
          Title: t.title,
          Department: t.department,
          Priority: t.priority,
          Status: t.status,
          Progress: t.progress,
          StartDate: t.startDate,
          DueDate: t.dueDate,
        })),
      },
      {
        name: "Drivers",
        rows: filteredDrivers.map((d) => ({
          DriverID: d.driverCode,
          Name: d.name,
          Phone: d.phone,
          Vehicle: d.vehicle,
          Type: d.vehicleType,
          Plate: d.registrationNumber,
          Verification: d.verificationStatus,
          Status: d.status,
          Registered: d.registrationDate,
        })),
      },
      {
        name: "Team Progress",
        rows: memberProgress.map((mp) => ({
          Member: mp.name,
          Department: mp.department,
          Assigned: mp.assigned,
          Completed: mp.completed,
          CompletionRate: `${mp.rate}%`,
        })),
      },
      {
        name: "Complaints",
        rows: filteredComplaints.map((c) => ({
          IssueID: c.issueCode,
          Title: c.title,
          Category: c.category,
          Priority: c.priority,
          Status: c.status,
          Reported: c.reportedDate,
        })),
      },
    ]);
  };

  if (lt || ld) {
    return <Skeleton className="h-96 w-full" />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Analytics"
        description="Live operational metrics calculated from Firestore records with CSV, Excel, and print exports."
        actions={
          <div className="flex flex-wrap items-center gap-2 no-print">
            <Button variant="outline" size="sm" onClick={handleExportCSV}>
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
            <Button variant="outline" size="sm" onClick={handleExportExcel}>
              <FileSpreadsheet className="h-4 w-4 text-orange-500" />
              Export Excel
            </Button>
            <Button size="sm" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print Report
            </Button>
          </div>
        }
      />

      {/* Date Filters */}
      <Card className="no-print">
        <CardContent className="flex flex-wrap items-end gap-4 p-4">
          <div className="space-y-1">
            <Label>From Date</Label>
            <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="w-44" />
          </div>
          <div className="space-y-1">
            <Label>To Date</Label>
            <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="w-44" />
          </div>
          {(dateFrom || dateTo) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDateFrom("");
                setDateTo("");
              }}
            >
              Reset Dates
            </Button>
          )}
        </CardContent>
      </Card>

      {/* Summary KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Tasks Analyzed</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{filteredTasks.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Milestone Completion Rate</p>
            <p className="mt-1 text-2xl font-bold text-orange-500 tabular-nums">{milestoneRate}%</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Drivers Registered</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{filteredDrivers.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Complaints Logged</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{filteredComplaints.length}</p>
          </CardContent>
        </Card>
      </div>

      {/* Charts */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Department-wise Task Performance</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={deptPerformance}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="department" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="completed" name="Completed" fill="#F97316" radius={[4, 4, 0, 0]} />
                <Bar dataKey="pending" name="Pending / Active" fill="#27272A" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Tasks Completed vs Pending</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={completedVsPending} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={2}>
                  {completedVsPending.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Monthly Progress & Driver Growth</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={monthlyProgress}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="completedTasks" name="Tasks Completed" stroke="#F97316" strokeWidth={2.5} />
                <Line type="monotone" dataKey="newDrivers" name="New Drivers" stroke="#18181B" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Complaint Resolution Statistics</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={complaintStats} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" horizontal={false} />
                <XAxis type="number" allowDecimals={false} />
                <YAxis dataKey="status" type="category" width={140} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" name="Complaints" fill="#F97316" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Individual Team Member Progress Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Individual Team Member Task Progress</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2.5 pr-4 font-medium">Team Member</th>
                  <th className="py-2.5 pr-4 font-medium">Department</th>
                  <th className="py-2.5 pr-4 font-medium">Assigned</th>
                  <th className="py-2.5 pr-4 font-medium">Completed</th>
                  <th className="py-2.5 font-medium">Completion Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {memberProgress.map((mp) => (
                  <tr key={mp.name}>
                    <td className="py-2.5 pr-4 font-medium">{mp.name}</td>
                    <td className="py-2.5 pr-4 text-xs text-muted-foreground">{mp.department}</td>
                    <td className="py-2.5 pr-4 tabular-nums">{mp.assigned}</td>
                    <td className="py-2.5 pr-4 tabular-nums">{mp.completed}</td>
                    <td className="py-2.5 font-semibold text-orange-500 tabular-nums">{mp.rate}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
