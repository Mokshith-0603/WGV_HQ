import { useMemo, useState } from "react";
import { History, Search, Shield } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { formatDateTime } from "@/lib/utils";
import { ROLE_LABELS, type ActivityLog } from "@/types";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/primitives";
import { EmptyState, PageHeader } from "@/components/ui/shared";

export function ActivityLogsPage() {
  const { member: currentUser } = useAuth();
  const { data: logs, loading } = useFirestoreCollection<ActivityLog>("activityLogs", [], Boolean(currentUser));

  const [search, setSearch] = useState("");
  const [entityFilter, setEntityFilter] = useState("all");
  const [actionFilter, setActionFilter] = useState("all");

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...logs]
      .filter((l) => {
        if (entityFilter !== "all" && l.entityType !== entityFilter) return false;
        if (actionFilter !== "all" && l.actionType !== actionFilter) return false;
        if (q) {
          return (
            l.summary.toLowerCase().includes(q) ||
            l.actorName.toLowerCase().includes(q) ||
            l.entityTitle.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
        return tb - ta;
      });
  }, [logs, search, entityFilter, actionFilter]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Activity Logs"
        description="Immutable audit trail of record creations, updates, status transitions, and verifications."
        actions={
          <Badge variant="outline" className="gap-1.5 px-3 py-1">
            <Shield className="h-3.5 w-3.5 text-orange-500" />
            Protected Append-Only Log
          </Badge>
        }
      />

      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search actor, record, summary..." className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select value={entityFilter} onValueChange={setEntityFilter}>
            <SelectTrigger>
              <SelectValue placeholder="Module" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Modules</SelectItem>
              <SelectItem value="task">Tasks</SelectItem>
              <SelectItem value="driver">Drivers</SelectItem>
              <SelectItem value="teamMember">Team Members</SelectItem>
              <SelectItem value="milestone">Milestones</SelectItem>
              <SelectItem value="complaint">Complaints</SelectItem>
              <SelectItem value="announcement">Announcements</SelectItem>
              <SelectItem value="meeting">Meetings</SelectItem>
              <SelectItem value="document">Documents</SelectItem>
              <SelectItem value="settings">Settings</SelectItem>
            </SelectContent>
          </Select>
          <Select value={actionFilter} onValueChange={setActionFilter}>
            <SelectTrigger>
              <SelectValue placeholder="Action" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Actions</SelectItem>
              <SelectItem value="create">Created</SelectItem>
              <SelectItem value="update">Updated</SelectItem>
              <SelectItem value="status_change">Status Change</SelectItem>
              <SelectItem value="verification">Verification</SelectItem>
              <SelectItem value="delete">Deleted</SelectItem>
              <SelectItem value="auth">Sign In</SelectItem>
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : filteredLogs.length === 0 ? (
        <EmptyState
          icon={<History className="h-5 w-5" />}
          title="No activity logs recorded"
          description="Operational actions will be logged automatically with actor and timestamp."
        />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Timestamp</th>
                  <th className="px-4 py-3 font-medium">Actor</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Module</th>
                  <th className="px-4 py-3 font-medium">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-muted/40">
                    <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                      {formatDateTime(log.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className="font-medium">{log.actorName}</span>
                      <span className="ml-1.5 text-muted-foreground">({ROLE_LABELS[log.actorRole]})</span>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          log.actionType === "delete"
                            ? "destructive"
                            : log.actionType === "create"
                            ? "success"
                            : "orange"
                        }
                      >
                        {log.actionType.replace("_", " ")}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs capitalize">{log.entityType}</td>
                    <td className="px-4 py-3 text-xs">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
