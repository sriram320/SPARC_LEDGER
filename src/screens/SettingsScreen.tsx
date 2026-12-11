import React, { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { SyncCard } from '../components/SyncCard';
import { useToast } from '../components/Toast';
import { Avatar, Badge, Button, Card, Field, ListItem, Muted, Overline, Page, Row, Title } from '../components/ui';
import { APP_NAME } from '../config';
import { LEVEL_HELP, LEVEL_NAMES } from '../domain/access';
import { stockList, toOrder } from '../domain/inventory';
import { isValidTime, normaliseTime } from '../lib/dates';
import { confirmAsync, isWeb } from '../lib/platform';
import { useNav } from '../navigation';
import { applyEodSchedule } from '../scheduler/eod';
import { useStore } from '../state/AppStore';
import { useRefresh } from '../state/useRefresh';
import { C, S } from '../theme';

/** "More" tab: my profile, admin panel, budgets and inventory (admins), reminder, sign out. */
export function SettingsScreen() {
  const refresh = useRefresh();
  const s = useStore();
  const { push } = useNav();
  const toast = useToast();
  const { settings, session, data, me, perms } = s;
  const [busy, setBusy] = useState<string | null>(null);
  const [eodTime, setEodTime] = useState(settings.eodTime);
  const [scheduleMsg, setScheduleMsg] = useState('');
  const requests = data.members.filter((m) => m.status === 'PENDING').length;
  const stock = data.inventory ? stockList(data.inventory).filter((l) => l.item.active) : [];
  const toBuy = stock.filter((l) => toOrder(l.item, l.qty) > 0).length;

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(null);
    }
  };

  const saveSchedule = (autoSync: boolean) =>
    run('eod', async () => {
      if (!isValidTime(eodTime)) throw new Error('Use HH:MM (24h), e.g. 22:00');
      const next = { ...settings, autoSync, eodTime: normaliseTime(eodTime) };
      s.updateSettings({ autoSync, eodTime: next.eodTime });
      setScheduleMsg(await applyEodSchedule(next));
    });

  const signOut = () =>
    run('out', async () => {
      const warn = s.pendingCount
        ? `\n\n${s.pendingCount} entr${s.pendingCount === 1 ? 'y has' : 'ies have'} not been uploaded yet and will be lost. Connect to the internet and wait for the upload first.`
        : '';
      if (await confirmAsync('Sign out?', `Your data is removed from this device (it stays in the Google Sheet).${warn}`, 'Sign out', true)) {
        await s.signOut();
      }
    });

  return (
    <Page onRefresh={refresh}>
      <Title>More</Title>
      <Muted>{data.org.name}</Muted>

      {/* ---------------------------------------------------- me */}
      {me ? (
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <Row style={{ gap: 12, padding: S.lg }}>
            <Avatar id={me.id} name={me.name} emoji={me.emoji} photoUrl={me.photoUrl} size={48} />
            <View style={{ flex: 1 }}>
              <Text style={styles.strong}>{me.name}</Text>
              <Muted>{session?.email}</Muted>
              <Row style={{ gap: 6, marginTop: 4 }}>
                <Badge
                  kind={perms.isAdmin ? 'company' : 'personal'}
                  text={me.isOwner ? 'OWNER · LEVEL 1' : `LEVEL ${perms.level} · ${perms.level ? LEVEL_NAMES[perms.level].toUpperCase() : ''}`}
                />
                {me.level === 1 && me.adminUntil && !me.isOwner ? <Badge kind="pending" text={`UNTIL ${me.adminUntil}`} /> : null}
              </Row>
            </View>
          </Row>
          {perms.level ? <Muted style={{ paddingHorizontal: S.lg, paddingBottom: S.md }}>{LEVEL_HELP[perms.level]}</Muted> : null}
          <ListItem
            icon="person-circle-outline"
            iconColor={C.accent}
            title="My profile"
            subtitle={me.accounts.length ? `Accounts: ${me.accounts.join(', ')}` : 'Name, picture and payment accounts'}
            right="›"
            onPress={() => push({ name: 'profile' })}
          />
          <ListItem
            icon="stats-chart-outline"
            iconColor={C.personal}
            title="My balances"
            subtitle="What you owe each person and what they owe you"
            right="›"
            onPress={() => push({ name: 'member', memberId: me.id })}
          />
        </Card>
      ) : null}

      {/* ---------------------------------------------------- admin */}
      {perms.isAdmin ? (
        <Card style={{ padding: 0, overflow: 'hidden', borderWidth: 1.5, borderColor: '#E3CBEA' }}>
          <ListItem
            icon="shield-checkmark"
            iconColor={C.company}
            title="Admin panel"
            subtitle={requests ? `${requests} request${requests === 1 ? '' : 's'} waiting · members, access, company accounts` : 'Members, access, organisation code, company accounts'}
            right={requests ? `${requests} new` : '›'}
            rightColor={requests ? C.accent : C.ink}
            onPress={() => push({ name: 'admin' })}
          />
          <ListItem
            icon="wallet"
            iconColor={C.remaining}
            title="Company budgets"
            subtitle={`${data.budgets.filter((b) => b.active).length} active`}
            right="›"
            onPress={() => push({ name: 'budgets' })}
          />
          <ListItem
            icon="cube"
            iconColor={C.personal}
            title="Inventory"
            subtitle={stock.length ? `${stock.length} item${stock.length === 1 ? '' : 's'}${toBuy ? ` · ${toBuy} to buy` : ''}` : 'What the company keeps in stock'}
            right="›"
            onPress={() => push({ name: 'inventory' })}
          />
        </Card>
      ) : null}

      <SyncCard />

      {/* ---------------------------------------------------- EOD reminder */}
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Overline color={C.sub}>End-of-day reminder</Overline>
            <Muted>A daily nudge to log the day’s spends. Uploading itself is automatic.</Muted>
          </View>
          <Switch
            value={settings.autoSync}
            onValueChange={(v) => saveSchedule(v)}
            trackColor={{ true: C.accent, false: C.lineStrong }}
            thumbColor={C.white}
          />
        </Row>
        <Row style={{ gap: 8, alignItems: 'flex-start', marginTop: S.md }}>
          <Field label="Reminder time (24h)" value={eodTime} onChangeText={setEodTime} placeholder="22:00" style={{ flex: 1, marginBottom: 0 }} />
          <Button title="Save" small style={{ marginTop: 26 }} loading={busy === 'eod'} onPress={() => saveSchedule(settings.autoSync)} />
        </Row>
        {scheduleMsg ? <Muted style={{ marginTop: S.sm }}>{scheduleMsg}</Muted> : null}
        {isWeb ? (
          <Muted style={{ marginTop: S.sm }}>
            In the browser, entries upload while this page is open. The Android app also uploads in the background.
          </Muted>
        ) : null}
      </Card>

      <Card>
        <Overline color={C.sub}>On this device</Overline>
        <Muted style={{ marginVertical: 6 }}>
          {data.transactions.length} entries · {s.pendingCount} waiting to upload
        </Muted>
        <Button title="Sign out" icon="log-out-outline" variant="danger" loading={busy === 'out'} onPress={signOut} />
      </Card>

      <Muted style={{ textAlign: 'center' }}>
        {APP_NAME} · v2.0.0 · {isWeb ? 'Web' : 'Android'}
      </Muted>
    </Page>
  );
}

const styles = StyleSheet.create({
  strong: { fontSize: 16, fontWeight: '800', color: C.ink },
});
