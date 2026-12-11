import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SearchBox } from '../components/stock';
import { TxnRow } from '../components/TxnRow';
import { Button, Card, Empty, Muted, Overline, Page, Row, Segmented, Title } from '../components/ui';
import { firstOf, txnHistory, type HistoryFilter } from '../domain/history';
import { prettyDate } from '../lib/dates';
import { formatINR } from '../lib/money';
import { useNav } from '../navigation';
import { useStore } from '../state/AppStore';
import { useRefresh } from '../state/useRefresh';
import { C, S } from '../theme';
import type { Transaction } from '../types';

/** How many are listed at first, and added by each "Show more". */
const STEP = 50;

/** "History" tab (Level 1 admins): every transaction of the team and the company, by day. */
export function HistoryScreen() {
  const refresh = useRefresh();
  const { data, nameOf, perms } = useStore();
  const { push, setTab } = useNav();
  const [filter, setFilter] = useState<HistoryFilter>('ALL');
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(STEP);

  const history = useMemo(
    () =>
      txnHistory(data.transactions, filter, search, (t) =>
        [
          t.description,
          t.category,
          t.bankDetails,
          t.accountType,
          nameOf(t.paidById),
          ...t.shares.map((s) => nameOf(s.memberId)),
          t.date,
          prettyDate(t.date),
          (t.totalPaise / 100).toFixed(2),
        ].join(' '),
      ),
    [data.transactions, filter, search, nameOf],
  );
  if (!perms.isAdmin) return null;

  const open = (t: Transaction) => (t.entryType === 'EXPENSE' ? push({ name: 'add', editId: t.id }) : setTab('settle'));
  const settledOnly = filter === 'SETTLEMENT';

  return (
    <Page onRefresh={refresh}>
      <View>
        <Title>History</Title>
        <Muted>Every transaction so far, newest first.</Muted>
      </View>

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flexShrink: 1 }}>
            <Overline color={C.sub}>{settledOnly ? 'Total settled' : 'Total spent'}</Overline>
            <Text style={styles.total} numberOfLines={1} adjustsFontSizeToFit>
              {formatINR(settledOnly ? history.settledPaise : history.spentPaise)}
            </Text>
          </View>
          <Row style={{ gap: 18 }}>
            {settledOnly ? null : <Stat n={history.spends} label={history.spends === 1 ? 'spend' : 'spends'} />}
            {filter === 'EXPENSE' ? null : <Stat n={history.settlements} label={history.settlements === 1 ? 'settlement' : 'settlements'} />}
          </Row>
        </Row>
      </Card>

      <Segmented<HistoryFilter>
        value={filter}
        onChange={(f) => {
          setFilter(f);
          setShown(STEP);
        }}
        options={[
          { value: 'ALL', label: 'All' },
          { value: 'EXPENSE', label: 'Spends' },
          { value: 'SETTLEMENT', label: 'Settlements' },
        ]}
      />
      <SearchBox
        value={search}
        onChange={(s) => {
          setSearch(s);
          setShown(STEP);
        }}
        placeholder="Search name, item, category, amount…"
      />

      {history.found === 0 ? (
        <Card>
          <Empty icon="time-outline" text={search ? 'Nothing matches your search.' : 'No transactions yet.'} />
        </Card>
      ) : null}

      {firstOf(history.days, shown).map((d) => (
        <Card key={d.date} style={styles.day}>
          <View style={styles.dayHead}>
            <Text style={styles.date}>{prettyDate(d.date)}</Text>
            {d.spentPaise ? <Text style={styles.dayTotal}>{formatINR(d.spentPaise)} spent</Text> : null}
          </View>
          {d.txns.map((t) => (
            <TxnRow key={t.id} t={t} onPress={() => open(t)} />
          ))}
        </Card>
      ))}

      {history.found > shown ? (
        <Button title={`Show more (${history.found - shown} older)`} variant="outline" onPress={() => setShown(shown + STEP)} />
      ) : null}
    </Page>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <Text style={styles.statN}>{n}</Text>
      <Muted>{label}</Muted>
    </View>
  );
}

const styles = StyleSheet.create({
  total: { fontSize: 24, fontWeight: '800', color: C.ink },
  statN: { fontSize: 18, fontWeight: '800', color: C.ink },
  day: { padding: 0, overflow: 'hidden' },
  dayHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: C.sectionHead,
    paddingHorizontal: S.lg,
    paddingVertical: 10,
  },
  date: { fontSize: 14, fontWeight: '800', color: C.ink },
  dayTotal: { fontSize: 13, fontWeight: '700', color: C.sub },
});
