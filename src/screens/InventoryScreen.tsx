import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { KIND_STYLE, LevelBadge, OpRow, SearchBox } from '../components/stock';
import { useToast } from '../components/Toast';
import { Banner, Button, Card, Chip, ChipRow, Empty, Field, Icon, IconButton, ListItem, Muted, Overline, Page, Row, Segmented } from '../components/ui';
import {
  formatQty,
  KIND_ORDER,
  matches,
  orderReport,
  stockList,
  stockOps,
  stockReport,
  STOCK_KINDS,
  toOrder,
  type StockLine,
} from '../domain/inventory';
import { prettyDate, toDateStr } from '../lib/dates';
import { formatINR } from '../lib/money';
import { confirmAsync, shareText } from '../lib/platform';
import { ScreenHeader, useNav } from '../navigation';
import { useStore } from '../state/AppStore';
import { useRefresh } from '../state/useRefresh';
import { C, R, S, categoryColor } from '../theme';
import type { Inventory, StockKind } from '../types';

type View3 = 'items' | 'buy' | 'history' | 'places';
const HISTORY_SHOWN = 60;

/** More → Inventory (Level 1 admins only): what the company has, and everything that happens to it. */
export function InventoryScreen() {
  const refresh = useRefresh();
  const { data, online, perms } = useStore();
  const [view, setView] = useState<View3>('items');
  const inv = data.inventory;
  if (!perms.isAdmin) return null;
  if (!inv) return <NotReady />;

  const lines = stockList(inv).filter((l) => l.item.active);
  const toBuy = lines.filter((l) => toOrder(l.item, l.qty) > 0);
  const value = lines.reduce((s, l) => s + l.valuePaise, 0);
  const count = (level: StockLine['level']) => lines.filter((l) => l.level === level).length;

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Inventory" />
      <Page onRefresh={refresh}>
        <Muted>Everything the company keeps in stock. Only admins see this.</Muted>
        {!online ? <Banner kind="warn" text="You are offline. You can look, but stock changes need the internet." /> : null}

        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flexShrink: 1 }}>
              <Overline color={C.sub}>Stock value</Overline>
              <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
                {formatINR(value)}
              </Text>
            </View>
            <Row style={{ gap: 18 }}>
              <Stat n={lines.length} label="items" />
              <Stat n={count('LOW')} label="low" color={count('LOW') ? C.warn : C.ink} />
              <Stat n={count('OUT')} label="out" color={count('OUT') ? C.neg : C.ink} />
            </Row>
          </Row>
          {lines.length ? <Operations /> : null}
        </Card>

        <Segmented<View3>
          value={view}
          onChange={setView}
          options={[
            { value: 'items', label: 'Items' },
            { value: 'buy', label: toBuy.length ? `To buy (${toBuy.length})` : 'To buy' },
            { value: 'history', label: 'History' },
            { value: 'places', label: 'Places' },
          ]}
        />

        {view === 'items' ? <Items lines={lines} inv={inv} /> : null}
        {view === 'buy' ? <ToBuy lines={toBuy} /> : null}
        {view === 'history' ? <History inv={inv} /> : null}
        {view === 'places' ? <Places inv={inv} /> : null}
      </Page>
    </View>
  );
}

function NotReady() {
  const { syncNow, syncing } = useStore();
  const toast = useToast();
  return (
    <View style={styles.screen}>
      <ScreenHeader title="Inventory" />
      <Page>
        <Card>
          <Empty
            icon="cube-outline"
            text={'The inventory has not been loaded yet. Tap Sync now.\n\nIf this message stays, the script of the Google Sheet has to be updated first.'}
          />
          <Button
            title="Sync now"
            icon="sync"
            loading={syncing}
            onPress={() => syncNow({ manual: true }).catch((e: Error) => toast(e.message, 'err'))}
          />
        </Card>
      </Page>
    </View>
  );
}

function Stat({ n, label, color = C.ink }: { n: number; label: string; color?: string }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <Text style={{ fontSize: 20, fontWeight: '800', color }}>{n}</Text>
      <Text style={{ fontSize: 12, color: C.sub }}>{label}</Text>
    </View>
  );
}

function Operations() {
  const { push } = useNav();
  return (
    <View style={styles.ops}>
      {KIND_ORDER.map((kind) => (
        <Pressable
          key={kind}
          accessibilityRole="button"
          accessibilityLabel={`${STOCK_KINDS[kind].label} stock`}
          onPress={() => push({ name: 'stock', kind })}
          style={({ pressed }) => [styles.op, pressed && { opacity: 0.7 }]}
        >
          <Icon name={KIND_STYLE[kind].icon} size={24} color={KIND_STYLE[kind].color} />
          <Text style={styles.opText}>{STOCK_KINDS[kind].label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Items({ lines, inv }: { lines: StockLine[]; inv: Inventory }) {
  const { push } = useNav();
  const { data } = useStore();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [showRemoved, setShowRemoved] = useState(false);
  const categories = [...new Set(lines.map((l) => l.item.category))].sort((a, b) => a.localeCompare(b));
  const picked = categories.includes(category) ? category : '';
  const shown = lines.filter((l) => (!picked || l.item.category === picked) && matches(l.item, search));
  const removed = inv.items.filter((i) => !i.active);

  const share = async () => {
    const r = await shareText(stockReport(shown, `${data.org.name}: stock on ${prettyDate(toDateStr())}`));
    if (r === 'copied') toast('Stock list copied. Paste it anywhere.', 'ok');
    if (r === 'failed') toast('Could not share the list on this device', 'err');
  };

  return (
    <>
      <Row style={{ gap: 8 }}>
        <Button title="Add item" icon="add" style={{ flex: 1 }} onPress={() => push({ name: 'itemForm' })} />
        {lines.length ? <Button title="Share list" icon="share-outline" variant="outline" style={{ flex: 1 }} onPress={share} /> : null}
      </Row>
      {lines.length ? <SearchBox value={search} onChange={setSearch} placeholder="Search by name, code, category or vendor" /> : null}
      {categories.length > 1 ? (
        <ChipRow>
          <Chip label="All" selected={!picked} onPress={() => setCategory('')} />
          {categories.map((c) => (
            <Chip key={c} label={c} color={categoryColor(c)} selected={picked === c} onPress={() => setCategory(c)} />
          ))}
        </ChipRow>
      ) : null}
      <Card style={styles.list}>
        {shown.map((l) => (
          <ListItem
            key={l.item.id}
            icon="cube"
            iconColor={categoryColor(l.item.category)}
            title={l.item.name}
            subtitle={`${l.item.sku} · ${l.item.category}`}
            right={formatQty(l.qty, l.item.unit)}
            rightSub={l.valuePaise ? formatINR(l.valuePaise) : undefined}
            rightColor={l.level === 'OUT' ? C.neg : l.level === 'LOW' ? C.warn : C.ink}
            badges={l.level === 'OK' ? undefined : <LevelBadge level={l.level} />}
            onPress={() => push({ name: 'item', itemId: l.item.id })}
          />
        ))}
        {!shown.length ? (
          <Empty icon="cube-outline" text={lines.length ? 'No item matches.' : 'No items yet. Add the first thing the company keeps in stock.'} />
        ) : null}
      </Card>
      {removed.length ? (
        <Button
          title={showRemoved ? 'Hide removed items' : `Show ${removed.length} removed item${removed.length === 1 ? '' : 's'}`}
          variant="ghost"
          small
          onPress={() => setShowRemoved(!showRemoved)}
        />
      ) : null}
      {showRemoved ? (
        <Card style={styles.list}>
          {removed.map((i) => (
            <ListItem key={i.id} icon="cube-outline" iconColor={C.faint} title={i.name} subtitle={`${i.sku} · removed`} right="›" onPress={() => push({ name: 'item', itemId: i.id })} />
          ))}
        </Card>
      ) : null}
    </>
  );
}

function ToBuy({ lines }: { lines: StockLine[] }) {
  const { push } = useNav();
  const toast = useToast();
  const share = async () => {
    const r = await shareText(`To buy (${prettyDate(toDateStr())})\n${orderReport(lines)}`);
    if (r === 'copied') toast('Buying list copied. Paste it anywhere.', 'ok');
    if (r === 'failed') toast('Could not share the list on this device', 'err');
  };
  return (
    <>
      <Muted>Items at or below their “Reorder at” quantity. Tap one when it arrives.</Muted>
      <Card style={styles.list}>
        {lines.map((l) => (
          <ListItem
            key={l.item.id}
            icon="cart"
            iconColor={C.accent}
            title={l.item.name}
            subtitle={`${formatQty(l.qty, l.item.unit)} left${l.item.vendor ? ` · ${l.item.vendor}` : ''}`}
            right={`Buy ${formatQty(toOrder(l.item, l.qty), l.item.unit)}`}
            rightSub={l.item.costPaise ? `about ${formatINR(Math.round(toOrder(l.item, l.qty) * l.item.costPaise))}` : undefined}
            rightColor={C.accent}
            onPress={() => push({ name: 'stock', kind: 'RECEIPT', itemId: l.item.id })}
          />
        ))}
        {!lines.length ? <Empty icon="checkmark-circle-outline" text="Nothing to buy. Set “Reorder at” on an item to be told when it runs low." /> : null}
      </Card>
      {lines.length ? <Button title="Share buying list" icon="share-outline" variant="outline" onPress={share} /> : null}
    </>
  );
}

function History({ inv }: { inv: Inventory }) {
  const { push } = useNav();
  const [kind, setKind] = useState<StockKind | ''>('');
  const ops = stockOps(inv.moves).filter((o) => !kind || o.kind === kind);
  return (
    <>
      <ChipRow>
        <Chip label="All" selected={!kind} onPress={() => setKind('')} />
        {KIND_ORDER.map((k) => (
          <Chip key={k} label={STOCK_KINDS[k].done} color={KIND_STYLE[k].color} selected={kind === k} onPress={() => setKind(k)} />
        ))}
      </ChipRow>
      <Card style={styles.list}>
        {ops.slice(0, HISTORY_SHOWN).map((o) => (
          <OpRow key={o.id} op={o} items={inv.items} onPress={() => push({ name: 'stockOp', opId: o.id })} />
        ))}
        {!ops.length ? <Empty icon="time-outline" text="Nothing here yet." /> : null}
        {ops.length > HISTORY_SHOWN ? <Muted style={{ padding: S.lg }}>Older ones are in the Google Sheet, on the Stock_Moves tab.</Muted> : null}
      </Card>
    </>
  );
}

function Places({ inv }: { inv: Inventory }) {
  const { setLocation } = useStore();
  const toast = useToast();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');
  const cost = new Map(inv.items.map((i) => [i.id, i.costPaise]));

  const run = async (key: string, fn: () => Promise<void>, done: string) => {
    setBusy(key);
    try {
      await fn();
      toast(done, 'ok');
      return true;
    } catch (e) {
      toast((e as Error).message, 'err');
      return false;
    } finally {
      setBusy('');
    }
  };
  const add = async () => {
    const n = name.trim();
    if (!n) return toast('Type the name of the place', 'err');
    if (await run('add', () => setLocation(n), `${n} added`)) setName('');
  };
  const remove = async (n: string) => {
    if (await confirmAsync('Remove this place?', `${n} will no longer be offered.`, 'Remove', true)) {
      await run(n, () => setLocation(n, true), `${n} removed`);
    }
  };

  return (
    <>
      <Muted>Where stock is kept: a store room, a lab, a site. A place can be removed when it is empty.</Muted>
      <Card style={styles.list}>
        {inv.locations.map((l) => {
          const here = inv.quants.filter((q) => q.location === l && q.qty);
          const items = new Set(here.map((q) => q.itemId)).size;
          const value = here.reduce((s, q) => s + Math.round(q.qty * (cost.get(q.itemId) ?? 0)), 0);
          return (
            <Row key={l} style={styles.place}>
              <Icon name="location" size={20} color={C.company} />
              <View style={{ flex: 1 }}>
                <Text style={styles.placeName}>{l}</Text>
                <Muted>{items ? `${items} item${items === 1 ? '' : 's'} · ${formatINR(value)}` : 'Empty'}</Muted>
              </View>
              {!items && inv.locations.length > 1 && busy !== l ? (
                <IconButton name="trash-outline" color={C.neg} size={20} label={`Remove ${l}`} onPress={() => remove(l)} />
              ) : null}
            </Row>
          );
        })}
      </Card>
      <Card>
        <Field label="New place" value={name} onChangeText={setName} placeholder="e.g. Propulsion lab" />
        <Button title="Add place" icon="add" onPress={add} loading={busy === 'add'} />
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  value: { fontSize: 26, fontWeight: '800', color: C.ink, marginTop: 2 },
  ops: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: S.lg },
  op: { flexGrow: 1, flexBasis: '30%', alignItems: 'center', gap: 4, paddingVertical: 12, borderRadius: R.md, backgroundColor: C.bg },
  opText: { fontSize: 13, fontWeight: '700', color: C.ink },
  list: { padding: 0, overflow: 'hidden' },
  place: { gap: 12, paddingHorizontal: S.lg, paddingVertical: 12, borderTopWidth: 1, borderTopColor: C.line },
  placeName: { fontSize: 15, fontWeight: '700', color: C.ink },
});
