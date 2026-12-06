import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { DispatchTask, MicropaymentReceipt } from '../types/marketplace';
import type { DatabaseDispatchRecord } from '../engine/complianceAudit';
import { calculateEscrowCentsSplit, usdToCents } from '../engine/stripeEscrow';

export interface BusinessAccountSession {
  uid: string;
  email: string;
  displayName: string;
  domain: string;
  orgId: string;
  accessTier?: 'production' | 'sandbox';
  authProvider?: 'google.com' | 'github.com';
  githubLogin?: string;
  avatarUrl?: string | null;
}

/**
 * Ensures the verified business user's organization workspace, non-PII membership record,
 * and strictly isolated private PII profile exist in Firestore.
 */
export async function ensureBusinessOrganizationMembership(
  session: BusinessAccountSession,
): Promise<void> {
  const orgPath = `organizations/${session.orgId}`;
  const memberPath = `organizations/${session.orgId}/members/${session.uid}`;
  const profilePath = `users/${session.uid}/private/profile`;

  try {
    const [orgSnap, memberSnap, profileSnap] = await Promise.all([
      getDoc(doc(db, orgPath)),
      getDoc(doc(db, memberPath)),
      getDoc(doc(db, profilePath)),
    ]);

    const batch = writeBatch(db);
    let hasWrites = false;

    if (!orgSnap.exists()) {
      batch.set(doc(db, orgPath), {
        orgId: session.orgId,
        domain: session.domain,
        displayName: session.domain,
        createdByUid: session.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      hasWrites = true;
    }

    if (!memberSnap.exists()) {
      batch.set(doc(db, memberPath), {
        uid: session.uid,
        organizationDomain: session.domain,
        displayName: session.displayName.slice(0, 120),
        role: 'member',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      hasWrites = true;
    }

    if (!profileSnap.exists()) {
      batch.set(doc(db, profilePath), {
        uid: session.uid,
        email: session.email,
        organizationDomain: session.domain,
        displayName: session.displayName.slice(0, 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      hasWrites = true;
    }

    if (hasWrites) {
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, orgPath);
  }
}

/**
 * Atomically persists a new DispatchRecord and its linked StripePaymentRecord
 * inside the verified business organization.
 */
export async function persistDispatchAndEscrow(
  session: BusinessAccountSession,
  task: DispatchTask,
  providerName: string,
): Promise<void> {
  const dispatchPath = `organizations/${session.orgId}/dispatches/${task.id}`;
  const paymentId = `pay-${task.id}`;
  const paymentPath = `organizations/${session.orgId}/payments/${paymentId}`;
  const centsSplit = calculateEscrowCentsSplit(usdToCents(task.escrowUsd));

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, dispatchPath), {
      id: task.id,
      organizationDomain: session.domain,
      createdByUid: session.uid,
      title: task.title.slice(0, 160),
      objective: task.objective.slice(0, 1200),
      vertical: task.vertical,
      state: task.state,
      slaTier: task.slaTier,
      primaryAgentId: task.primaryAgentId,
      primaryAgentName: task.primaryAgentName.slice(0, 120),
      escrowUsd: task.escrowUsd,
      platformFeeUsd: task.platformFeeUsd,
      providerPayoutUsd: task.providerPayoutUsd,
      progressPct: task.progressPct,
      stripePaymentIntentId: task.stripePaymentIntentId ?? '',
      stripePaymentStatus: task.stripePaymentStatus ?? 'unconfigured',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, paymentPath), {
      id: paymentId,
      organizationDomain: session.domain,
      createdByUid: session.uid,
      dispatchId: task.id,
      agentName: task.primaryAgentName.slice(0, 120),
      provider: providerName.slice(0, 120),
      type: 'escrow_intent',
      stripeObjectId: task.stripePaymentIntentId ?? '',
      status:
        task.stripePaymentStatus === 'requires_capture' ||
        task.stripePaymentStatus === 'requires_payment_method' ||
        task.stripePaymentStatus === 'succeeded' ||
        task.stripePaymentStatus === 'canceled'
          ? task.stripePaymentStatus
          : 'pending',
      amountCents: centsSplit.amountCents,
      platformFeeCents: centsSplit.platformFeeCents,
      providerPayoutCents: centsSplit.providerPayoutCents,
      currency: 'usd',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, dispatchPath);
  }
}

export async function updatePersistedDispatchState(
  session: BusinessAccountSession,
  taskId: string,
  updates: {
    state: DispatchTask['state'];
    progressPct: number;
    stripePaymentStatus: NonNullable<DispatchTask['stripePaymentStatus']>;
  },
): Promise<void> {
  const dispatchPath = `organizations/${session.orgId}/dispatches/${taskId}`;
  try {
    await updateDoc(doc(db, dispatchPath), {
      state: updates.state,
      progressPct: updates.progressPct,
      stripePaymentStatus: updates.stripePaymentStatus,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Seed-only tasks not created in Firestore are silently skipped
  }
}

/**
 * Persists an immutable MPP or x402 HTTP 402 pay-per-call settlement receipt
 * inside the verified business organization's micropayments subcollection.
 */
export async function persistMicropaymentReceipt(
  session: BusinessAccountSession,
  receipt: MicropaymentReceipt,
): Promise<void> {
  const receiptPath = `organizations/${session.orgId}/micropayments/${receipt.id}`;
  try {
    await setDoc(doc(db, receiptPath), {
      id: receipt.id.slice(0, 80),
      organizationDomain: session.domain,
      createdByUid: session.uid,
      protocol: receipt.protocol,
      rail: receipt.rail.slice(0, 64),
      network: receipt.network.slice(0, 64),
      agentId: receipt.agentId.slice(0, 80),
      agentName: receipt.agentName.slice(0, 120),
      mcpServerSlug: receipt.mcpServerSlug.slice(0, 80),
      toolName: receipt.toolName.slice(0, 80),
      amountUsd: receipt.amountUsd,
      atomicUnits: receipt.atomicUnits.slice(0, 32),
      asset: receipt.asset,
      status: receipt.status,
      challengeId: receipt.challengeId.slice(0, 120),
      transactionRef: receipt.transactionRef.slice(0, 160),
      latencyMs: Math.max(0, Math.min(60000, Math.round(receipt.latencyMs))),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, receiptPath);
  }
}

function toIsoTimestamp(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate?: unknown }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return '';
}

function mapDispatchSnapshotDoc(snap: QueryDocumentSnapshot): DatabaseDispatchRecord {
  const data = snap.data();
  return {
    id: typeof data.id === 'string' && data.id ? data.id : snap.id,
    organizationDomain:
      typeof data.organizationDomain === 'string' ? data.organizationDomain : '',
    createdByUid: typeof data.createdByUid === 'string' ? data.createdByUid : '',
    title: typeof data.title === 'string' ? data.title : 'Untitled Task',
    objective: typeof data.objective === 'string' ? data.objective : '',
    vertical: typeof data.vertical === 'string' ? data.vertical : 'Compliance & Audit',
    state: (typeof data.state === 'string'
      ? data.state
      : 'submitted') as DatabaseDispatchRecord['state'],
    slaTier: (typeof data.slaTier === 'string'
      ? data.slaTier
      : 'standard') as DatabaseDispatchRecord['slaTier'],
    primaryAgentId: typeof data.primaryAgentId === 'string' ? data.primaryAgentId : '',
    primaryAgentName:
      typeof data.primaryAgentName === 'string' ? data.primaryAgentName : 'Unassigned Agent',
    escrowUsd: typeof data.escrowUsd === 'number' ? data.escrowUsd : 0,
    platformFeeUsd: typeof data.platformFeeUsd === 'number' ? data.platformFeeUsd : 0,
    providerPayoutUsd: typeof data.providerPayoutUsd === 'number' ? data.providerPayoutUsd : 0,
    progressPct: typeof data.progressPct === 'number' ? data.progressPct : 0,
    stripePaymentIntentId:
      typeof data.stripePaymentIntentId === 'string' ? data.stripePaymentIntentId : '',
    stripePaymentStatus: (typeof data.stripePaymentStatus === 'string'
      ? data.stripePaymentStatus
      : 'unconfigured') as DatabaseDispatchRecord['stripePaymentStatus'],
    createdAt: toIsoTimestamp(data.createdAt),
    updatedAt: toIsoTimestamp(data.updatedAt),
  };
}

function sortRecordsNewestFirst(records: DatabaseDispatchRecord[]): DatabaseDispatchRecord[] {
  return [...records].sort((a, b) => {
    const aMs = Date.parse(a.createdAt) || 0;
    const bMs = Date.parse(b.createdAt) || 0;
    return bMs - aMs;
  });
}

function buildOrganizationDispatchesQuery(session: BusinessAccountSession) {
  const dispatchesPath = `organizations/${session.orgId}/dispatches`;
  // Matches firestore.rules `allow list` verbatim (domain + creator isolation)
  const q = query(
    collection(db, dispatchesPath),
    where('organizationDomain', '==', session.domain),
    where('createdByUid', '==', session.uid),
  );
  return { dispatchesPath, q };
}

/**
 * Subscribes in real time to persisted DispatchRecord documents in Firestore
 * for the authenticated business user's organization workspace.
 */
export function subscribeToOrganizationDispatches(
  session: BusinessAccountSession,
  onData: (records: DatabaseDispatchRecord[]) => void,
  onError: (message: string) => void,
): Unsubscribe {
  const { dispatchesPath, q } = buildOrganizationDispatchesQuery(session);
  return onSnapshot(
    q,
    (snapshot) => {
      const records = sortRecordsNewestFirst(snapshot.docs.map(mapDispatchSnapshotDoc));
      onData(records);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, dispatchesPath);
      } catch (structuredErr) {
        onError(
          structuredErr instanceof Error
            ? err.message || 'Permission denied while reading task records from Firestore.'
            : 'Unable to read task records from Firestore.',
        );
      }
    },
  );
}

/**
 * Performs an on-demand Firestore fetch of persisted DispatchRecord documents
 * for the authenticated business user's organization workspace.
 */
export async function fetchOrganizationDispatches(
  session: BusinessAccountSession,
): Promise<DatabaseDispatchRecord[]> {
  const { dispatchesPath, q } = buildOrganizationDispatchesQuery(session);
  try {
    const snapshot = await getDocs(q);
    return sortRecordsNewestFirst(snapshot.docs.map(mapDispatchSnapshotDoc));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, dispatchesPath);
  }
}
