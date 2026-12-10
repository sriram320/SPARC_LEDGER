import * as Crypto from 'expo-crypto';

/** RFC-4122 v4 UUID used as Transaction_ID / Member_ID. */
export function newId(): string {
  return Crypto.randomUUID();
}
