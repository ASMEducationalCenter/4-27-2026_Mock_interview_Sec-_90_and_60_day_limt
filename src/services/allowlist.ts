import {
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  collection,
  getDocs,
  Timestamp,
} from "firebase/firestore";

import {
  db,
  isFirebaseConfigured,
  handleFirestoreError,
  OperationType,
  ADMIN_EMAIL,
  DEFAULT_TRIAL_DAYS,
  type TrialDays,
} from "./firebase";

/**
 * Check if a user is allowed to access the app.
 * - Admin is always allowed
 * - Must exist in allowlist
 * - Must be enabled
 * - Must not be expired
 */
export async function isEmailAllowlisted(email: string): Promise<boolean> {
  // Allow all in dev if Firebase not set up
  if (!isFirebaseConfigured || !db) {
    console.warn("Firebase not configured. Allowing all emails for development.");
    return true;
  }

  const emailNormalized = email.trim().toLowerCase();

  // Admin bypass
  if (emailNormalized === ADMIN_EMAIL.toLowerCase()) return true;

  const ref = doc(db, "allowlist", emailNormalized);

  try {
    const snap = await getDoc(ref);

    // Not in allowlist
    if (!snap.exists()) return false;

    const data = snap.data() as {
      enabled?: boolean;
      expiresAt?: Timestamp;
      trialDays?: TrialDays;
    };

    // Disabled manually
    if (data?.enabled === false) return false;

    // Expired
    if (data?.expiresAt && data.expiresAt.toDate() < new Date()) {
      return false;
    }

    return true;
  } catch (error: any) {
    // If denied, treat as not allowed
    const msg = String(error.message || "").toLowerCase();
    if (msg.includes("permission") || msg.includes("insufficient")) {
      console.warn("Allowlist check denied - likely not on the list.");
      return false;
    }

    // Log structured error
    handleFirestoreError(error, OperationType.GET, `allowlist/${emailNormalized}`);
    return false;
  }
}

/**
 * Add a user to the allowlist
 * - Sets enabled = true
 * - Adds created time
 * - Sets expiration based on selected trial duration
 */
export async function addEmailToAllowlist(
  email: string,
  trialDays: TrialDays = DEFAULT_TRIAL_DAYS
): Promise<void> {
  if (!db) return;

  const emailNormalized = email.trim().toLowerCase();
  const ref = doc(db, "allowlist", emailNormalized);

  try {
    const now = new Date();

    // Set expiration date based on selected duration
    const expires = new Date(now);
    expires.setDate(expires.getDate() + trialDays);

    await setDoc(ref, {
      enabled: true,
      trialDays,
      addedAt: Timestamp.fromDate(now),
      expiresAt: Timestamp.fromDate(expires),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `allowlist/${emailNormalized}`);
  }
}

/**
 * Remove user from allowlist
 */
export async function removeEmailFromAllowlist(email: string): Promise<void> {
  if (!db) return;

  const emailNormalized = email.trim().toLowerCase();
  const ref = doc(db, "allowlist", emailNormalized);

  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `allowlist/${emailNormalized}`);
  }
}

/**
 * Get all allowlisted users (admin use)
 */
export async function listAllowlistedUsers(): Promise<{
  email: string;
  addedAt?: Timestamp;
  expiresAt?: Timestamp;
  enabled?: boolean;
  trialDays?: TrialDays;
}[]> {
  if (!db) return [];

  try {
    const snap = await getDocs(collection(db, "allowlist"));

    return snap.docs.map((d) => ({
      email: d.id,
      ...(d.data() as {
        addedAt?: Timestamp;
        expiresAt?: Timestamp;
        enabled?: boolean;
        trialDays?: TrialDays;
      }),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "allowlist");
    return [];
  }
}
