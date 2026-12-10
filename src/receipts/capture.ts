/**
 * Capture a bill photo (camera or gallery), then downscale + JPEG-compress it
 * so OCR is fast and the Drive upload is small (~150–300 KB).
 * On the web the camera option opens the phone camera via the file input.
 */
import * as ImagePicker from 'expo-image-picker';
import { SaveFormat, manipulateAsync } from 'expo-image-manipulator';
import { Platform } from 'react-native';

export interface CapturedImage {
  uri: string;
  /** Present on web (data has to live in browser storage). */
  base64?: string;
  width: number;
  height: number;
}

export async function captureBill(source: 'camera' | 'library'): Promise<CapturedImage | null> {
  let res: ImagePicker.ImagePickerResult;
  if (source === 'camera') {
    if (Platform.OS !== 'web') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) throw new Error('Camera permission denied — allow it in Android Settings → Apps → SPARC Ledger.');
    }
    res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 });
  } else {
    res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
  }
  if (res.canceled || !res.assets?.length) return null;

  const a = res.assets[0];
  const actions = a.width > 1600 ? [{ resize: { width: 1600 } }] : [];
  const out = await manipulateAsync(a.uri, actions, {
    compress: 0.7,
    format: SaveFormat.JPEG,
    base64: Platform.OS === 'web',
  });
  return { uri: out.uri, base64: out.base64, width: out.width, height: out.height };
}

export function previewSource(img: CapturedImage): string {
  return img.base64 ? `data:image/jpeg;base64,${img.base64}` : img.uri;
}
