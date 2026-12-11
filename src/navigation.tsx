/**
 * Tiny dependency-free navigator: 4 tabs + a stack of detail screens.
 * (Keeps the web bundle small and works identically on Android & browsers.)
 */
import React, { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, IconButton } from './components/ui';
import { C, MAX_WIDTH } from './theme';
import type { StockKind } from './types';

export type Tab = 'dashboard' | 'settle' | 'bills' | 'history' | 'more';

/** The two dashboards of an admin: swipe or tap to change. */
export type DashboardView = 'personal' | 'company';

export type Route =
  | { name: 'add'; editId?: string; category?: string; scan?: 'camera' | 'library' }
  | { name: 'member'; memberId: string }
  | { name: 'admin' }
  | { name: 'budgets' }
  | { name: 'profile' }
  | { name: 'bill'; txnId: string }
  // Inventory (Level 1 only), opened from More
  | { name: 'inventory' }
  | { name: 'item'; itemId: string }
  | { name: 'itemForm'; itemId?: string }
  | { name: 'stock'; kind: StockKind; itemId?: string }
  | { name: 'stockOp'; opId: string };

interface Nav {
  tab: Tab;
  setTab: (t: Tab) => void;
  dashboard: DashboardView;
  setDashboard: (d: DashboardView) => void;
  stack: Route[];
  push: (r: Route) => void;
  pop: () => void;
  replace: (r: Route) => void;
}

const NavCtx = createContext<Nav | null>(null);

export function useNav(): Nav {
  const n = useContext(NavCtx);
  if (!n) throw new Error('useNav outside NavProvider');
  return n;
}

export function NavProvider({ children }: { children: ReactNode }) {
  const [tab, setTabState] = useState<Tab>('dashboard');
  const [dashboard, setDashboard] = useState<DashboardView>('personal');
  const [stack, setStack] = useState<Route[]>([]);
  const push = useCallback((r: Route) => setStack((s) => [...s, r]), []);
  const pop = useCallback(() => setStack((s) => s.slice(0, -1)), []);
  const replace = useCallback((r: Route) => setStack((s) => [...s.slice(0, -1), r]), []);
  const setTab = useCallback((t: Tab) => {
    setStack([]);
    setTabState(t);
  }, []);
  const value = useMemo(
    () => ({ tab, setTab, dashboard, setDashboard, stack, push, pop, replace }),
    [tab, setTab, dashboard, stack, push, pop, replace],
  );
  return <NavCtx.Provider value={value}>{children}</NavCtx.Provider>;
}

/** Header for stacked screens (back arrow + title). */
export function ScreenHeader({ title, right, close }: { title: string; right?: ReactNode; close?: boolean }) {
  const { pop } = useNav();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
      <View style={styles.headerInner}>
        <IconButton name={close ? 'close' : 'arrow-back'} onPress={pop} label="Back" />
        <Text style={styles.headerTitle} numberOfLines={1}>
          {title}
        </Text>
        <View style={{ minWidth: 34, alignItems: 'flex-end' }}>{right}</View>
      </View>
    </View>
  );
}

const TABS: { key: Tab | 'add'; label: string; icon: string; iconOn: string }[] = [
  { key: 'dashboard', label: 'Dashboard', icon: 'pie-chart-outline', iconOn: 'pie-chart' },
  { key: 'settle', label: 'Settle Up', icon: 'swap-horizontal-outline', iconOn: 'swap-horizontal' },
  { key: 'add', label: '', icon: 'add', iconOn: 'add' },
  { key: 'bills', label: 'Bills', icon: 'receipt-outline', iconOn: 'receipt' },
  { key: 'history', label: 'History', icon: 'time-outline', iconOn: 'time' },
  { key: 'more', label: 'More', icon: 'ellipsis-horizontal-circle-outline', iconOn: 'ellipsis-horizontal-circle' },
];

/**
 * Level 1: Dashboard · Settle Up · ＋ · Bills · History · More
 * Level 2: Dashboard · Settle Up · ＋ · Bills · More
 * Level 3 (viewer): Dashboard · More
 */
export function TabBar({ dot, canLog, isAdmin }: { dot: boolean; canLog: boolean; isAdmin: boolean }) {
  const { tab, setTab, push } = useNav();
  const insets = useSafeAreaInsets();
  const tabs = TABS.filter((t) => (t.key === 'history' ? isAdmin : canLog || t.key === 'dashboard' || t.key === 'more'));
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      <View style={styles.barInner}>
        {tabs.map((t) => {
          if (t.key === 'add') {
            return (
              <Pressable
                key="add"
                accessibilityLabel="Add expense"
                onPress={() => push({ name: 'add' })}
                style={({ pressed }) => [styles.fab, pressed && { transform: [{ scale: 0.95 }] }]}
              >
                <Icon name="add" size={34} color={C.white} />
              </Pressable>
            );
          }
          const on = tab === t.key;
          return (
            <Pressable key={t.key} onPress={() => setTab(t.key as Tab)} style={styles.tab}>
              <View>
                <Icon name={on ? t.iconOn : t.icon} size={24} color={on ? C.accent : C.sub} />
                {t.key === 'more' && dot ? <View style={styles.dot} /> : null}
              </View>
              <Text style={[styles.tabLabel, isAdmin && { fontSize: 10.5 }, on && { color: C.accent }]} numberOfLines={1}>
                {t.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { backgroundColor: C.bg, alignItems: 'center', paddingHorizontal: 8, paddingBottom: 6 },
  headerInner: { width: '100%', maxWidth: MAX_WIDTH, flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerTitle: { flex: 1, fontSize: 18, fontWeight: '800', color: C.ink },
  bar: {
    backgroundColor: C.card,
    borderTopWidth: 1,
    borderTopColor: C.line,
    alignItems: 'center',
    paddingTop: 6,
  },
  barInner: { width: '100%', maxWidth: MAX_WIDTH, flexDirection: 'row', alignItems: 'center' },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 2 },
  tabLabel: { fontSize: 11.5, color: C.sub, marginTop: 2, fontWeight: '600' },
  fab: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: C.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 6,
    marginTop: -14,
    shadowColor: C.accent,
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  dot: { position: 'absolute', right: -3, top: -1, width: 9, height: 9, borderRadius: 5, backgroundColor: C.pending },
});
