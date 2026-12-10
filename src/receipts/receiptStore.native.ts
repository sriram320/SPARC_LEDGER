/**
 * ANDROID bill-photo store: copies the compressed JPEG into the app's document
 * directory (cache files can be purged by Android) and keeps it after upload
 * so bill thumbnails work offline.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { newId } from '../lib/id';
import type { CapturedImage } from './capture';

export const KEEP_LOCAL_AFTER_UPLOAD = true;

function receiptsDir(): Directory {
  const dir = new Directory(Paths.document, 'receipts');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

export async function persistReceipt(img: CapturedImage): Promise<string> {
  const dest = new File(receiptsDir(), `${newId()}.jpg`);
  await new File(img.uri).copy(dest);
  return dest.uri;
}

export async function receiptBase64(localRef: string): Promise<string | null> {
  const f = new File(localRef);
  return f.exists ? f.base64() : null;
}

export async function receiptPreview(localRef: string): Promise<string | null> {
  if (!localRef) return null;
  return new File(localRef).exists ? localRef : null;
}

export async function deleteReceipt(localRef: string): Promise<void> {
  try {
    const f = new File(localRef);
    if (f.exists) f.delete();
  } catch {
    /* ignore */
  }
}
