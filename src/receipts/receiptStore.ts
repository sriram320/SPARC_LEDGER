/**
 * WEB bill-photo store: the compressed JPEG lives in browser storage until the
 * EOD sync uploads it to Google Drive, then the local copy is removed to keep
 * browser storage small (the Drive link is kept on the entry).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { newId } from '../lib/id';
import type { CapturedImage } from './capture';

const PREFIX = 'sparc.receipt.';
export const KEEP_LOCAL_AFTER_UPLOAD = false;

export async function persistReceipt(img: CapturedImage): Promise<string> {
  if (!img.base64) throw new Error('Could not read the image in this browser.');
  const key = PREFIX + newId();
  try {
    await AsyncStorage.setItem(key, `data:image/jpeg;base64,${img.base64}`);
  } catch {
    throw new Error('Browser storage is full — tap “Sync Now” to upload pending bills first.');
  }
  return key;
}

export async function receiptBase64(localRef: string): Promise<string | null> {
  const v = await AsyncStorage.getItem(localRef);
  if (!v) return null;
  const i = v.indexOf('base64,');
  return i >= 0 ? v.slice(i + 7) : null;
}

export async function receiptPreview(localRef: string): Promise<string | null> {
  return localRef ? AsyncStorage.getItem(localRef) : null;
}

export async function deleteReceipt(localRef: string): Promise<void> {
  if (localRef) await AsyncStorage.removeItem(localRef);
}
