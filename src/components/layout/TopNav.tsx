import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bell,
  Check,
  CheckCheck,
  ChevronDown,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  Sun,
  User as UserIcon,
} from "lucide-react";
import { arrayUnion, doc, or, updateDoc, where, writeBatch } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { formatRelativeTime, getInitials, cn } from "@/lib/utils";
import { ROLE_LABELS, type AppNotification, type Complaint, type Driver, type Milestone, type Task, type TeamMember } from "@/types";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/primitives";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";

interface TopNavProps {
  onOpenMobileMenu: () => void;
}

export function TopNav({ onOpenMobileMenu }: TopNavProps) {
  const { member, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);

  const notifConstraints = useMemo(() => {
    if (!member) return [];
    return or(
      where("recipientId", "==", member.uid),
      where("recipientId", "==", "all"),
      where("department", "==", member.department)
    );
  }, [member]);

  const { data: notifications } = useFirestoreCollection<AppNotification>(
    "notifications",
    notifConstraints,
    Boolean(member),
    member ? `${member.uid}:${member.department}` : ""
  );
  const { data: tasks } = useFirestoreCollection<Task>("tasks", [], Boolean(member));
  const { data: drivers } = useFirestoreCollection<Driver>("drivers", [], Boolean(member));
  const { data: teamMembers } = useFirestoreCollection<TeamMember>("teamMembers", [], Boolean(member));
  const { data: milestones } = useFirestoreCollection<Milestone>("milestones", [], Boolean(member));
  const { data: complaints } = useFirestoreCollection<Complaint>("complaints", [], Boolean(member));

  const myNotifications = useMemo(() => {
    if (!member) return [];
    return notifications
      .filter(
        (n) =>
          n.recipientId === member.uid ||
          n.recipientId === "all" ||
          (n.department && n.department === member.department)
      )
      .sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
        return tb - ta;
      })
      .slice(0, 25);
  }, [notifications, member]);

  const unreadCount = useMemo(() => {
    if (!member) return 0;
    return myNotifications.filter((n) => !(n.readBy ?? []).includes(member.uid)).length;
  }, [myNotifications, member]);

  const searchResults = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q || q.length < 2) return [];
    const results: { type: string; title: string; subtitle: string; link: string }[] = [];

    tasks
      .filter((t) => t.title.toLowerCase().includes(q) || t.department.toLowerCase().includes(q))
      .slice(0, 4)
      .forEach((t) =>
        results.push({ type: "Task", title: t.title, subtitle: `${t.department} · ${t.status}`, link: "/tasks" })
      );

    drivers
      .filter(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          d.driverCode.toLowerCase().includes(q) ||
          d.registrationNumber.toLowerCase().includes(q)
      )
      .slice(0, 4)
      .forEach((d) =>
        results.push({
          type: "Driver",
          title: `${d.name} (${d.driverCode})`,
          subtitle: `${d.vehicle} · ${d.status}`,
          link: "/drivers",
        })
      );

    teamMembers
      .filter((m) => m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q))
      .slice(0, 4)
      .forEach((m) =>
        results.push({
          type: "Team",
          title: m.name,
          subtitle: `${m.designation} · ${m.department}`,
          link: "/team",
        })
      );

    milestones
      .filter((m) => m.title.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((m) =>
        results.push({ type: "Milestone", title: m.title, subtitle: `${m.progress}% · ${m.status}`, link: "/milestones" })
      );

    complaints
      .filter((c) => c.title.toLowerCase().includes(q) || c.issueCode.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((c) =>
        results.push({ type: "Complaint", title: `${c.issueCode} — ${c.title}`, subtitle: c.status, link: "/complaints" })
      );

    return results.slice(0, 10);
  }, [searchTerm, tasks, drivers, teamMembers, milestones, complaints]);

  const markAsRead = async (notif: AppNotification) => {
    if (!member) return;
    if (!(notif.readBy ?? []).includes(member.uid)) {
      await updateDoc(doc(db, "notifications", notif.id), {
        readBy: arrayUnion(member.uid),
      }).catch(() => {});
    }
    if (notif.link) navigate(notif.link);
  };

  const markAllRead = async () => {
    if (!member) return;
    const unread = myNotifications.filter((n) => !(n.readBy ?? []).includes(member.uid));
    if (unread.length === 0) return;
    const batch = writeBatch(db);
    unread.forEach((n) => {
      batch.update(doc(db, "notifications", n.id), {
        readBy: arrayUnion(member.uid),
      });
    });
    await batch.commit().catch(() => {});
  };

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-border bg-card/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-card/85 sm:px-6 no-print">
      <div className="flex flex-1 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:bg-muted lg:hidden"
          aria-label="Open menu"
        >
          <Menu className="h-4 w-4" />
        </button>

        {/* Global Search */}
        <div className="relative w-full max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
            placeholder="Search tasks, drivers, team, complaints..."
            className="h-9 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm outline-none transition-colors focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
          />

          {searchFocused && searchTerm.trim().length >= 2 && (
            <div className="absolute left-0 right-0 top-11 z-50 overflow-hidden rounded-xl border border-border bg-popover shadow-xl">
              {searchResults.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-muted-foreground">
                  No matching records found for "{searchTerm}"
                </div>
              ) : (
                <div className="max-h-80 overflow-y-auto p-1.5">
                  {searchResults.map((res, idx) => (
                    <button
                      key={`${res.type}-${idx}`}
                      type="button"
                      onMouseDown={() => {
                        navigate(res.link);
                        setSearchTerm("");
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left hover:bg-muted"
                    >
                      <div className="min-w-0 pr-2">
                        <p className="truncate text-sm font-medium">{res.title}</p>
                        <p className="truncate text-xs text-muted-foreground">{res.subtitle}</p>
                      </div>
                      <Badge variant="outline" className="shrink-0 text-[10px]">
                        {res.type}
                      </Badge>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        {/* Theme Toggle */}
        <button
          type="button"
          onClick={toggleTheme}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-foreground transition-colors hover:bg-muted"
          title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          aria-label="Toggle theme"
        >
          {theme === "dark" ? <Sun className="h-4 w-4 text-orange-400" /> : <Moon className="h-4 w-4" />}
        </button>

        {/* Notifications Panel */}
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-foreground transition-colors hover:bg-muted"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-orange-500 px-1 text-[10px] font-bold text-white">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 sm:w-96 p-0">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div>
                <h4 className="text-sm font-semibold">Notifications</h4>
                <p className="text-xs text-muted-foreground">{unreadCount} unread</p>
              </div>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllRead}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-orange-500 hover:bg-orange-500/10"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark all read
                </button>
              )}
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-border">
              {myNotifications.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                  No notifications yet. Operational updates will appear here.
                </div>
              ) : (
                myNotifications.map((notif) => {
                  const isRead = member ? (notif.readBy ?? []).includes(member.uid) : true;
                  return (
                    <button
                      key={notif.id}
                      type="button"
                      onClick={() => markAsRead(notif)}
                      className={cn(
                        "flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/60",
                        !isRead && "bg-orange-500/[0.04]"
                      )}
                    >
                      <span
                        className={cn(
                          "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                          isRead ? "bg-muted-foreground/30" : "bg-orange-500"
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className={cn("truncate text-xs font-semibold", !isRead && "text-foreground")}>
                            {notif.title}
                          </p>
                          <span className="shrink-0 text-[10px] text-muted-foreground">
                            {formatRelativeTime(notif.createdAt)}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{notif.message}</p>
                      </div>
                      {!isRead && <Check className="mt-1 h-3.5 w-3.5 shrink-0 text-orange-500" />}
                    </button>
                  );
                })
              )}
            </div>
          </PopoverContent>
        </Popover>

        {/* User Profile Dropdown */}
        {member && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex items-center gap-2.5 rounded-lg border border-transparent px-2 py-1 text-left transition-colors hover:border-border hover:bg-muted"
              >
                <Avatar className="h-8 w-8">
                  {member.avatarUrl && <AvatarImage src={member.avatarUrl} alt={member.name} />}
                  <AvatarFallback>{getInitials(member.name)}</AvatarFallback>
                </Avatar>
                <div className="hidden sm:block leading-tight">
                  <p className="text-xs font-semibold">{member.name}</p>
                  <p className="text-[11px] text-muted-foreground">{ROLE_LABELS[member.role]}</p>
                </div>
                <ChevronDown className="hidden h-3.5 w-3.5 text-muted-foreground sm:block" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>
                <p className="text-xs font-semibold text-foreground">{member.name}</p>
                <p className="text-[11px] font-normal text-muted-foreground truncate">{member.email}</p>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate("/profile")}>
                <UserIcon className="h-4 w-4" />
                My Profile
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate("/settings")}>
                <Settings className="h-4 w-4" />
                Settings & Access
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-red-600 focus:text-red-600"
                onClick={() => signOut()}
              >
                <LogOut className="h-4 w-4" />
                Sign Out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </header>
  );
}
