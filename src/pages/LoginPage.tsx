import { useState } from "react";
import { Navigate } from "react-router-dom";
import { Car, KeyRound, Lock, Mail, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/primitives";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function LoginPage() {
  const { member, loading, signIn, activateInvite, sendPasswordReset, authError } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Invite activation state
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [invitePhone, setInvitePhone] = useState("");
  const [invitePassword, setInvitePassword] = useState("");

  // Password reset dialog
  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetting, setResetting] = useState(false);

  if (!loading && member) {
    return <Navigate to="/" replace />;
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      toast.error("Enter both email and password.");
      return;
    }
    setSubmitting(true);
    try {
      await signIn(email, password);
      toast.success("Welcome back to WeGoVroom HQ.");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to sign in.";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim() || !inviteCode.trim() || invitePassword.length < 8) {
      toast.error("Provide your invited email, invite code, and a password of at least 8 characters.");
      return;
    }
    setSubmitting(true);
    try {
      await activateInvite({
        email: inviteEmail,
        inviteCode,
        password: invitePassword,
        name: inviteName,
        phone: invitePhone,
      });
      toast.success("Invitation activated! Welcome to WeGoVroom HQ.");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to activate invitation.";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetEmail.trim()) {
      toast.error("Enter your work email address.");
      return;
    }
    setResetting(true);
    try {
      await sendPasswordReset(resetEmail);
      toast.success("Password reset email sent. Check your inbox.");
      setResetOpen(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not send reset email.");
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2 bg-background">
      {/* Left black/orange brand panel */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-[#0B0B0E] p-10 text-white lg:flex">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-24 h-80 w-80 rounded-full bg-orange-500/25 blur-3xl"
        />
        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-500 text-white">
            <Car className="h-5 w-5" />
          </div>
          <div className="flex items-center gap-2">
            <span className="font-display text-xl font-bold tracking-tight">WeGoVroom</span>
            <span className="rounded bg-orange-500 px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-white">
              HQ
            </span>
          </div>
        </div>

        <div className="relative z-10 max-w-md space-y-4">
          <div className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/90 px-3 py-1 text-xs font-medium text-orange-400">
            <ShieldCheck className="h-3.5 w-3.5" />
            Internal Staff Portal
          </div>
          <h1 className="font-display text-4xl font-bold leading-tight tracking-tight">
            Operations, drivers, tasks, and milestones in one workspace.
          </h1>
          <p className="text-sm leading-relaxed text-zinc-400">
            Access is restricted to invited WeGoVroom team members. Public self-registration is disabled and every action is protected by role-based permissions.
          </p>
        </div>

        <div className="relative z-10 flex items-center justify-between border-t border-zinc-800/80 pt-5 text-xs text-zinc-500">
          <span>WeGoVroom Internal Operations</span>
          <span>WGVAPI · Firebase Auth & Firestore</span>
        </div>
      </div>

      {/* Right auth card */}
      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-6">
          <div className="flex items-center gap-2.5 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-orange-500 text-white">
              <Car className="h-5 w-5" />
            </div>
            <span className="font-display text-lg font-bold">WeGoVroom</span>
            <span className="rounded bg-orange-500 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">HQ</span>
          </div>

          <Card className="border-border shadow-lg">
            <CardHeader>
              <CardTitle className="text-xl">Staff Access</CardTitle>
              <CardDescription>Sign in with your authorized account or activate an admin invite.</CardDescription>
            </CardHeader>
            <CardContent>
              {authError && (
                <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
                  {authError}
                </div>
              )}

              <Tabs defaultValue="signin">
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="signin">Sign In</TabsTrigger>
                  <TabsTrigger value="activate">Activate Invite</TabsTrigger>
                </TabsList>

                <TabsContent value="signin">
                  <form onSubmit={handleLogin} className="space-y-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="login-email">Work Email</Label>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                          id="login-email"
                          type="email"
                          placeholder="name@wegovroom.com"
                          className="pl-9"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          required
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="login-password">Password</Label>
                        <button
                          type="button"
                          onClick={() => {
                            setResetEmail(email);
                            setResetOpen(true);
                          }}
                          className="text-xs font-medium text-orange-500 hover:underline"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                          id="login-password"
                          type="password"
                          placeholder="Enter your password"
                          className="pl-9"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          required
                        />
                      </div>
                    </div>

                    <Button type="submit" className="w-full" disabled={submitting}>
                      {submitting ? "Signing in..." : "Sign In to HQ"}
                    </Button>
                  </form>
                </TabsContent>

                <TabsContent value="activate">
                  <form onSubmit={handleActivate} className="space-y-3.5">
                    <div className="space-y-1.5">
                      <Label htmlFor="inv-email">Invited Email</Label>
                      <Input
                        id="inv-email"
                        type="email"
                        placeholder="you@wegovroom.com"
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="inv-code">Invite Code</Label>
                      <div className="relative">
                        <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                          id="inv-code"
                          placeholder="WGV-XXXX"
                          className="pl-9 font-mono uppercase"
                          value={inviteCode}
                          onChange={(e) => setInviteCode(e.target.value)}
                          required
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="inv-name">Full Name (optional)</Label>
                        <Input
                          id="inv-name"
                          placeholder="As invited"
                          value={inviteName}
                          onChange={(e) => setInviteName(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="inv-phone">Phone</Label>
                        <Input
                          id="inv-phone"
                          placeholder="+91..."
                          value={invitePhone}
                          onChange={(e) => setInvitePhone(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="inv-password">Create Password (min 8 chars)</Label>
                      <Input
                        id="inv-password"
                        type="password"
                        placeholder="Choose a strong password"
                        value={invitePassword}
                        onChange={(e) => setInvitePassword(e.target.value)}
                        required
                        minLength={8}
                      />
                    </div>
                    <Button type="submit" className="w-full" disabled={submitting}>
                      {submitting ? "Activating..." : "Activate Invite & Enter HQ"}
                    </Button>
                  </form>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>

          <p className="text-center text-xs text-muted-foreground">
            Need access? Ask a WeGoVroom Super Admin or Admin to generate an invite from Team Management.
          </p>
        </div>
      </div>

      {/* Reset password dialog */}
      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reset Password</DialogTitle>
            <DialogDescription>Enter your work email and we will send a Firebase password reset link.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleReset} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="reset-email">Work Email</Label>
              <Input
                id="reset-email"
                type="email"
                placeholder="name@wegovroom.com"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setResetOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={resetting}>
                {resetting ? "Sending..." : "Send Reset Link"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
