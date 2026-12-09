import { NavLink } from "react-router-dom";
import {
  LayoutDashboard,
  Users,
  CheckSquare,
  Car,
  Flag,
  AlertTriangle,
  Megaphone,
  CalendarDays,
  FolderOpen,
  BarChart3,
  History,
  Settings,
  Smartphone,
  ChevronLeft,
  ChevronRight,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { canViewReports } from "@/lib/rbac";

interface AppSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS = [
  { label: "Dashboard", to: "/", icon: LayoutDashboard, end: true },
  { label: "Team Management", to: "/team", icon: Users },
  { label: "Task Management", to: "/tasks", icon: CheckSquare },
  { label: "Driver Management", to: "/drivers", icon: Car },
  { label: "Upcoming Milestones", to: "/milestones", icon: Flag },
  { label: "Complaints & Issues", to: "/complaints", icon: AlertTriangle },
  { label: "Announcements", to: "/announcements", icon: Megaphone },
  { label: "Meetings & Calendar", to: "/meetings", icon: CalendarDays },
  { label: "Documents", to: "/documents", icon: FolderOpen },
  { label: "Reports & Analytics", to: "/reports", icon: BarChart3, reportsOnly: true },
  { label: "WeGoVroom Analytics", to: "/app-analytics", icon: Smartphone },
  { label: "Activity Logs", to: "/activity-logs", icon: History },
  { label: "Settings", to: "/settings", icon: Settings },
];

export function AppSidebar({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: AppSidebarProps) {
  const { member } = useAuth();

  const visibleItems = NAV_ITEMS.filter((item) => {
    if (item.reportsOnly && !canViewReports(member)) return false;
    return true;
  });

  const sidebarContent = (
    <div className="relative flex h-full flex-col overflow-hidden bg-[#0B0B0E] text-white border-r border-zinc-800/80">
      {/* Subtle warm bottom-left orange accent inspired by WeGoVroom brand */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-16 -left-16 h-56 w-56 rounded-full bg-orange-500/20 blur-3xl"
      />

      {/* Brand Header */}
      <div className={cn("flex h-16 items-center justify-between border-b border-zinc-800/80 px-4", collapsed && "justify-center px-2")}>
        <NavLink to="/" onClick={onCloseMobile} className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-orange-500 text-white shadow-sm">
            <Car className="h-5 w-5" />
          </div>
          {!collapsed && (
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="font-display text-base font-bold tracking-tight text-white">WeGoVroom</span>
              <span className="rounded bg-orange-500 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                HQ
              </span>
            </div>
          )}
        </NavLink>

        {/* Mobile close button */}
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Desktop collapse button */}
        {!collapsed && (
          <button
            type="button"
            onClick={onToggleCollapse}
            className="hidden rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white lg:flex"
            title="Collapse sidebar"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Navigation */}
      <nav className="relative z-10 flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onCloseMobile}
              title={collapsed ? item.label : undefined}
              className={({ isActive }) =>
                cn(
                  "group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all",
                  collapsed && "justify-center px-2",
                  isActive
                    ? "bg-orange-500 text-white shadow-sm"
                    : "text-zinc-400 hover:bg-zinc-900 hover:text-white"
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </NavLink>
          );
        })}
      </nav>

      {/* Bottom collapse trigger when collapsed */}
      {collapsed && (
        <div className="relative z-10 border-t border-zinc-800/80 p-3 flex justify-center">
          <button
            type="button"
            onClick={onToggleCollapse}
            className="hidden rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-white lg:flex"
            title="Expand sidebar"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}

      {!collapsed && (
        <div className="relative z-10 border-t border-zinc-800/80 px-4 py-3">
          <p className="text-[11px] font-medium text-zinc-500">Internal Operations Portal</p>
          <p className="text-[11px] text-zinc-600">Authorized staff only</p>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className={cn("hidden lg:block shrink-0 transition-all duration-200", collapsed ? "w-[72px]" : "w-64")}>
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-[1px]" onClick={onCloseMobile} />
          <div className="relative z-10 h-full w-64">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
