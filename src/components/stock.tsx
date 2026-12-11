/** Small pieces shared by the inventory screens. */
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { formatQty, matches, route, signedQty, stockList, STOCK_KINDS, type StockLevel, type StockOp } from '../domain/inventory';
import { prettyDate } from '../lib/dates';
import { C, R, S } from '../theme';
import type { Inventory, InventoryItem, StockKind } from '../types';
import { Badge, Icon, ListItem, Muted, st, webNoOutline } from './ui';

export const KIND_STYLE: Record<StockKind, { icon: string; color: string }> = {
  RECEIPT: { icon: 'arrow-down-circle', color: C.pos },
  ISSUE: { icon: 'arrow-up-circle', color: C.accent },
  RETURN: { icon: 'return-down-back', color: C.personal },
  TRANSFER: { icon: 'swap-horizontal', color: '#4F7DF3' },
  ADJUST: { icon: 'clipboard', color: C.company },
  SCRAP: { icon: 'trash', color: C.neg },
};

export function LevelBadge({ level }: { level: StockLevel }) {
  if (level === 'OK') return null;
  return level === 'OUT' ? <Badge kind="void" text="OUT OF STOCK" /> : <Badge kind="pending" text="LOW" />;
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (s: string) => void; placeholder: string }) {
  return (
    <View style={[st.inputWrap, { gap: 8 }]}>
      <Icon name="search" size={18} color={C.sub} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={C.faint}
        autoCorrect={false}
        style={[st.input, webNoOutline]}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => onChange('')} hitSlop={10}>
          <Icon name="close-circle" size={18} color={C.faint} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Search box with the matching items under it. */
export function ItemPicker({ inv, exclude, onPick }: { inv: Inventory; exclude: string[]; onPick: (item: InventoryItem) => void }) {
  const [search, setSearch] = useState('');
  const found = stockList(inv).filter((l) => l.item.active && !exclude.includes(l.item.id) && matches(l.item, search));
  const shown = found.slice(0, 8);
  return (
    <View>
      <SearchBox value={search} onChange={setSearch} placeholder="Search items" />
      <View style={styles.results}>
        {shown.map((l) => (
          <ListItem
            key={l.item.id}
            icon="cube-outline"
            iconColor={C.sub}
            title={l.item.name}
            subtitle={`${l.item.sku} · ${l.item.category}`}
            right={formatQty(l.qty, l.item.unit)}
            rightColor={l.level === 'OK' ? C.ink : l.level === 'LOW' ? C.warn : C.neg}
            onPress={() => {
              setSearch('');
              onPick(l.item);
            }}
          />
        ))}
        {!shown.length ? <Muted style={{ padding: S.md }}>{search ? 'No item matches.' : 'No more items to add.'}</Muted> : null}
        {found.length > shown.length ? <Muted style={{ padding: S.md }}>{found.length - shown.length} more: type to search.</Muted> : null}
      </View>
    </View>
  );
}

/** One operation in a history list. With `itemId`, shows that item's quantity only. */
const doneName = (op: StockOp) => (op.kind === 'ADJUST' && op.note === 'Opening stock' ? 'Opening stock' : STOCK_KINDS[op.kind].done);

export function OpRow({ op, items, itemId, onPress }: { op: StockOp; items: InventoryItem[]; itemId?: string; onPress: () => void }) {
  const look = KIND_STYLE[op.kind];
  const moves = itemId ? op.moves.filter((m) => m.itemId === itemId) : op.moves;
  const item = items.find((i) => i.id === moves[0]?.itemId);
  const names = [...new Set(moves.map((m) => items.find((i) => i.id === m.itemId)?.name ?? 'Item'))];
  const sameItem = names.length === 1;
  const net = moves.reduce((s, m) => s + (m.from && m.to ? 0 : m.to ? m.qty : -m.qty), 0);
  const total = moves.reduce((s, m) => s + m.qty, 0);
  const right = !sameItem
    ? `${names.length} items`
    : `${moves.length === 1 ? signedQty(moves[0]!) : net ? signedQty({ qty: Math.abs(net), from: net < 0 ? 'x' : '', to: net > 0 ? 'x' : '' }) : formatQty(total)} ${item?.unit ?? ''}`;
  return (
    <ListItem
      icon={look.icon}
      iconColor={op.cancelled ? C.faint : look.color}
      title={itemId ? `${doneName(op)}${op.partner ? ` · ${op.partner}` : ''}` : sameItem ? names[0]! : `${names[0]} and ${names.length - 1} more`}
      subtitle={[itemId ? '' : doneName(op), op.ref, prettyDate(op.date), route(op), itemId ? '' : op.partner].filter(Boolean).join(' · ')}
      right={right}
      rightColor={op.cancelled ? C.faint : op.kind === 'TRANSFER' || net === 0 ? C.ink : net > 0 ? C.pos : C.neg}
      badges={op.cancelled ? <Badge kind="void" text="CANCELLED" /> : undefined}
      onPress={onPress}
    />
  );
}

const styles = StyleSheet.create({
  results: { marginTop: S.sm, borderWidth: 1.5, borderColor: C.line, borderRadius: R.md, overflow: 'hidden', backgroundColor: C.card },
});

export function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 5 }}>
      <Text style={{ fontSize: 13.5, color: C.sub }}>{label}</Text>
      <Text style={{ fontSize: 13.5, color: C.ink, fontWeight: '700', flexShrink: 1, textAlign: 'right' }}>{value}</Text>
    </View>
  );
}
