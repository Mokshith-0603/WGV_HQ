import { useEffect, useState } from "react";
import {
  collection,
  onSnapshot,
  query,
  type QueryCompositeFilterConstraint,
  type QueryConstraint,
} from "firebase/firestore";
import { db } from "@/lib/firebase";

export function useFirestoreCollection<T extends { id: string }>(
  collectionName: string,
  constraints: QueryConstraint[] | QueryCompositeFilterConstraint = [],
  enabled = true,
  queryKey = ""
) {
  const [data, setData] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }

    setLoading(true);
    const colRef = collection(db, collectionName);
    const q = Array.isArray(constraints)
      ? constraints.length > 0
        ? query(colRef, ...constraints)
        : colRef
      : query(colRef, constraints);

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const rows = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...docSnap.data(),
        })) as T[];
        setData(rows);
        setError(null);
        setLoading(false);
      },
      (err) => {
        console.error(`Firestore subscription error [${collectionName}]:`, err);
        setError(err.message || `Failed to load ${collectionName}`);
        setLoading(false);
      }
    );

    return () => unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collectionName, enabled, queryKey]);

  return { data, loading, error };
}
