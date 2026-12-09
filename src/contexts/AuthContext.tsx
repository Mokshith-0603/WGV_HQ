import React, { createContext, useContext, useEffect, useState } from "react";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  sendPasswordResetEmail,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  type User,
} from "firebase/auth";
import { doc, getDoc, onSnapshot, serverTimestamp, updateDoc } from "firebase/firestore";
import { auth, db, isFirebaseConfigured } from "@/lib/firebase";
import { logActivity } from "@/lib/audit";
import type { TeamMember } from "@/types";

interface AuthContextValue {
  firebaseUser: User | null;
  member: TeamMember | null;
  loading: boolean;
  authError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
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
      throw new Error("This account is not provisioned in WeGoVroom HQ. Ask an administrator to create your account.");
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

  const signOut = async () => {
    await firebaseSignOut(auth);
    setMember(null);
  };

  const sendPasswordReset = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const changePassword = async (currentPassword: string, newPassword: string) => {
    if (!firebaseUser || !firebaseUser.email) {
      throw new Error("No authenticated user session found.");
    }
    const credential = EmailAuthProvider.credential(firebaseUser.email, currentPassword);
    await reauthenticateWithCredential(firebaseUser, credential);
    await updatePassword(firebaseUser, newPassword);
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        member,
        loading,
        authError,
        signIn,
        signOut,
        sendPasswordReset,
        changePassword,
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
