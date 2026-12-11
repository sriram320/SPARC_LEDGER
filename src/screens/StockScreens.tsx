/** Inventory: receive / issue / return / transfer / count / scrap, and one recorded operation. */
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Fact, ItemPicker, KIND_STYLE } from '../components/stock';
import { useToast } from '../components/Toast';
import { Badge, Button, Card, Chip, ChipRow, Empty, Field, Icon, IconButton, ListItem, Muted, Overline, Page, Row, Select } from '../components/ui';
import { buildLines, formatQty, onHand, quantsOf, route, signedQty, stockOps, STOCK_KINDS, toOrder, type LineDraft } from '../domain/inventory';
import { isValidDate, prettyDate, toDateStr, toTimeStr } from '../lib/dates';
import { newId } from '../lib/id';
import { formatINR, paiseToInput, toPaise } from '../lib/money';
import { confirmAsync } from '../lib/platform';
import { ScreenHeader, useNav } from '../navigation';
import { useStore } from '../state/AppStore';
import { C, S } from '../theme';
import type { Inventory, InventoryItem, StockKind } from '../types';

export function StockScreen({ kind, presetItemId }: { kind: StockKind; presetItemId?: string }) {
  const { data } = useStore();
  const inv = data.inventory;
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScreenHeader title={`${STOCK_KINDS[kind].label} stock`} close />
      {inv ? <StockForm kind={kind} inv={inv} presetItemId={presetItemId} /> : <Empty text="The inventory is not loaded yet." />}
    </View>
  );
}

function newLine(kind: StockKind, item: InventoryItem, inv: Inventory, location: string): LineDraft {
  const order = kind === 'RECEIPT' ? toOrder(item, onHand(inv, item.id)) : 0;
  return {
    key: newId(),
    itemId: item.id,
    qty: order ? String(order) : '',
    cost: kind === 'RECEIPT' ? paiseToInput(item.costPaise) : '',
    lot: '',
    // counting: everything is there until you untick it
    serials: kind === 'ADJUST' ? quantsOf(inv, item.id, location).map((q) => q.lot) : [],
    newSerials: '',
  };
}

function StockForm({ kind, inv, presetItemId }: { kind: StockKind; inv: Inventory; presetItemId?: string }) {
  const { activeMembers, postStock } = useStore();
  const { pop, push } = useNav();
  const toast = useToast();
  const info = STOCK_KINDS[kind];
  const preset = inv.items.find((i) => i.id === presetItemId && i.active);

  // Made once: sending the same form twice never records it twice.
  const [opId] = useState(newId);
  const [busy, setBusy] = useState(false);
  const [place, setPlace] = useState(() => {
    // start where the item is
    const where = preset ? quantsOf(inv, preset.id)[0]?.location : '';
    return where && inv.locations.includes(where) ? where : inv.locations[0] ?? '';
  });
  const [to, setTo] = useState('');
  const [lines, setLines] = useState<LineDraft[]>(() => (preset ? [newLine(kind, preset, inv, place)] : []));
  const [adding, setAdding] = useState(!preset);
  const [partner, setPartner] = useState(kind === 'RECEIPT' ? (preset?.vendor ?? '') : '');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(toDateStr());

  const itemOf = (id: string) => inv.items.find((i) => i.id === id);
  const places = inv.locations.map((l) => ({ value: l, label: l, icon: 'location-outline' }));
  const edit = (key: string, patch: Partial<LineDraft>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const movePlace = (p: string) => {
    setPlace(p);
    // lots and serial numbers belong to a place
    setLines((ls) =>
      ls.map((l) => {
        const item = itemOf(l.itemId);
        if (!item || item.tracking === 'NONE') return l;
        const fresh = newLine(kind, item, inv, p);
        return { ...l, lot: info.takes ? '' : l.lot, serials: fresh.serials };
      }),
    );
  };

  const suggestions =
    kind === 'RECEIPT'
      ? [...new Set(inv.items.map((i) => i.vendor).filter(Boolean))]
      : kind === 'ISSUE' || kind === 'RETURN'
        ? activeMembers.map((m) => m.name)
        : [];

  const save = async () => {
    let built;
    try {
      built = buildLines(kind, lines, inv, place, toPaise);
      if (!isValidDate(date)) throw new Error('Enter the date as YYYY-MM-DD.');
      if (kind === 'TRANSFER' && (!to || to === place)) throw new Error('Choose where the stock goes to.');
    } catch (e) {
      return toast((e as Error).message, 'err');
    }
    setBusy(true);
    try {
      const ref = await postStock({
        id: opId,
        kind,
        date,
        time: toTimeStr(),
        from: info.takes ? place : '',
        to: kind === 'TRANSFER' ? to : info.adds ? place : '',
        partner: partner.trim(),
        note: note.trim(),
        lines: built,
      });
      toast(`${info.done}${ref ? ` · ${ref}` : ''}`, 'ok');
      pop();
    } catch (e) {
      toast((e as Error).message, 'err');
      setBusy(false);
    }
  };

  if (!inv.items.some((i) => i.active)) return <Empty icon="cube-outline" text="Add an item first." />;

  return (
    <Page>
      <Row style={{ gap: 10 }}>
        <Icon name={KIND_STYLE[kind].icon} size={26} color={KIND_STYLE[kind].color} />
        <Muted style={{ flex: 1 }}>{info.hint}</Muted>
      </Row>

      <Card>
        <Select
          label={kind === 'TRANSFER' || info.takes ? 'From' : kind === 'ADJUST' ? 'Counted at' : 'Into'}
          value={place}
          options={places}
          onChange={movePlace}
        />
        {kind === 'TRANSFER' ? (
          inv.locations.length > 1 ? (
            <Select label="To" value={to} options={places.filter((p) => p.value !== place)} onChange={setTo} placeholder="Choose where it goes" />
          ) : (
            <Muted style={{ marginBottom: S.md }}>You have only one place. Add another under Inventory, Places.</Muted>
          )
        ) : null}
        {info.partner ? (
          <>
            <Field label={info.partner} value={partner} onChangeText={setPartner} placeholder={kind === 'RECEIPT' ? 'Shop or company' : 'Name'} style={suggestions.length ? { marginBottom: S.sm } : null} />
            {suggestions.length ? (
              <View style={{ marginBottom: S.md }}>
                <ChipRow>
                  {suggestions.slice(0, 8).map((n) => (
                    <Chip key={n} label={n} selected={partner.trim() === n} onPress={() => setPartner(n)} />
                  ))}
                </ChipRow>
              </View>
            ) : null}
          </>
        ) : null}
        <Field label="Date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" style={{ marginBottom: 0 }} />
      </Card>

      {lines.map((l) => {
        const item = itemOf(l.itemId);
        if (!item) return null;
        return (
          <LineCard
            key={l.key}
            kind={kind}
            item={item}
            inv={inv}
            place={place}
            line={l}
            onChange={(patch) => edit(l.key, patch)}
            onRemove={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
          />
        );
      })}

      {adding ? (
        <Card>
          <Overline color={C.sub}>Choose an item</Overline>
          <View style={{ height: S.sm }} />
          <ItemPicker
            inv={inv}
            // an item with lots can be listed once per lot
            exclude={lines.map((l) => l.itemId).filter((id) => itemOf(id)?.tracking !== 'LOT')}
            onPick={(item) => {
              setLines((ls) => [...ls, newLine(kind, item, inv, place)]);
              if (kind === 'RECEIPT' && !partner) setPartner(item.vendor);
              setAdding(false);
            }}
          />
          {(kind === 'RECEIPT' || kind === 'ADJUST') && !lines.length ? (
            <Button title="It is a new item" icon="add" variant="ghost" small onPress={() => push({ name: 'itemForm' })} style={{ marginTop: S.sm }} />
          ) : null}
        </Card>
      ) : (
        <Button title="Add another item" icon="add" variant="outline" onPress={() => setAdding(true)} />
      )}

      <Card>
        <Field
          label={kind === 'SCRAP' ? 'Reason' : 'Note'}
          value={note}
          onChangeText={setNote}
          placeholder={kind === 'RECEIPT' ? 'Bill or order number' : kind === 'SCRAP' ? 'e.g. Broken, expired' : 'Optional'}
          style={{ marginBottom: 0 }}
        />
      </Card>

      <Button title={kind === 'ADJUST' ? 'Save count' : `${info.label} stock`} icon="checkmark" onPress={save} loading={busy} disabled={!lines.length} />
    </Page>
  );
}

function LineCard({
  kind,
  item,
  inv,
  place,
  line,
  onChange,
  onRemove,
}: {
  kind: StockKind;
  item: InventoryItem;
  inv: Inventory;
  place: string;
  line: LineDraft;
  onChange: (patch: Partial<LineDraft>) => void;
  onRemove: () => void;
}) {
  const info = STOCK_KINDS[kind];
  const quants = quantsOf(inv, item.id, place);
  const here = onHand(inv, item.id, place);
  const toggle = (s: string) => onChange({ serials: line.serials.includes(s) ? line.serials.filter((x) => x !== s) : [...line.serials, s] });
  const lotStock = onHand(inv, item.id, place, line.lot.trim());

  return (
    <Card>
      <Row style={{ justifyContent: 'space-between', marginBottom: S.sm }}>
        <View style={{ flex: 1 }}>
          <Text style={styles.name}>{item.name}</Text>
          <Muted>
            {item.sku} · {formatQty(here, item.unit)} in {place}
          </Muted>
        </View>
        <IconButton name="close" size={20} color={C.sub} label={`Take ${item.name} off the list`} onPress={onRemove} />
      </Row>

      {item.tracking === 'LOT' && info.takes ? (
        <Select
          label="Lot"
          value={line.lot}
          onChange={(lot) => onChange({ lot })}
          options={quants.map((q) => ({ value: q.lot, label: `${q.lot} (${formatQty(q.qty, item.unit)})` }))}
          placeholder={quants.length ? 'Choose the lot' : 'None here'}
        />
      ) : null}
      {item.tracking === 'LOT' && !info.takes ? (
        <>
          <Field label="Lot number" value={line.lot} onChangeText={(lot) => onChange({ lot })} placeholder="From the label" style={quants.length ? { marginBottom: S.sm } : null} />
          {quants.length ? (
            <View style={{ marginBottom: S.md }}>
              <ChipRow>
                {quants.map((q) => (
                  <Chip key={q.lot} label={q.lot} selected={line.lot.trim() === q.lot} onPress={() => onChange({ lot: q.lot })} />
                ))}
              </ChipRow>
            </View>
          ) : null}
        </>
      ) : null}

      {item.tracking === 'SERIAL' ? (
        <>
          {info.takes || kind === 'ADJUST' ? (
            quants.length ? (
              <View style={{ marginBottom: S.md }}>
                <Muted style={{ marginBottom: S.sm }}>{info.takes ? 'Tap the ones to take.' : 'Tap the ones that are missing to untick them.'}</Muted>
                <ChipRow>
                  {quants.map((q) => (
                    <Chip key={q.lot} label={q.lot} icon={line.serials.includes(q.lot) ? 'checkmark' : undefined} selected={line.serials.includes(q.lot)} onPress={() => toggle(q.lot)} />
                  ))}
                </ChipRow>
              </View>
            ) : info.takes ? (
              <Muted>None in {place}.</Muted>
            ) : null
          ) : null}
          {!info.takes ? (
            <Field
              label={kind === 'ADJUST' ? 'Others you found' : 'Serial numbers'}
              value={line.newSerials}
              onChangeText={(newSerials) => onChange({ newSerials })}
              placeholder="One per line"
              multiline
              autoCapitalize="characters"
            />
          ) : null}
        </>
      ) : (
        <Field
          label={kind === 'ADJUST' ? `Really there (${item.unit})` : `Quantity (${item.unit})`}
          value={line.qty}
          onChangeText={(qty) => onChange({ qty })}
          placeholder={kind === 'ADJUST' ? formatQty(item.tracking === 'LOT' ? lotStock : here) : '0'}
          keyboardType="decimal-pad"
          style={kind === 'RECEIPT' ? null : { marginBottom: 0 }}
        />
      )}
      {kind === 'RECEIPT' ? (
        <Field label={`Cost of 1 ${item.unit}`} prefix="₹" value={line.cost} onChangeText={(cost) => onChange({ cost })} placeholder="0" keyboardType="decimal-pad" style={{ marginBottom: 0 }} />
      ) : null}
    </Card>
  );
}

// ------------------------------------------------------------------ one recorded operation

export function StockOpScreen({ opId }: { opId: string }) {
  const { data, undoStock } = useStore();
  const { push } = useNav();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const inv = data.inventory;
  const op = inv ? stockOps(inv.moves.filter((m) => m.opId === opId))[0] : undefined;
  if (!inv || !op) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <ScreenHeader title="Stock" />
        <Empty text="Not found." />
      </View>
    );
  }
  const info = STOCK_KINDS[op.kind];
  const value = op.moves.reduce((s, m) => s + Math.round(m.qty * m.unitCostPaise), 0);

  const undo = async () => {
    if (!(await confirmAsync('Cancel this operation?', `${op.ref} will be undone and the stock goes back to what it was. It stays in the history, marked as cancelled.`, 'Cancel it', true))) return;
    setBusy(true);
    try {
      await undoStock(op.id);
      toast(`${op.ref} cancelled`, 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScreenHeader title={op.ref} />
      <Page>
        <Card>
          <Row style={{ gap: 10, marginBottom: S.sm }}>
            <Icon name={KIND_STYLE[op.kind].icon} size={26} color={KIND_STYLE[op.kind].color} />
            <Text style={styles.title}>{info.done}</Text>
            {op.cancelled ? <Badge kind="void" text="CANCELLED" /> : <Badge kind="synced" text="DONE" />}
          </Row>
          <Fact label="Date" value={`${prettyDate(op.date)}, ${op.time}`} />
          <Fact label={op.from && op.to ? 'Moved' : op.from ? 'From' : op.kind === 'ADJUST' ? 'At' : 'Into'} value={route(op)} />
          {op.partner ? <Fact label={info.partner || 'With'} value={op.partner} /> : null}
          {op.note ? <Fact label={op.kind === 'SCRAP' ? 'Reason' : 'Note'} value={op.note} /> : null}
          <Fact label="Recorded by" value={op.byName} />
          {value ? <Fact label="Value" value={formatINR(value)} /> : null}
        </Card>

        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {op.moves.map((m) => {
            const item = inv.items.find((i) => i.id === m.itemId);
            return (
              <ListItem
                key={m.id}
                icon="cube-outline"
                iconColor={C.sub}
                title={item?.name ?? 'Item'}
                subtitle={[m.lot, op.kind === 'ADJUST' ? `was ${formatQty(m.before ?? 0)}, counted ${formatQty(m.counted ?? 0)}` : m.unitCostPaise ? `${formatINR(m.unitCostPaise)} each` : ''].filter(Boolean).join(' · ')}
                right={`${signedQty(m)} ${item?.unit ?? ''}`}
                onPress={item ? () => push({ name: 'item', itemId: item.id }) : undefined}
              />
            );
          })}
        </Card>

        {!op.cancelled ? <Button title="Cancel this operation" icon="arrow-undo" variant="danger" loading={busy} onPress={undo} /> : null}
      </Page>
    </View>
  );
}

const styles = StyleSheet.create({
  name: { fontSize: 16, fontWeight: '800', color: C.ink },
  title: { flex: 1, fontSize: 18, fontWeight: '800', color: C.ink },
});
