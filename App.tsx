import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ToastProvider } from './src/components/Toast';
import { APP_NAME } from './src/config';
import { NavProvider, TabBar, useNav, type Route } from './src/navigation';
import { applyEodSchedule, initNotifications } from './src/scheduler/eod';
import { JoinScreen, ProfileScreen, SignInScreen, WaitingScreen } from './src/screens/AccessScreens';
import { AddExpenseScreen } from './src/screens/AddExpenseScreen';
import { AdminScreen } from './src/screens/AdminScreen';
import { BalancesScreen } from './src/screens/BalancesScreen';
import { BillDetailScreen, BillsScreen } from './src/screens/BillsScreen';
import { BudgetsScreen } from './src/screens/BudgetsScreen';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { InventoryScreen } from './src/screens/InventoryScreen';
import { ItemFormScreen, ItemScreen } from './src/screens/InventoryItemScreens';
import { StockOpScreen, StockScreen } from './src/screens/StockScreens';
import { MemberDetailScreen } from './src/screens/MemberDetailScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { AppStoreProvider, useStore } from './src/state/AppStore';
import { C } from './src/theme';

export default function App() {
  return (
    <SafeAreaProvider>
      <ToastProvider>
        <AppStoreProvider>
          <NavProvider>
            <StatusBar style="dark" />
            <Gate />
          </NavProvider>
        </AppStoreProvider>
      </ToastProvider>
    </SafeAreaProvider>
  );
}

/**
 * Not signed in → Sign in.  New → your details + organisation code.
 * Waiting for approval / declined / removed → status screen.  Approved → the app.
 */
function Gate() {
  const { ready, session, me } = useStore();
  const [editingRequest, setEditingRequest] = useState(false);

  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}>
        <ActivityIndicator color={C.accent} size="large" />
        <Text style={{ marginTop: 12, color: C.sub, fontWeight: '700' }}>{APP_NAME}</Text>
      </View>
    );
  }
  if (!session) return <SignInScreen />;
  if (!me || editingRequest) return <JoinScreen onDone={() => setEditingRequest(false)} />;
  if (me.status !== 'ACTIVE') return <WaitingScreen onEdit={() => setEditingRequest(true)} />;
  return <Shell />;
}

function RouteScreen({ route }: { route: Route }) {
  switch (route.name) {
    case 'add':
      return <AddExpenseScreen editId={route.editId} presetCategory={route.category} scan={route.scan} />;
    case 'member':
      return <MemberDetailScreen memberId={route.memberId} />;
    case 'admin':
      return <AdminScreen />;
    case 'profile':
      return <ProfileScreen />;
    case 'budgets':
      return <BudgetsScreen />;
    case 'bill':
      return <BillDetailScreen txnId={route.txnId} />;
    case 'item':
      return <ItemScreen itemId={route.itemId} />;
    case 'itemForm':
      return <ItemFormScreen itemId={route.itemId} />;
    case 'stock':
      return <StockScreen kind={route.kind} presetItemId={route.itemId} />;
    case 'stockOp':
      return <StockOpScreen opId={route.opId} />;
  }
}

function Shell() {
  const { pendingCount, refusedCount, settings, perms, data } = useStore();
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const requests = perms.isAdmin ? data.members.filter((m) => m.status === 'PENDING').length : 0;

  useEffect(() => {
    initNotifications();
    // Android: daily reminder + background upload of entries saved offline.
    if (Platform.OS !== 'web') applyEodSchedule(settings).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A viewer has no Settle / Bills tabs; only admins have Inventory.
  const hidden = (!perms.canLog && (nav.tab === 'settle' || nav.tab === 'bills')) || (!perms.isAdmin && nav.tab === 'inventory');
  const tab = hidden ? 'dashboard' : nav.tab;

  // Android hardware back: close detail screens, then return to the dashboard.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (nav.stack.length) {
        nav.pop();
        return true;
      }
      if (nav.tab !== 'dashboard') {
        nav.setTab('dashboard');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [nav]);

  const top = nav.stack[nav.stack.length - 1];
  // Admin access can end while an inventory screen is open.
  const inventoryRoute = top && ['item', 'itemForm', 'stock', 'stockOp'].includes(top.name);
  if (top && (perms.isAdmin || !inventoryRoute)) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <RouteScreen key={JSON.stringify(top)} route={top} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top }}>
      <View style={{ flex: 1 }}>
        {tab === 'dashboard' ? <DashboardScreen /> : null}
        {tab === 'settle' ? <BalancesScreen /> : null}
        {tab === 'bills' ? <BillsScreen /> : null}
        {tab === 'inventory' ? <InventoryScreen /> : null}
        {tab === 'more' ? <SettingsScreen /> : null}
      </View>
      <TabBar dot={pendingCount > 0 || refusedCount > 0 || requests > 0} canLog={perms.canLog} isAdmin={perms.isAdmin} />
    </View>
  );
}
