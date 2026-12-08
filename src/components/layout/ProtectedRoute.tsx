import { Navigate, Outlet } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { hasMinRole } from "@/lib/rbac";
import type { Role } from "@/types";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/primitives";

interface ProtectedRouteProps {
  minRole?: Role;
  children?: React.ReactNode;
}

export function ProtectedRoute({ minRole, children }: ProtectedRouteProps) {
  const { firebaseUser, member, loading, signOut } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <div className="w-full max-w-md space-y-4">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-8 w-2/3" />
        </div>
      </div>
    );
  }

  if (!firebaseUser || !member) {
    return <Navigate to="/login" replace />;
  }

  if (minRole && !hasMinRole(member, minRole)) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center p-6 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-500/10 text-red-600">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-lg font-semibold">Access Restricted</h2>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">
          Your role does not have permission to view this section. Contact a Super Admin if you need elevated access.
        </p>
        <div className="mt-4 flex gap-2">
          <Button variant="outline" onClick={() => window.history.back()}>
            Go Back
          </Button>
          <Button variant="ghost" onClick={() => signOut()}>
            Sign Out
          </Button>
        </div>
      </div>
    );
  }

  return children ? <>{children}</> : <Outlet />;
}
