import React, { useEffect, useState } from 'react';
import { Image, View, type StyleProp, type ViewStyle } from 'react-native';
import { receiptPreview } from '../receipts/receiptStore';
import { C, R } from '../theme';
import type { ReceiptInfo } from '../types';
import { Icon } from './ui';

/** Image address of an uploaded bill (Drive thumbnail, or the test server's file). */
export function remoteReceiptUri(r: ReceiptInfo | null): string | null {
  if (!r?.driveUrl) return null;
  if (r.driveFileId && /drive\.google\.com/.test(r.driveUrl)) {
    return `https://drive.google.com/thumbnail?id=${encodeURIComponent(r.driveFileId)}&sz=w1000`;
  }
  return /\.(jpe?g|png|webp)(\?|$)/i.test(r.driveUrl) ? r.driveUrl : null;
}

/** Shows the bill photo: this device's copy if it has one, else the uploaded copy. */
export function ReceiptImage({
  receipt,
  size = 56,
  style,
  full,
}: {
  receipt: ReceiptInfo | null;
  size?: number;
  style?: StyleProp<ViewStyle>;
  full?: boolean;
}) {
  const ref = receipt?.localRef || null;
  const [loaded, setLoaded] = useState<{ ref: string; uri: string | null } | null>(null);
  useEffect(() => {
    if (!ref) return;
    let alive = true;
    receiptPreview(ref).then((u) => {
      if (alive) setLoaded({ ref, uri: u });
    });
    return () => {
      alive = false;
    };
  }, [ref]);
  // Only show a preview that belongs to the current receipt (no stale image while the next one loads).
  const local = loaded && loaded.ref === ref ? loaded.uri : null;
  const [remoteFailed, setRemoteFailed] = useState(false);
  const remote = remoteFailed ? null : remoteReceiptUri(receipt);
  const uri = local ?? (ref && !loaded ? null : remote);

  const box = full ? { width: '100%' as const, aspectRatio: 0.75 } : { width: size, height: size };
  return (
    <View
      style={[
        { borderRadius: R.sm, overflow: 'hidden', backgroundColor: C.line, alignItems: 'center', justifyContent: 'center' },
        box,
        style,
      ]}
    >
      {uri ? (
        <Image
          source={{ uri }}
          style={{ width: '100%', height: '100%' }}
          resizeMode={full ? 'contain' : 'cover'}
          onError={() => (uri === remote ? setRemoteFailed(true) : undefined)}
        />
      ) : (
        <Icon name={receipt?.driveUrl ? 'cloud-done-outline' : 'receipt-outline'} size={full ? 40 : 22} color={C.sub} />
      )}
    </View>
  );
}
