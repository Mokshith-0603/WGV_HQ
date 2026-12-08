import React, { createContext, useContext, useEffect, useState } from "react";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  sendPasswordResetEmail,
  type User,
} from "firebase/auth";
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { auth, db, isFirebaseConfigured } from "@/lib/firebase";
import { logActivity } from "@/lib/audit";
import type { Invitation, TeamMember } from "@/types";

interface AuthContextValue {
  firebaseUser: User | null;
  member: TeamMember | null;
  loading: boolean;
  authError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  activateInvite: (params: { email: string; inviteCode: string; password: string; name?: string; phone?: string }) => Promise<void>;
  signOut: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [member, setMember] = useState<TeamMember | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      setAuthError("Firebase environment configuration is missing. Check your .env file.");
      setLoading(false);
      return;
    }

    let unsubMember: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, (user) => {
      if (unsubMember) {
        unsubMember();
        unsubMember = null;
      }

      setFirebaseUser(user);

      if (!user) {
        setMember(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      const memberRef = doc(db, "teamMembers", user.uid);
      unsubMember = onSnapshot(
        memberRef,
        (snap) => {
          if (!snap.exists()) {
            setMember(null);
            setLoading(false);
            return;
          }
          const data = { id: snap.id, ...snap.data() } as TeamMember;
          if (!data.isActive) {
            setAuthError("Your WeGoVroom HQ account has been deactivated. Contact a Super Admin.");
            setMember(null);
            setLoading(false);
            return;
          }
          setMember(data);
          setAuthError(null);
          setLoading(false);
        },
        (err) => {
          console.error("Error loading member profile:", err);
          setAuthError("Unable to verify internal team profile. Ensure your account is authorized.");
          setMember(null);
          setLoading(false);
        }
      );
    });

    return () => {
      unsubAuth();
      if (unsubMember) unsubMember();
    };
  }, []);

  const signIn = async (email: string, password: string) => {
    setAuthError(null);
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    const memberSnap = await getDoc(doc(db, "teamMembers", cred.user.uid));
    if (!memberSnap.exists()) {
      await firebaseSignOut(auth);
      throw new Error("This account is not provisioned in WeGoVroom HQ. Activate an invitation first.");
    }
    const profile = memberSnap.data() as TeamMember;
    if (!profile.isActive) {
      await firebaseSignOut(auth);
      throw new Error("Your team account is currently inactive. Contact an administrator.");
    }
    await updateDoc(doc(db, "teamMembers", cred.user.uid), {
      lastLoginAt: serverTimestamp(),
    }).catch(() => {});
    await logActivity({
      actor: { uid: cred.user.uid, name: profile.name, role: profile.role },
      actionType: "auth",
      entityType: "teamMember",
      entityId: cred.user.uid,
      entityTitle: profile.name,
      summary: `${profile.name} signed in to WeGoVroom HQ`,
    });
  };

  const activateInvite = async ({
    email,
    inviteCode,
    password,
    name,
    phone,
  }: {
    email: string;
    inviteCode: string;
    password: string;
    name?: string;
    phone?: string;
  }) => {
    setAuthError(null);
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedCode = inviteCode.trim().toUpperCase();

    const cred = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
    try {
      const inviteRef = doc(db, "invitations", normalizedEmail);
      const inviteSnap = await getDoc(inviteRef);
      if (!inviteSnap.exists()) {
        throw new Error("No invitation found for this email address.");
      }
      const invite = inviteSnap.data() as Invitation;
      if (invite.status !== "pending") {
        throw new Error("This invitation has already been used or revoked.");
      }
      if (invite.inviteCode.toUpperCase() !== normalizedCode) {
        throw new Error("Invalid invitation code.");
      }

      const finalName = name?.trim() || invite.name;
      const finalPhone = phone?.trim() || invite.phone || "";
      const today = new Date().toISOString().slice(0, 10);

      await setDoc(doc(db, "teamMembers", cred.user.uid), {
        uid: cred.user.uid,
        name: finalName,
        email: normalizedEmail,
        phone: finalPhone,
        department: invite.department,
        designation: invite.designation,
        role: invite.role,
        joiningDate: today,
        responsibilities: "",
        avatarUrl: "",
        bio: "",
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      });

      await updateDoc(inviteRef, {
        status: "accepted",
        acceptedAt: serverTimestamp(),
        acceptedByUid: cred.user.uid,
      });

      await logActivity({
        actor: { uid: cred.user.uid, name: finalName, role: invite.role },
        actionType: "create",
        entityType: "teamMember",
        entityId: cred.user.uid,
        entityTitle: finalName,
        summary: `${finalName} activated their invite and joined ${invite.department}`,
      });
    } catch (err) {
      await firebaseSignOut(auth).catch(() => {});
      throw err;
    }
  };

  const signOut = async () => {
    await firebaseSignOut(auth);
    setMember(null);
  };

  const sendPasswordReset = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        member,
        loading,
        authError,
        signIn,
        activateInvite,
        signOut,
        sendPasswordReset,
        clearAuthError: () => setAuthError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
