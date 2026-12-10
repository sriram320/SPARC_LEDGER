import React from 'react';
import { Text, View } from 'react-native';
import { isAuthError } from '../api/client';
import { DEV_LOGIN, IS_TEST_SERVER } from '../config';
import { prettyStamp } from '../lib/dates';
import { useStore } from '../state/AppStore';
import { C } from '../theme';
import { Button, Card, Icon, Row } from './ui';
import { useToast } from './Toast';

/** Upload status: entries are saved on the phone first and upload by themselves when online. */
export function SyncCard() {
  const { pendingCount, refusedCount, settings, syncing, syncNow, online, needsSignIn, signIn, session } = useStore();
  const toast = useToast();

  const run = async () => {
    try {
      const r = await syncNow({ manual: true });
      if (!r) return;
      const bills = r.billsUploaded ? ` · ${r.billsUploaded} bill photo${r.billsUploaded > 1 ? 's' : ''}` : '';
      const refused = r.refused.length ? ` · ${r.refused.length} not accepted` : '';
      toast(`Up to date ✓ ${r.sent} sent${bills}${refused}`, r.refused.length ? 'err' : 'ok');
    } catch (e) {
      toast(isAuthError(e) ? 'Sign in again to keep syncing.' : (e as Error).message, 'err');
    }
  };

  const reSignIn = async () => {
    try {
      await signIn(DEV_LOGIN && session ? { email: session.email, name: session.name } : undefined);
      await syncNow({ manual: true });
      toast('Signed in — syncing again', 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };

  const state = needsSignIn
    ? { icon: 'key-outline', bg: '#FFF1DB', fg: C.pending, title: 'Sign in again to sync' }
    : refusedCount
      ? { icon: 'alert-circle-outline', bg: C.negSoft, fg: C.neg, title: `${refusedCount} entr${refusedCount === 1 ? 'y was' : 'ies were'} not accepted` }
      : !online
        ? { icon: 'cloud-offline-outline', bg: '#FFF1DB', fg: C.pending, title: pendingCount ? `Offline · ${pendingCount} saved on this device` : 'Offline' }
        : pendingCount
          ? { icon: 'cloud-upload-outline', bg: '#FFF1DB', fg: C.pending, title: `${pendingCount} entr${pendingCount === 1 ? 'y' : 'ies'} uploading…` }
          : { icon: 'cloud-done-outline', bg: C.posSoft, fg: C.synced, title: 'Everything is uploaded' };

  const detail = needsSignIn
    ? 'Your entries are safe on this device. Sign in to upload them.'
    : refusedCount
      ? 'Open the entries marked NOT ACCEPTED to see why.'
      : !online
        ? 'They upload automatically when the internet is back.'
        : settings.lastSyncError
          ? settings.lastSyncError
          : IS_TEST_SERVER
            ? `TEST MODE: saved on the local test server, not the Google Sheet · ${prettyStamp(settings.lastSyncAt)}`
            : `Synced with the Google Sheet ${prettyStamp(settings.lastSyncAt)}`;

  return (
    <Card style={{ paddingVertical: 14 }}>
      <Row style={{ gap: 12 }}>
        <View
          style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: state.bg, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name={state.icon} size={22} color={state.fg} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 15, fontWeight: '800', color: C.ink }}>{state.title}</Text>
          <Text style={{ fontSize: 12, color: settings.lastSyncError && online ? C.neg : C.sub, marginTop: 2 }} numberOfLines={2}>
            {detail}
          </Text>
        </View>
        {needsSignIn ? (
          <Button title="Sign in" small onPress={reSignIn} />
        ) : (
          <Button title="Sync" icon="sync" small variant="outline" onPress={run} loading={syncing} />
        )}
      </Row>
    </Card>
  );
}
