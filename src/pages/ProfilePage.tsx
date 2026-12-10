import { useState } from "react";
import { Eye, EyeOff, KeyRound, Upload } from "lucide-react";
import { doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { toast } from "sonner";
import { db, storage } from "@/lib/firebase";
import { useAuth } from "@/contexts/AuthContext";
import { logActivity } from "@/lib/audit";
import { formatDate, getInitials } from "@/lib/utils";
import { ROLE_LABELS } from "@/types";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/primitives";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/shared";

export function ProfilePage() {
  const { member, changePassword } = useAuth();
  const [name, setName] = useState(member?.name ?? "");
  const [phone, setPhone] = useState(member?.phone ?? "");
  const [bio, setBio] = useState(member?.bio ?? "");
  const [responsibilities, setResponsibilities] = useState(member?.responsibilities ?? "");
  const [avatarUrl, setAvatarUrl] = useState(member?.avatarUrl ?? "");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPwd, setShowPwd] = useState({ current: false, next: false, confirm: false });
  const [updatingPassword, setUpdatingPassword] = useState(false);

  if (!member) return null;

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image must be under 5 MB.");
      return;
    }
    setUploading(true);
    try {
      const storageRef = ref(storage, `avatars/${member.uid}/${Date.now()}_${file.name}`);
      await uploadBytes(storageRef, file);
      const url = await getDownloadURL(storageRef);
      setAvatarUrl(url);
      await updateDoc(doc(db, "teamMembers", member.id), {
        avatarUrl: url,
        updatedAt: serverTimestamp(),
      });
      toast.success("Profile photo updated.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Name cannot be empty.");
      return;
    }
    setSaving(true);
    try {
      await updateDoc(doc(db, "teamMembers", member.id), {
        name: name.trim(),
        phone: phone.trim(),
        bio: bio.trim(),
        responsibilities: responsibilities.trim(),
        updatedAt: serverTimestamp(),
      });
      await logActivity({
        actor: member,
        actionType: "update",
        entityType: "teamMember",
        entityId: member.id,
        entityTitle: name.trim(),
        summary: `${name.trim()} updated their profile details`,
      });
      toast.success("Profile saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save profile.");
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("New password and confirmation do not match.");
      return;
    }
    setUpdatingPassword(true);
    try {
      await changePassword(currentPassword, newPassword);
      toast.success("Password updated successfully.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update password.");
    } finally {
      setUpdatingPassword(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="My Profile" description="Manage your personal contact information and profile photo." />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardContent className="flex flex-col items-center p-6 text-center">
            <Avatar className="h-24 w-24 border-2 border-orange-500/40">
              {(avatarUrl || member.avatarUrl) && <AvatarImage src={avatarUrl || member.avatarUrl} alt={member.name} />}
              <AvatarFallback className="text-xl">{getInitials(member.name)}</AvatarFallback>
            </Avatar>
            <h2 className="mt-4 text-lg font-semibold">{member.name}</h2>
            <p className="text-xs text-muted-foreground">{member.designation}</p>
            <div className="mt-3 flex gap-1.5">
              <Badge variant="orange">{member.department}</Badge>
              <Badge variant="outline">{ROLE_LABELS[member.role]}</Badge>
            </div>
            <Label className="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3.5 py-2 text-xs font-medium hover:bg-muted">
              <Upload className="h-3.5 w-3.5" />
              {uploading ? "Uploading..." : "Change Photo"}
              <input type="file" accept="image/*" className="hidden" onChange={handleAvatarUpload} disabled={uploading} />
            </Label>
            <div className="mt-6 w-full space-y-2 border-t border-border pt-4 text-left text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Email</span>
                <span className="font-medium">{member.email}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Joined</span>
                <span className="font-medium">{formatDate(member.joiningDate)}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Profile Details</CardTitle>
            <CardDescription>Department and role assignments are managed by administrators.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Full Name</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} required />
                </div>
                <div className="space-y-1.5">
                  <Label>Phone Number</Label>
                  <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 ..." />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Bio / Focus Areas</Label>
                <Textarea value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Short summary of your focus..." />
              </div>
              <div className="space-y-1.5">
                <Label>Responsibilities</Label>
                <Textarea
                  value={responsibilities}
                  onChange={(e) => setResponsibilities(e.target.value)}
                  placeholder="Core operational responsibilities..."
                />
              </div>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : "Save Profile"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader>
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-orange-500" />
              <CardTitle>Change Password</CardTitle>
            </div>
            <CardDescription>
              Update the password initially assigned to your account by an administrator.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleChangePassword} className="grid gap-4 sm:grid-cols-3">
              {[
                {
                  id: "current-password",
                  key: "current" as const,
                  label: "Current Password",
                  value: currentPassword,
                  onChange: setCurrentPassword,
                  minLength: undefined,
                },
                {
                  id: "new-password",
                  key: "next" as const,
                  label: "New Password (min 8 chars)",
                  value: newPassword,
                  onChange: setNewPassword,
                  minLength: 8,
                },
                {
                  id: "confirm-password",
                  key: "confirm" as const,
                  label: "Confirm New Password",
                  value: confirmPassword,
                  onChange: setConfirmPassword,
                  minLength: 8,
                },
              ].map((field) => (
                <div key={field.id} className="space-y-1.5">
                  <Label htmlFor={field.id}>{field.label}</Label>
                  <div className="relative">
                    <Input
                      id={field.id}
                      type={showPwd[field.key] ? "text" : "password"}
                      value={field.value}
                      onChange={(e) => field.onChange(e.target.value)}
                      minLength={field.minLength}
                      className="pr-10"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPwd((prev) => ({ ...prev, [field.key]: !prev[field.key] }))}
                      className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                      aria-label={showPwd[field.key] ? `Hide ${field.label}` : `Show ${field.label}`}
                      title={showPwd[field.key] ? "Hide password" : "Show password"}
                    >
                      {showPwd[field.key] ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              ))}
              <div className="sm:col-span-3">
                <Button type="submit" variant="outline" disabled={updatingPassword}>
                  {updatingPassword ? "Updating..." : "Update Password"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
