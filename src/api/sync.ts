/**
 * SYNC (runs automatically: after every change, when the connection comes
 * back, when the app is opened, every few minutes, and on Android in the
 * background).
 *
 * 1. Upload new bill photos.
 * 2. Send every PENDING entry (and custom categories). The server checks the
 *    sender's access level, stores accepted entries in the Google Sheet and
 *    refuses the rest with a reason.
 * 3. Receive the team's data as this person's level may see it.
 *
 * runSync() only reads a snapshot; applySyncResult() merges the answer into
 * the LATEST local data, so anything logged during a sync is never lost.
 */
import { KEEP_LOCAL_AFTER_UPLOAD, receiptBase64 } from '../receipts/receiptStore';
import { normaliseBudget, normaliseCategory, normaliseInventory, normaliseMember, normaliseOrg, normaliseTxn } from '../storage/db';
import type { CustomCategory, GoogleSession, Inventory, LedgerData, Transaction } from '../types';
import { call, isAuthError, isOffline, type SyncResponse } from './client';
import type { Cell } from './summary';

export interface SyncReport {
  sent: number;
  refused: { id: string; reason: string }[];
  billsUploaded: number;
  billUploadErrors: number;
}

export interface SyncOutcome {
  /** id -> updatedAt of each entry that was sent */
  sent: Record<string, string>;
  uploads: Record<string, { driveFileId: string; driveUrl: string; localRef: string }>;
  response: SyncResponse;
  report: SyncReport;
}

const safeName = (s: string) =>
  s
    .replace(/[^A-Za-z0-9 _-]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 40) || 'bill';

/** What goes over the wire: no device-only fields. */
function toWire(t: Transaction, upload?: { driveFileId: string; driveUrl: string }) {
  const receipt = t.receipt
    ? {
        driveFileId: upload?.driveFileId ?? t.receipt.driveFileId,
        driveUrl: upload?.driveUrl ?? t.receipt.driveUrl,
        ocrText: t.receipt.ocrText,
      }
    : null;
  return {
    id: t.id,
    entryType: t.entryType,
    date: t.date,
    time: t.time,
    paidById: t.paidById,
    accountType: t.accountType,
    bankDetails: t.bankDetails,
    category: t.category,
    description: t.description,
    totalPaise: t.totalPaise,
    sponsoredPaise: t.sponsoredPaise,
    splitType: t.splitType,
    shares: t.shares,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    status: t.status,
    receipt,
  };
}

export async function runSync(
  data: LedgerData,
  session: GoogleSession,
  opts: { summary?: Cell[][]; canUpload: boolean },
): Promise<SyncOutcome> {
  const token = session.apiToken;
  const pending = data.transactions.filter((t) => t.syncStatus === 'PENDING');

  // 1. bill photos
  const uploads: SyncOutcome['uploads'] = {};
  let uploadErrors = 0;
  if (opts.canUpload) {
    for (const t of pending) {
      if (t.status !== 'ACTIVE' || !t.receipt?.localRef || t.receipt.driveFileId) continue;
      const b64 = await receiptBase64(t.receipt.localRef);
      if (!b64) {
        uploadErrors += 1;
        continue;
      }
      try {
        const name = `${t.date}_${safeName(t.description || t.category)}_${t.id.slice(0, 8)}.jpg`;
        const r = await call<{ fileId: string; url: string }>('uploadBill', { token, name, mime: 'image/jpeg', base64: b64 }, 120_000);
        uploads[t.id] = { driveFileId: r.fileId, driveUrl: r.url, localRef: t.receipt.localRef };
      } catch (e) {
        if (isOffline(e) || isAuthError(e)) throw e;
        uploadErrors += 1;
      }
    }
  }

  // 2 + 3. send pending entries, receive the team's data
  const sent: Record<string, string> = {};
  for (const t of pending) sent[t.id] = t.updatedAt;
  const response = await call<SyncResponse>('sync', {
    token,
    push: {
      transactions: pending.map((t) => toWire(t, uploads[t.id])),
      categories: data.categories,
    },
    ...(opts.summary ? { summary: opts.summary } : {}),
  });

  const refused = (response.rejected ?? []).filter((r) => sent[r.id] !== undefined);
  return {
    sent,
    uploads,
    response,
    report: {
      sent: (response.accepted ?? []).length,
      refused,
      billsUploaded: Object.keys(uploads).length,
      billUploadErrors: uploadErrors,
    },
  };
}

/** A slow sync must not bring back the stock from before a change made meanwhile. */
export function newerInventory(local: Inventory | null, received: Inventory | null): Inventory | null {
  return local && received && local.asOf > received.asOf ? local : received;
}

/** Merge the server's answer into the latest local data. */
export function applySyncResult(latest: LedgerData, out: SyncOutcome): LedgerData {
  const r = out.response;
  const me = normaliseMember(r.me);
  if (!r.access) return { ...latest, me, inventory: null, org: { ...latest.org, name: r.org?.name || latest.org.name } };

  const accepted = new Set(r.accepted ?? []);
  const refused = new Map((r.rejected ?? []).map((x) => [x.id, x.reason]));
  const localById = new Map(latest.transactions.map((t) => [t.id, t]));
  const serverTxns = (r.transactions ?? []).map(normaliseTxn).filter((t): t is Transaction => !!t);
  const serverIds = new Set(serverTxns.map((t) => t.id));

  /** A local entry the server has not confirmed yet (edited during the sync, or refused). */
  const keepLocal = (t: Transaction): Transaction => {
    const up = out.uploads[t.id];
    let next = t;
    if (up && next.receipt && next.receipt.localRef === up.localRef) {
      next = { ...next, receipt: { ...next.receipt, driveFileId: up.driveFileId, driveUrl: up.driveUrl } };
    }
    if (out.sent[t.id] === t.updatedAt && refused.has(t.id)) next = { ...next, syncError: refused.get(t.id)! };
    return next;
  };

  const txns: Transaction[] = [];
  for (const st of serverTxns) {
    const local = localById.get(st.id);
    const confirmed = !local || local.syncStatus === 'SYNCED' || (accepted.has(st.id) && out.sent[st.id] === local.updatedAt);
    if (!confirmed) {
      txns.push(keepLocal(local!));
      continue;
    }
    const localRef = local?.receipt?.localRef ?? '';
    txns.push({
      ...st,
      syncStatus: 'SYNCED',
      syncError: '',
      receipt: st.receipt ? { ...st.receipt, localRef: KEEP_LOCAL_AFTER_UPLOAD || !st.receipt.driveUrl ? localRef : '' } : null,
    });
  }
  // Entries the server does not have: keep the unsent ones; synced ones were removed or are hidden now.
  for (const t of latest.transactions) {
    if (!serverIds.has(t.id) && t.syncStatus === 'PENDING') txns.push(keepLocal(t));
  }

  // Categories: newest wins, by name.
  const cats = new Map<string, CustomCategory>();
  for (const c of (r.categories ?? []).map(normaliseCategory)) if (c) cats.set(c.name.toLowerCase(), c);
  for (const c of latest.categories) {
    const cur = cats.get(c.name.toLowerCase());
    if (!cur || c.updatedAt > cur.updatedAt) cats.set(c.name.toLowerCase(), c);
  }

  return {
    me,
    members: (r.members ?? []).map(normaliseMember).filter((m): m is NonNullable<typeof m> => !!m),
    transactions: txns,
    categories: [...cats.values()],
    budgets: (r.budgets ?? []).map(normaliseBudget).filter((b): b is NonNullable<typeof b> => !!b),
    inventory: newerInventory(latest.inventory, normaliseInventory(r.inventory)),
    org: normaliseOrg({ ...latest.org, ...r.org }),
  };
}

/** Local photo copies that are now safely on the server (web drops them to save browser storage). */
export function uploadedLocalRefs(out: SyncOutcome, merged: LedgerData): string[] {
  if (KEEP_LOCAL_AFTER_UPLOAD) return [];
  const stillUsed = new Set(merged.transactions.map((t) => t.receipt?.localRef).filter(Boolean));
  return Object.values(out.uploads)
    .map((u) => u.localRef)
    .filter((ref) => !stillUsed.has(ref));
}
