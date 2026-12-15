import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  OperationType,
  PRIMARY_ADMIN_EMAIL,
} from '../firebase.ts';
import type {
  AdminRevenueSummary,
  AdminRevenueTransaction,
  AuthUser,
  DirectTransferClaim,
  ManagerProfile,
  PaymentReceipt,
  PlanId,
} from '../types/fpl.ts';

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val.length > 0) {
    return val;
  }
  return new Date().toISOString();
}

function sanitizeId(raw: string, maxLen = 64): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, maxLen);
}

function randomHex(len = 6): string {
  const bytes = new Uint8Array(Math.ceil(len / 2));
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
    .slice(0, len);
}

function mapDocToAuthUser(docId: string, data: Record<string, unknown>): AuthUser {
  return {
    id: typeof data.uid === 'string' ? data.uid : docId,
    email: typeof data.email === 'string' ? data.email : '',
    fullName: typeof data.fullName === 'string' ? data.fullName : 'FPL Manager',
    role: data.role === 'admin' ? 'admin' : 'manager',
    fplManagerId: typeof data.fplManagerId === 'number' ? data.fplManagerId : null,
    fplTeamName: typeof data.fplTeamName === 'string' ? data.fplTeamName : null,
    fplManagerName: typeof data.fplManagerName === 'string' ? data.fplManagerName : null,
    isPro: Boolean(data.isPro),
    proPlanName: typeof data.proPlanName === 'string' ? data.proPlanName : null,
    createdAt: toIsoString(data.createdAt),
  };
}

function mapDocToClaim(docId: string, data: Record<string, unknown>): DirectTransferClaim & { userId: string } {
  const planId: PlanId = data.planId === 'season' ? 'season' : 'monthly';
  return {
    claimId: typeof data.claimId === 'string' ? data.claimId : docId,
    userId: typeof data.userId === 'string' ? data.userId : '',
    planId,
    planName:
      typeof data.planName === 'string'
        ? data.planName
        : planId === 'season'
        ? 'Full Season Pass (One-Time)'
        : 'Monthly Pass',
    amountNgn: typeof data.amountNgn === 'number' ? data.amountNgn : planId === 'season' ? 6500 : 1000,
    fullName: typeof data.fullName === 'string' ? data.fullName : 'Customer',
    email: typeof data.email === 'string' ? data.email : '',
    whatsappNumber: typeof data.whatsappNumber === 'string' ? data.whatsappNumber : '',
    senderAccountName: typeof data.senderAccountName === 'string' ? data.senderAccountName : '',
    bankUsed: typeof data.bankUsed === 'string' ? data.bankUsed : 'Nigerian Bank',
    receiptFileName: typeof data.receiptNote === 'string' ? data.receiptNote : undefined,
    status:
      data.status === 'confirmed' || data.status === 'rejected'
        ? data.status
        : 'pending_verification',
    decisionNote: typeof data.decisionNote === 'string' ? data.decisionNote : undefined,
    submittedAt: toIsoString(data.createdAt),
    decidedAt: data.decidedAt ? toIsoString(data.decidedAt) : undefined,
  };
}

export async function ensureUserProfile(fbUser: User): Promise<AuthUser> {
  const uid = fbUser.uid;
  const userRef = doc(db, 'users', uid);
  const path = `users/${uid}`;

  try {
    const snap = await getDoc(userRef);
    const emailLower = (fbUser.email ?? '').trim().toLowerCase();
    const isBootstrapAdmin =
      emailLower === PRIMARY_ADMIN_EMAIL && fbUser.emailVerified === true;

    if (snap.exists()) {
      const existingData = snap.data() as Record<string, unknown>;
      // Ensure bootstrapped admin email is always promoted to admin role if needed
      if (isBootstrapAdmin && existingData.role !== 'admin') {
        await updateDoc(userRef, {
          role: 'admin',
          isPro: true,
          proPlanName: 'Admin Full Access',
          updatedAt: serverTimestamp(),
        });
        return mapDocToAuthUser(uid, {
          ...existingData,
          role: 'admin',
          isPro: true,
          proPlanName: 'Admin Full Access',
        });
      }
      return mapDocToAuthUser(uid, existingData);
    }

    const displayName = (fbUser.displayName ?? emailLower.split('@')[0] ?? 'FPL Manager')
      .trim()
      .slice(0, 100);
    const safeName = displayName.length >= 2 ? displayName : 'FPL Manager';

    const payload = {
      uid,
      email: emailLower,
      fullName: safeName,
      role: isBootstrapAdmin ? 'admin' : 'manager',
      fplManagerId: null,
      fplTeamName: null,
      fplManagerName: null,
      isPro: isBootstrapAdmin,
      proPlanName: isBootstrapAdmin ? 'Admin Full Access' : null,
      proReceiptRef: null,
      paystackReference: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(userRef, payload);
    return mapDocToAuthUser(uid, {
      ...payload,
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeUserProfile(
  uid: string,
  onUpdate: (user: AuthUser, raw: { paystackReference?: string | null; proReceiptRef?: string | null }) => void
): Unsubscribe {
  const userRef = doc(db, 'users', uid);
  const path = `users/${uid}`;
  return onSnapshot(
    userRef,
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as Record<string, unknown>;
      onUpdate(mapDocToAuthUser(uid, data), {
        paystackReference: typeof data.paystackReference === 'string' ? data.paystackReference : null,
        proReceiptRef: typeof data.proReceiptRef === 'string' ? data.proReceiptRef : null,
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function saveConfirmedFplTeam(uid: string, profile: ManagerProfile): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      fplManagerId: Math.round(profile.id),
      fplTeamName: profile.teamName.trim().slice(0, 100),
      fplManagerName: profile.managerName.trim().slice(0, 100),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveUserPaystackReference(uid: string, reference: string): Promise<void> {
  const cleanRef = sanitizeId(reference, 64);
  if (cleanRef.length < 6) return;
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      paystackReference: cleanRef,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function submitBankTransferClaim(
  uid: string,
  input: {
    planId: PlanId;
    fullName: string;
    email: string;
    whatsappNumber: string;
    senderAccountName: string;
    bankUsed: string;
    receiptNote?: string;
  }
): Promise<DirectTransferClaim> {
  const claimId = `FPLO-TRF-${randomHex(6)}`;
  const path = `transferClaims/${claimId}`;
  const planName =
    input.planId === 'season' ? 'Full Season Pass (One-Time)' : 'Monthly Pass';
  const amountNgn = input.planId === 'season' ? 6500 : 1000;

  const cleanNote = input.receiptNote?.trim() ? input.receiptNote.trim().slice(0, 120) : null;

  const payload = {
    claimId,
    userId: uid,
    planId: input.planId,
    planName,
    amountNgn,
    fullName: input.fullName.trim().slice(0, 100),
    email: input.email.trim().toLowerCase().slice(0, 160),
    whatsappNumber: input.whatsappNumber.trim().slice(0, 24),
    senderAccountName: input.senderAccountName.trim().slice(0, 120),
    bankUsed: input.bankUsed.trim().slice(0, 60),
    receiptNote: cleanNote,
    status: 'pending_verification' as const,
    decisionNote: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    decidedAt: null,
  };

  try {
    await setDoc(doc(db, 'transferClaims', claimId), payload);
    return {
      claimId,
      planId: input.planId,
      planName,
      amountNgn,
      fullName: payload.fullName,
      email: payload.email,
      whatsappNumber: payload.whatsappNumber,
      senderAccountName: payload.senderAccountName,
      bankUsed: payload.bankUsed,
      receiptFileName: cleanNote ?? undefined,
      status: 'pending_verification',
      submittedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeUserTransferClaims(
  uid: string,
  onUpdate: (claims: DirectTransferClaim[]) => void
): Unsubscribe {
  const path = 'transferClaims';
  const q = query(
    collection(db, path),
    where('userId', '==', uid),
    limit(20)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapDocToClaim(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
      onUpdate(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function fetchUserConfirmedReceipt(paymentId: string): Promise<PaymentReceipt | null> {
  const cleanId = sanitizeId(paymentId, 64);
  if (!cleanId) return null;
  const path = `payments/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'payments', cleanId));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      reference: typeof data.paymentId === 'string' ? data.paymentId : cleanId,
      planId: data.planId === 'season' ? 'season' : 'monthly',
      planName: typeof data.planName === 'string' ? data.planName : 'Monthly Pass',
      amountNgn: typeof data.amountNgn === 'number' ? data.amountNgn : 1000,
      currency: 'NGN',
      email: typeof data.email === 'string' ? data.email : '',
      channel:
        typeof data.channel === 'string'
          ? (data.channel as PaymentReceipt['channel'])
          : 'Direct Bank Transfer',
      merchantName: typeof data.merchantName === 'string' ? data.merchantName : 'FPL Oracle',
      paidAt: toIsoString(data.createdAt),
      mode: data.mode === 'test' ? 'test' : 'live',
      billingTerms:
        typeof data.billingTerms === 'string'
          ? data.billingTerms
          : 'Verified Pro Pass access',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

// ---------------------------------------------------------------------------
// ADMIN-ONLY FIRESTORE OPERATIONS (Strictly Enforced by firestore.rules)
// ---------------------------------------------------------------------------
export async function fetchAllUsersAdmin(): Promise<AuthUser[]> {
  const path = 'users';
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('createdAt', 'desc'), limit(200))
    );
    return snap.docs.map((d) => mapDocToAuthUser(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllTransferClaimsAdmin(): Promise<
  Array<DirectTransferClaim & { userId: string }>
> {
  const path = 'transferClaims';
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('createdAt', 'desc'), limit(200))
    );
    return snap.docs.map((d) => mapDocToClaim(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllPaymentsAdmin(): Promise<AdminRevenueTransaction[]> {
  const path = 'payments';
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('createdAt', 'desc'), limit(200))
    );
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        reference: typeof data.paymentId === 'string' ? data.paymentId : d.id,
        email: typeof data.email === 'string' ? data.email : '',
        planId: data.planId === 'season' ? 'season' : 'monthly',
        planName: typeof data.planName === 'string' ? data.planName : 'Monthly Pass',
        amountNgn: typeof data.amountNgn === 'number' ? data.amountNgn : 0,
        channel:
          typeof data.channel === 'string'
            ? (data.channel as PaymentReceipt['channel'])
            : 'Direct Bank Transfer',
        paidAt: toIsoString(data.createdAt),
        mode: data.mode === 'test' ? 'test' : 'live',
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function computeAdminRevenueSummary(
  transactions: AdminRevenueTransaction[],
  claims: DirectTransferClaim[],
  users: AuthUser[]
): AdminRevenueSummary & {
  activeProUsersCount: number;
  proUsersEstimatedValueNgn: number;
  displayBalanceNgn: number;
} {
  const todayIsoDate = new Date().toISOString().slice(0, 10);

  let totalConfirmedNgn = 0;
  let paystackRevenueNgn = 0;
  let paystackCount = 0;
  let bankTransferRevenueNgn = 0;
  let bankTransferCount = 0;
  let monthlyPassNgn = 0;
  let monthlyPassCount = 0;
  let seasonPassNgn = 0;
  let seasonPassCount = 0;
  let todayRevenueNgn = 0;
  let todayCount = 0;

  for (const tx of transactions) {
    const amount = Number.isFinite(tx.amountNgn) ? Math.max(0, tx.amountNgn) : 0;
    totalConfirmedNgn += amount;

    if (tx.channel === 'Direct Bank Transfer') {
      bankTransferRevenueNgn += amount;
      bankTransferCount += 1;
    } else {
      paystackRevenueNgn += amount;
      paystackCount += 1;
    }

    if (tx.planId === 'season') {
      seasonPassNgn += amount;
      seasonPassCount += 1;
    } else {
      monthlyPassNgn += amount;
      monthlyPassCount += 1;
    }

    if (tx.paidAt.slice(0, 10) === todayIsoDate) {
      todayRevenueNgn += amount;
      todayCount += 1;
    }
  }

  let pendingTransfersNgn = 0;
  let pendingTransfersCount = 0;
  for (const c of claims) {
    if (c.status === 'pending_verification') {
      pendingTransfersNgn += c.amountNgn;
      pendingTransfersCount += 1;
    }
  }

  // Count active non-admin Pro accounts and their plan value (₦1,000 Monthly / ₦6,500 Season)
  let activeProUsersCount = 0;
  let proUsersEstimatedValueNgn = 0;
  for (const u of users) {
    if (u.role === 'admin' || !u.isPro) continue;
    activeProUsersCount += 1;
    const isSeason = /season/i.test(u.proPlanName ?? '');
    proUsersEstimatedValueNgn += isSeason ? 6500 : 1000;
  }

  const estimatedPaystackFeesNgn = Math.round(paystackRevenueNgn * 0.015);
  const netEarningsNgn = Math.max(0, totalConfirmedNgn - estimatedPaystackFeesNgn);
  // Show real confirmed balance; if admin also granted Pro users directly, reflect higher of confirmed or active Pro value in the breakdown
  const displayBalanceNgn = Math.max(netEarningsNgn, proUsersEstimatedValueNgn);

  return {
    totalConfirmedNgn,
    totalTransactions: transactions.length,
    estimatedPaystackFeesNgn,
    netEarningsNgn,
    paystackRevenueNgn,
    paystackCount,
    bankTransferRevenueNgn,
    bankTransferCount,
    monthlyPassNgn,
    monthlyPassCount,
    seasonPassNgn,
    seasonPassCount,
    todayRevenueNgn,
    todayCount,
    pendingTransfersNgn,
    pendingTransfersCount,
    transactions,
    activeProUsersCount,
    proUsersEstimatedValueNgn,
    displayBalanceNgn,
  };
}

export async function adminDecideTransferClaim(
  claim: DirectTransferClaim & { userId: string },
  decision: 'confirm' | 'reject',
  merchantName = 'FPL Oracle'
): Promise<void> {
  const claimRef = doc(db, 'transferClaims', claim.claimId);
  const path = `transferClaims/${claim.claimId}`;

  try {
    if (decision === 'reject') {
      await updateDoc(claimRef, {
        status: 'rejected',
        decisionNote:
          'Credit has not reflected on our OPAY bank statement yet. Please send your Bank Session ID so we can trace it.',
        decidedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const batch = writeBatch(db);
    const billingTerms =
      claim.planId === 'season'
        ? '₦6,500 one-time · Valid through GW 38 · Zero recurring charges'
        : '₦1,000 monthly · Cancel anytime with 1 click';

    batch.update(claimRef, {
      status: 'confirmed',
      decisionNote: 'Bank credit confirmed on live OPAY statement.',
      decidedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'payments', claim.claimId), {
      paymentId: claim.claimId,
      userId: claim.userId,
      email: claim.email,
      planId: claim.planId,
      planName: claim.planName,
      amountNgn: claim.amountNgn,
      channel: 'Direct Bank Transfer',
      merchantName: merchantName.slice(0, 100),
      billingTerms,
      mode: 'live',
      createdAt: serverTimestamp(),
    });

    if (claim.userId) {
      batch.update(doc(db, 'users', claim.userId), {
        isPro: true,
        proPlanName: claim.planName,
        proReceiptRef: claim.claimId,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminToggleUserPro(
  targetUser: AuthUser,
  nextIsPro: boolean,
  planId: PlanId = 'monthly',
  merchantName = 'FPL Oracle'
): Promise<void> {
  const userRef = doc(db, 'users', targetUser.id);
  const path = `users/${targetUser.id}`;

  try {
    if (!nextIsPro) {
      await updateDoc(userRef, {
        isPro: false,
        proPlanName: null,
        proReceiptRef: null,
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const paymentId = `FPLO-PRO-${randomHex(6)}`;
    const planName =
      planId === 'season' ? 'Full Season Pass (One-Time)' : 'Monthly Pass';
    const amountNgn = planId === 'season' ? 6500 : 1000;
    const billingTerms =
      planId === 'season'
        ? '₦6,500 one-time · Valid through GW 38 · Zero recurring charges'
        : '₦1,000 monthly · Cancel anytime with 1 click';

    const batch = writeBatch(db);
    batch.update(userRef, {
      isPro: true,
      proPlanName: planName,
      proReceiptRef: paymentId,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'payments', paymentId), {
      paymentId,
      userId: targetUser.id,
      email: targetUser.email,
      planId,
      planName,
      amountNgn,
      channel: 'Direct Bank Transfer',
      merchantName: merchantName.slice(0, 100),
      billingTerms,
      mode: 'live',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminUpdateUserFplId(
  targetUserId: string,
  fplManagerId: number
): Promise<void> {
  const path = `users/${targetUserId}`;
  try {
    await updateDoc(doc(db, 'users', targetUserId), {
      fplManagerId: Math.round(fplManagerId),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
