/** Android: a scrolling page you can pull down to refresh. */
import React, { useState } from 'react';
import { RefreshControl, ScrollView } from 'react-native';
import { C } from '../theme';
import type { PullScrollProps } from './PullScroll';

export function PullScroll({ onRefresh, ...props }: PullScrollProps) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await onRefresh?.();
    } finally {
      setBusy(false);
    }
  };
  return (
    <ScrollView
      {...props}
      refreshControl={onRefresh ? <RefreshControl refreshing={busy} onRefresh={run} colors={[C.accent]} /> : undefined}
    />
  );
}
