/**
 * Web: a scrolling page you can pull down to refresh. Browsers only do this for
 * the page itself, which never scrolls here, so the finger is followed by hand.
 * (Android: PullScroll.native.tsx uses the system's own.)
 */
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View, type ScrollViewProps } from 'react-native';
import { C } from '../theme';

export type PullScrollProps = ScrollViewProps & { onRefresh?: () => Promise<unknown> };

/** How far the indicator comes down (px) before letting go refreshes, and at most. */
const TRIGGER = 60;
const FURTHEST = 92;

export function PullScroll({ onRefresh, ...props }: PullScrollProps) {
  const box = useRef<React.ComponentRef<typeof View>>(null);
  const latest = useRef(onRefresh);
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const enabled = !!onRefresh;

  useEffect(() => {
    latest.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    const el = box.current as unknown as HTMLElement | null;
    if (!enabled || !el) return;
    let start: { x: number; y: number } | null = null;
    let pulling = false;
    let running = false;
    let distance = 0;

    const begin = (e: TouchEvent) => {
      const atTop = (el.firstElementChild?.scrollTop ?? 0) <= 0;
      pulling = false;
      distance = 0;
      start = !running && atTop && e.touches.length === 1 ? { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY } : null;
    };
    const move = (e: TouchEvent) => {
      if (!start) return;
      const dx = e.touches[0]!.clientX - start.x;
      const dy = e.touches[0]!.clientY - start.y;
      if (!pulling) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        // scrolling up the page, or swiping sideways: leave it to the browser
        if (dy <= 0 || Math.abs(dx) > dy) {
          start = null;
          return;
        }
        pulling = true;
      }
      if (e.cancelable) e.preventDefault();
      distance = Math.min(FURTHEST, Math.max(0, dy * 0.5));
      setPull(distance);
    };
    const end = async () => {
      const go = pulling && distance >= TRIGGER;
      start = null;
      pulling = false;
      if (!go) {
        if (!running) setPull(0);
        return;
      }
      running = true;
      setBusy(true);
      setPull(TRIGGER);
      try {
        await latest.current?.();
      } finally {
        running = false;
        setBusy(false);
        setPull(0);
      }
    };
    const cancel = () => {
      start = null;
      pulling = false;
      if (!running) setPull(0);
    };

    el.addEventListener('touchstart', begin, { passive: true });
    el.addEventListener('touchmove', move, { passive: false }); // so it can stop the page from scrolling
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', cancel);
    return () => {
      el.removeEventListener('touchstart', begin);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', cancel);
    };
  }, [enabled]);

  return (
    <View ref={box} style={styles.box}>
      {/* must stay the first child: its scroll position is read above */}
      <ScrollView {...props} />
      {pull > 0 ? (
        <View
          pointerEvents="none"
          accessibilityLabel={busy ? 'Refreshing' : 'Pull down to refresh'}
          style={[styles.badge, { transform: [{ translateY: pull - 44 }], opacity: busy ? 1 : Math.min(1, pull / TRIGGER) }]}
        >
          <ActivityIndicator color={busy || pull >= TRIGGER ? C.accent : C.faint} animating={busy} hidesWhenStopped={false} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, overflow: 'hidden' },
  badge: {
    position: 'absolute',
    top: 0,
    alignSelf: 'center',
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: C.card,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 2px 10px rgba(20,20,40,0.18)',
  },
});
