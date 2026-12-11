/** Inventory: one item, and the form that adds or changes it. */
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Fact, KIND_STYLE, LevelBadge, OpRow } from '../components/stock';
import { useToast } from '../components/Toast';
import { Button, Card, Chip, ChipRow, Empty, Field, Icon, IconButton, Muted, Overline, Page, Row, SectionCard, Select } from '../components/ui';
import { formatQty, KIND_ORDER, onHand, quantsOf, stockLevel, stockOps, STOCK_KINDS, toQty, TRACKING_NAMES, UNITS } from '../domain/inventory';
import { newId } from '../lib/id';
import { formatINR, paiseToInput, toPaise } from '../lib/money';
import { confirmAsync } from '../lib/platform';
import { ScreenHeader, useNav } from '../navigation';
import { useStore, type ItemInput } from '../state/AppStore';
import { useRefresh } from '../state/useRefresh';
import { C, R, S } from '../theme';
import type { Inventory, InventoryItem, Tracking } from '../types';

export function ItemScreen({ itemId }: { itemId: string }) {
  const refresh = useRefresh();
  const { data, saveItem } = useStore();
  const { push } = useNav();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const inv = data.inventory;
  const item = inv?.items.find((i) => i.id === itemId);
  if (!inv || !item) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <ScreenHeader title="Item" />
        <Empty icon="cube-outline" text="Item not found." />
      </View>
    );
  }
  const qty = onHand(inv, item.id);
  const quants = quantsOf(inv, item.id);
  const places = [...new Set(quants.map((q) => q.location))];
  const ops = stockOps(inv.moves.filter((m) => m.itemId === item.id));

  const setActive = async (active: boolean) => {
    if (!active && !(await confirmAsync('Remove this item?', `${item.name} is hidden from the lists. Its history stays, and you can bring it back.`, 'Remove', true))) return;
    setBusy(true);
    try {
      await saveItem({ ...item, active });
      toast(active ? 'Item restored' : 'Item removed', 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScreenHeader
        title={item.name}
        right={<IconButton name="create-outline" label="Edit item" onPress={() => push({ name: 'itemForm', itemId: item.id })} />}
      />
      <Page onRefresh={refresh}>
        <Card>
          <Muted>
            {item.sku} · {item.category}
          </Muted>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 4 }}>
            <View>
              <Text style={styles.qty}>{formatQty(qty, item.unit)}</Text>
              <Muted>in stock</Muted>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.value}>{formatINR(Math.round(qty * item.costPaise))}</Text>
              <Muted>{formatINR(item.costPaise)} each</Muted>
            </View>
          </Row>
          {item.active ? (
            <Row style={{ marginTop: 8 }}>
              <LevelBadge level={stockLevel(item, qty)} />
            </Row>
          ) : null}
          {item.active ? (
            <View style={styles.ops}>
              {KIND_ORDER.filter((k) => (STOCK_KINDS[k].takes ? qty > 0 : true) && (k !== 'TRANSFER' || inv.locations.length > 1)).map((k) => (
                <Pressable
                  key={k}
                  accessibilityRole="button"
                  onPress={() => push({ name: 'stock', kind: k, itemId: item.id })}
                  style={({ pressed }) => [styles.op, pressed && { opacity: 0.7 }]}
                >
                  <Icon name={KIND_STYLE[k].icon} size={22} color={KIND_STYLE[k].color} />
                  <Text style={styles.opText}>{STOCK_KINDS[k].label}</Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <Muted style={{ marginTop: 8 }}>This item was removed.</Muted>
          )}
        </Card>

        {places.length ? (
          <Card>
            <Overline color={C.sub}>Where it is</Overline>
            <View style={{ marginTop: 6 }}>
              {places.map((p) => {
                const here = quants.filter((q) => q.location === p);
                return (
                  <View key={p}>
                    <Fact label={p} value={formatQty(onHand(inv, item.id, p), item.unit)} />
                    {item.tracking === 'LOT' ? here.map((q) => <Fact key={q.lot} label={`    Lot ${q.lot}`} value={formatQty(q.qty, item.unit)} />) : null}
                    {item.tracking === 'SERIAL' ? <Muted>{here.map((q) => q.lot).join(', ')}</Muted> : null}
                  </View>
                );
              })}
            </View>
          </Card>
        ) : null}

        <Card>
          <Overline color={C.sub}>Details</Overline>
          <View style={{ marginTop: 6 }}>
            <Fact label="Reorder at" value={item.minQty ? formatQty(item.minQty, item.unit) : 'No alert'} />
            {item.maxQty ? <Fact label="Fill up to" value={formatQty(item.maxQty, item.unit)} /> : null}
            <Fact label="Vendor" value={item.vendor || '—'} />
            <Fact label="Tracking" value={TRACKING_NAMES[item.tracking]} />
            {item.notes ? <Muted style={{ marginTop: 6 }}>{item.notes}</Muted> : null}
          </View>
        </Card>

        <SectionCard title="History" subtitle={`${ops.length} operation${ops.length === 1 ? '' : 's'}`} icon="time-outline">
          {ops.slice(0, 40).map((o) => (
            <OpRow key={o.id} op={o} items={inv.items} itemId={item.id} onPress={() => push({ name: 'stockOp', opId: o.id })} />
          ))}
          {!ops.length ? <Empty icon="time-outline" text="Nothing has happened to this item yet." /> : null}
        </SectionCard>

        {item.active ? (
          qty === 0 ? <Button title="Remove item" icon="trash-outline" variant="danger" loading={busy} onPress={() => setActive(false)} /> : null
        ) : (
          <Button title="Bring back" icon="refresh" variant="outline" loading={busy} onPress={() => setActive(true)} />
        )}
      </Page>
    </View>
  );
}

// ------------------------------------------------------------------ form

export function ItemFormScreen({ itemId }: { itemId?: string }) {
  const { data } = useStore();
  const inv = data.inventory;
  const item = inv?.items.find((i) => i.id === itemId);
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScreenHeader title={itemId ? 'Edit item' : 'Add item'} close />
      {inv && (!itemId || item) ? <ItemForm inv={inv} item={item} /> : <Empty icon="cube-outline" text="Item not found." />}
    </View>
  );
}

function ItemForm({ inv, item }: { inv: Inventory; item?: InventoryItem }) {
  const { saveItem } = useStore();
  const { pop } = useNav();
  const toast = useToast();
  // Made once, so sending the same form twice never adds the item or its stock twice.
  const [ids] = useState(() => ({ item: item?.id ?? newId(), opening: newId() }));
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(item?.name ?? '');
  const [category, setCategory] = useState(item?.category ?? '');
  const [unit, setUnit] = useState(item?.unit ?? 'pcs');
  const [openingQty, setOpeningQty] = useState('');
  const [location, setLocation] = useState(inv.locations[0] ?? '');
  const [cost, setCost] = useState(item ? paiseToInput(item.costPaise) : '');
  const [minQty, setMinQty] = useState(item?.minQty ? String(item.minQty) : '');
  const [maxQty, setMaxQty] = useState(item?.maxQty ? String(item.maxQty) : '');
  const [vendor, setVendor] = useState(item?.vendor ?? '');
  const [sku, setSku] = useState(item?.sku ?? '');
  const [tracking, setTracking] = useState<Tracking>(item?.tracking ?? 'NONE');
  const [notes, setNotes] = useState(item?.notes ?? '');

  const categories = [...new Set(inv.items.filter((i) => i.active).map((i) => i.category))].sort((a, b) => a.localeCompare(b));
  const vendors = [...new Set(inv.items.map((i) => i.vendor).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const units = [...new Set([unit, ...UNITS, ...inv.items.map((i) => i.unit)])];
  const inStock = item ? onHand(inv, item.id) : 0;

  const optional = (s: string, read: (s: string) => number | null, what: string): number => {
    if (!s.trim()) return 0;
    const n = read(s);
    if (n === null) throw new Error(`Check “${what}”: numbers only.`);
    return n;
  };

  const save = async () => {
    let input: ItemInput;
    let opening = 0;
    try {
      if (!name.trim()) throw new Error('Give the item a name.');
      const min = optional(minQty, toQty, 'Reorder at');
      const max = optional(maxQty, toQty, 'Fill up to');
      if (max && max < min) throw new Error('“Fill up to” cannot be less than “Reorder at”.');
      if (!item && tracking === 'NONE') opening = optional(openingQty, toQty, 'How many now');
      input = {
        id: ids.item,
        name: name.trim(),
        sku: sku.trim(),
        category: category.trim() || 'General',
        unit,
        costPaise: optional(cost, toPaise, 'Cost of one'),
        minQty: min,
        maxQty: max,
        vendor: vendor.trim(),
        notes: notes.trim(),
        tracking,
        active: item?.active ?? true,
      };
    } catch (e) {
      return toast((e as Error).message, 'err');
    }
    setBusy(true);
    try {
      await saveItem(input, opening > 0 ? { id: ids.opening, qty: opening, location } : undefined);
      toast(item ? 'Item saved' : `${input.name} added`, 'ok');
      pop();
    } catch (e) {
      toast((e as Error).message, 'err');
      setBusy(false);
    }
  };

  return (
    <Page>
      <Card>
        <Field label="Item name" value={name} onChangeText={setName} placeholder="e.g. M6 hex bolt" autoFocus={!item} />
        <Field label="Category" value={category} onChangeText={setCategory} placeholder="e.g. Raw material, Tools, Electronics" style={categories.length ? { marginBottom: S.sm } : null} />
        {categories.length ? (
          <View style={{ marginBottom: S.md }}>
            <ChipRow>
              {categories.slice(0, 12).map((c) => (
                <Chip key={c} label={c} selected={category.trim() === c} onPress={() => setCategory(c)} />
              ))}
            </ChipRow>
          </View>
        ) : null}
        <Select label="Counted in" value={unit} onChange={setUnit} options={units.map((u) => ({ value: u, label: u }))} />
        {!item && tracking === 'NONE' ? (
          <>
            <Field label="How many now" value={openingQty} onChangeText={setOpeningQty} placeholder="0" keyboardType="decimal-pad" />
            {inv.locations.length > 1 ? (
              <Select label="Kept in" value={location} onChange={setLocation} options={inv.locations.map((l) => ({ value: l, label: l, icon: 'location-outline' }))} />
            ) : null}
          </>
        ) : null}
        <Field
          label={item ? 'Average cost of one' : 'Cost of one'}
          prefix="₹"
          value={cost}
          onChangeText={setCost}
          placeholder="0"
          keyboardType="decimal-pad"
          hint="Used for the stock value. It updates itself when you receive stock at a new price."
        />
      </Card>

      <Card>
        <Overline color={C.sub}>When to buy more</Overline>
        <Muted style={{ marginBottom: S.md }}>Leave empty for no alert.</Muted>
        <Row style={{ gap: 10, alignItems: 'flex-start' }}>
          <Field label="Reorder at" value={minQty} onChangeText={setMinQty} placeholder="e.g. 10" keyboardType="decimal-pad" style={{ flex: 1 }} />
          <Field label="Fill up to" value={maxQty} onChangeText={setMaxQty} placeholder="e.g. 50" keyboardType="decimal-pad" style={{ flex: 1 }} />
        </Row>
        <Field label="Vendor" value={vendor} onChangeText={setVendor} placeholder="Where you buy it" style={vendors.length ? { marginBottom: S.sm } : null} />
        {vendors.length ? (
          <ChipRow>
            {vendors.slice(0, 8).map((v) => (
              <Chip key={v} label={v} selected={vendor.trim() === v} onPress={() => setVendor(v)} />
            ))}
          </ChipRow>
        ) : null}
      </Card>

      <SectionCard title="More details" subtitle="Item code, lot or serial numbers, notes" icon="options-outline" initiallyOpen={!!item}>
        <View style={{ padding: S.lg }}>
          <Field label="Item code" value={sku} onChangeText={setSku} placeholder="Made for you, e.g. ITM-0001" autoCapitalize="characters" />
          {inStock === 0 ? (
            <Select
              label="Tracking"
              value={tracking}
              onChange={(v) => setTracking(v as Tracking)}
              options={[
                { value: 'NONE', label: TRACKING_NAMES.NONE, sub: 'Only the quantity' },
                { value: 'LOT', label: TRACKING_NAMES.LOT, sub: 'Chemicals, adhesives, material batches' },
                { value: 'SERIAL', label: TRACKING_NAMES.SERIAL, sub: 'Every piece has its own number: instruments, tools' },
              ]}
              hint={!item && tracking !== 'NONE' ? 'Save the item, then use Receive or Count to enter its numbers.' : undefined}
            />
          ) : (
            <Muted style={{ marginBottom: S.md }}>Tracking: {TRACKING_NAMES[tracking]}. It can be changed when none is in stock.</Muted>
          )}
          <Field label="Notes" value={notes} onChangeText={setNotes} placeholder="Size, grade, model, anything useful" multiline style={{ marginBottom: 0 }} />
        </View>
      </SectionCard>

      <Button title={item ? 'Save item' : 'Add to inventory'} icon="checkmark" onPress={save} loading={busy} />
    </Page>
  );
}

const styles = StyleSheet.create({
  qty: { fontSize: 32, fontWeight: '800', color: C.ink },
  value: { fontSize: 17, fontWeight: '800', color: C.ink },
  ops: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: S.lg },
  op: { flexGrow: 1, flexBasis: '30%', alignItems: 'center', gap: 4, paddingVertical: 11, borderRadius: R.md, backgroundColor: C.bg },
  opText: { fontSize: 13, fontWeight: '700', color: C.ink },
});
