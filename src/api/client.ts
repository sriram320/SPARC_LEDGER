/**
 * Talks to the SPARC server (apps-script/Code.gs, or server/dev-server.js for
 * local testing). Requests are POSTed as text/plain so browsers send them
 * without a CORS pre-flight, which Apps Script cannot answer.
 */
import { SPARC_API_URL } from '../config';
import type { Budget, CustomCategory, Inventory, Member, OrgInfo, Transaction } from '../types';

export type ApiCode =
  | 'OFFLINE'
  | 'AUTH'
  | 'NOT_CONFIGURED'
  | 'SERVER'
  | 'FORBIDDEN'
  | 'BAD_CODE'
  | 'NOT_SETUP'
  | 'NO_ACCESS'
  | 'BAD_REQUEST'
  | 'NOT_FOUND'
  | 'ERROR';

export class ApiError extends Error {
  code: ApiCode;
  constructor(message: string, code: ApiCode) {
    super(message);
    this.code = code;
  }
}

export const isOffline = (e: unknown) => e instanceof ApiError && (e.code === 'OFFLINE' || e.code === 'SERVER');
export const isAuthError = (e: unknown) => e instanceof ApiError && e.code === 'AUTH';

export const OFFLINE_MESSAGE = 'You are offline — entries are saved on this device and upload automatically.';

export async function call<T>(action: string, payload: Record<string, unknown> = {}, timeoutMs = 45_000): Promise<T> {
  if (!SPARC_API_URL) {
    throw new ApiError(
      'The server address is not set. Put EXPO_PUBLIC_SPARC_API_URL in .env.local (docs/SERVER_SETUP.md) and restart.',
      'NOT_CONFIGURED',
    );
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(SPARC_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, ...payload }),
      signal: ctrl.signal,
    });
  } catch {
    throw new ApiError(OFFLINE_MESSAGE, 'OFFLINE');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new ApiError(`The server is not answering (HTTP ${res.status}). Will retry.`, 'SERVER');
  let body: { ok?: boolean; error?: string; code?: ApiCode } & Record<string, unknown>;
  try {
    body = await res.json();
  } catch {
    throw new ApiError(
      'The server sent an unexpected reply. Check the web-app deployment (Execute as: Me · Who has access: Anyone).',
      'SERVER',
    );
  }
  if (!body.ok) throw new ApiError(body.error || 'The server refused the request.', body.code || 'ERROR');
  return body as T;
}

// ------------------------------------------------------------------ responses

export interface LoginResponse {
  token: string;
  expires: number;
  email: string;
  name: string;
  picture: string;
  isOwner: boolean;
  me: Member | null;
  orgName: string;
}

export interface SyncResponse {
  access: boolean;
  level?: 1 | 2 | 3;
  me: Member | null;
  members?: Member[];
  transactions?: Transaction[];
  categories?: CustomCategory[];
  budgets?: Budget[];
  /** Admins only. */
  inventory?: Inventory | null;
  org: Partial<OrgInfo>;
  accepted?: string[];
  rejected?: { id: string; reason: string }[];
  stamp?: string;
}

/** What the person typed on the profile screen. */
export interface ProfileInput {
  name: string;
  emoji: string;
  photoUrl: string;
  accounts: string[];
}
