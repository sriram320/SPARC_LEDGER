/**
 * ANDROID text extraction — Google ML Kit on-device text recognition.
 * Free, offline, no API key. Needs the APK / development build (not Expo Go).
 */
import type { CapturedImage } from './capture';

export const OCR_ENGINE = 'Google ML Kit (on-device)';

type MLKit = { recognize(uri: string): Promise<{ text?: string }> };

export async function extractText(img: CapturedImage): Promise<string> {
  let mlkit: MLKit;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mlkit = require('@react-native-ml-kit/text-recognition').default as MLKit;
  } catch {
    throw new Error('Text extraction needs the installed APK (it is not available in Expo Go).');
  }
  try {
    const result = await mlkit.recognize(img.uri);
    return (result.text ?? '').trim();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/linked|Expo managed/i.test(msg)) {
      throw new Error('Text extraction needs the installed APK (it is not available in Expo Go).');
    }
    throw new Error(`Could not read text from the bill: ${msg}`);
  }
}
