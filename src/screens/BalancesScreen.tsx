import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SettleModal, type SettleRequest } from '../components/SettleModal';
import { useToast } from '../components/Toast';
import { TxnRow } from '../components/TxnRow';
import { Avatar, Button, Card, Empty, Icon, ListItem, Muted, Overline, Page, Row, SectionCard, Title } from '../components/ui';
import { canEditTxn, canRecordSettlement } from '../domain/access';
import { formatINR } from '../lib/money';
import { confirmAsync } from '../lib/platform';
import { useNav } from '../navigation';
import { useStore } from '../state/AppStore';
import { useRefresh } from '../state/useRefresh';
import { C, S } from '../theme';
import { COMPANY_ID } from '../types';

export function BalancesScreen() {
  const refresh = useRefresh();
  const { balances, data, activeMembers, nameOf, avatarOf, voidTransaction, meId, perms } = useStore();
  const { push } = useNav();
  const toast = useToast();
  const [req, setReq] = useState<SettleRequest | null>(null);
  const c = balances.company;
  const canSettle = (fromId: string, toId: string) => canRecordSettlement(fromId, toId, meId, perms.level);
  const myCompany = c.positions.find((p) => p.memberId === meId)?.amountPaise ?? 0;
  const settlements = data.transactions
    .filter((t) => t.entryType === 'SETTLEMENT' && t.status === 'ACTIVE')
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
    .slice(0, 15);

  return (
    <Page onRefresh={refresh}>
      <Title>Settle up</Title>
      <Muted>
        Debts are simplified so the team needs the fewest payments.
        {perms.isAdmin ? '' : ' You can mark payments you made or received.'}
      </Muted>

      {/* ------------------------------------------------ who owes whom */}
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <View style={styles.cardHead}>
          <Overline>Who owes whom</Overline>
        </View>
        {balances.transfers.length === 0 ? (
          <Empty icon="checkmark-done-circle-outline" text="All settled — nobody owes anybody." />
        ) : (
          balances.transfers.map((t) => (
            <View key={`${t.fromId}-${t.toId}`} style={styles.transfer}>
              <Row style={{ gap: 8, flex: 1 }}>
                <Avatar {...avatarOf(t.fromId)} size={30} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.transferText}>
                    <Text style={{ fontWeight: '800' }}>{nameOf(t.fromId)}</Text> owes{' '}
                    <Text style={{ fontWeight: '800' }}>{nameOf(t.toId)}</Text>
                  </Text>
                  <Text style={styles.transferAmt}>{formatINR(t.amountPaise)}</Text>
                </View>
              </Row>
              {canSettle(t.fromId, t.toId) ? (
                <Button title="Mark as Settled" small variant="dark" onPress={() => setReq(t)} />
              ) : null}
            </View>
          ))
        )}
      </Card>

      {/* ------------------------------------------------ net balances */}
      <SectionCard title="Net balances" subtitle="+ gets back · − owes (member-to-member)" icon="stats-chart" iconColor={C.personal}>
        {activeMembers.map((m) => {
          const v = balances.memberNet[m.id] ?? 0;
          return (
            <ListItem
              key={m.id}
              avatar={avatarOf(m.id)}
              title={m.id === meId ? `${m.name} (you)` : m.name}
              right={v === 0 ? '₹0' : formatINR(v, { signed: true })}
              rightColor={v > 0 ? C.pos : v < 0 ? C.neg : C.sub}
              rightSub={v > 0 ? 'gets back' : v < 0 ? 'owes' : 'settled'}
              onPress={() => push({ name: 'member', memberId: m.id })}
            />
          );
        })}
      </SectionCard>

      {/* ------------------------------------------------ me and the company (members) */}
      {!perms.isAdmin ? (
        <Card>
          <Row style={{ gap: 8 }}>
            <Avatar id={COMPANY_ID} name="Company" size={30} />
            <View style={{ flex: 1 }}>
              <Text style={styles.transferText}>
                {myCompany > 0 ? 'The Company owes you' : myCompany < 0 ? 'You owe the Company' : 'You and the Company are square'}
              </Text>
              {myCompany ? (
                <Text style={[styles.transferAmt, { color: myCompany > 0 ? C.company : C.neg }]}>{formatINR(Math.abs(myCompany))}</Text>
              ) : null}
            </View>
          </Row>
          <Muted style={{ marginTop: 6 }}>Payments to or from the Company are recorded by an admin.</Muted>
        </Card>
      ) : null}

      {/* ------------------------------------------------ company accountability (admins) */}
      {perms.isAdmin ? (
      <Card style={{ borderWidth: 1.5, borderColor: '#E3CBEA' }}>
        <Row style={{ gap: 8, marginBottom: S.sm }}>
          <Avatar id={COMPANY_ID} name="Company" size={30} />
          <Text style={styles.coTitle}>Company accountability</Text>
        </Row>
        <Metric n="1" label="Spent directly from Company account(s)" value={c.companyAccountSpendPaise} sub={`${c.companyAccountCount} bill(s)`} />
        {c.byHolder.map((h) => (
          <Metric key={h.memberId} label={`   via ${nameOf(h.memberId)}${h.label ? ` · ${h.label}` : ''}`} value={h.amountPaise} small />
        ))}
        <Metric n="2" label="Company-sponsored, paid via Personal accounts (reimbursable)" value={c.sponsoredViaPersonalPaise} sub={`${c.sponsoredViaPersonalCount} bill(s)`} />
        <Metric label="   Reimbursed so far" value={c.reimbursedPaise} small />
        <Metric label="   Outstanding reimbursements" value={c.outstandingReimbursementPaise} small strong />
        <View style={styles.sep} />
        <Metric label="Total company-sponsored (company cost)" value={c.totalSponsoredPaise} />
        <Metric label="Member shares on Company-paid bills (recoverable)" value={c.recoverablePaise} />
        <Metric label="   Outstanding recoveries" value={c.outstandingRecoveryPaise} small strong />

        <Text style={[styles.posHead, { marginTop: S.md }]}>Company ↔ member positions</Text>
        {c.positions.length === 0 ? <Muted>Nothing outstanding with the Company.</Muted> : null}
        {c.positions.map((p) => {
          const companyOwes = p.amountPaise > 0;
          return (
            <Row key={p.memberId} style={styles.position}>
              <View style={{ flex: 1 }}>
                <Text style={styles.transferText}>
                  {companyOwes ? `Company owes ${nameOf(p.memberId)}` : `${nameOf(p.memberId)} owes the Company`}
                </Text>
                <Text style={[styles.transferAmt, { color: companyOwes ? C.company : C.neg }]}>
                  {formatINR(Math.abs(p.amountPaise))}
                </Text>
              </View>
              <Button
                small
                variant="outline"
                title={companyOwes ? 'Mark reimbursed' : 'Mark recovered'}
                onPress={() =>
                  setReq(
                    companyOwes
                      ? { fromId: COMPANY_ID, toId: p.memberId, amountPaise: p.amountPaise }
                      : { fromId: p.memberId, toId: COMPANY_ID, amountPaise: -p.amountPaise },
                  )
                }
              />
            </Row>
          );
        })}
      </Card>
      ) : null}

      {/* ------------------------------------------------ history */}
      <SectionCard title="Settlement history" subtitle="Tap one you recorded to undo it" icon="time" iconColor={C.sub} initiallyOpen={false}>
        {settlements.length === 0 ? <Empty text="No settlements recorded yet." /> : null}
        {settlements.map((t) => (
          <TxnRow
            key={t.id}
            t={t}
            onPress={!canEditTxn(t, meId, perms.level) ? undefined : async () => {
              const ok = await confirmAsync('Undo this settlement?', `${t.description} — ${formatINR(t.totalPaise)}`, 'Undo', true);
              if (ok) {
                voidTransaction(t.id);
                toast('Settlement undone', 'ok');
              }
            }}
          />
        ))}
      </SectionCard>

      <Row style={{ gap: 6, justifyContent: 'center' }}>
        <Icon name="information-circle-outline" size={15} color={C.faint} />
        <Muted>Settlements upload to the sheet like any other entry.</Muted>
      </Row>

      <SettleModal req={req} onClose={() => setReq(null)} />
    </Page>
  );
}

function Metric({
  n,
  label,
  value,
  sub,
  small,
  strong,
}: {
  n?: string;
  label: string;
  value: number;
  sub?: string;
  small?: boolean;
  strong?: boolean;
}) {
  return (
    <Row style={{ paddingVertical: small ? 3 : 6, alignItems: 'flex-start' }}>
      {n ? <Text style={styles.metricN}>{n}</Text> : null}
      <Text style={[styles.metricLabel, small && { color: C.sub, fontSize: 13 }]}>{label}</Text>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={[styles.metricValue, small && { fontSize: 13 }, strong && { color: C.company }]}>{formatINR(value)}</Text>
        {sub ? <Text style={{ fontSize: 11, color: C.sub }}>{sub}</Text> : null}
      </View>
    </Row>
  );
}

const styles = StyleSheet.create({
  cardHead: { paddingHorizontal: S.lg, paddingVertical: 12, backgroundColor: C.sectionHead },
  transfer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: S.lg,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  transferText: { fontSize: 14, color: C.ink },
  transferAmt: { fontSize: 18, fontWeight: '800', color: C.neg, marginTop: 1 },
  coTitle: { fontSize: 17, fontWeight: '800', color: C.company },
  metricN: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: C.companySoft,
    color: C.company,
    textAlign: 'center',
    fontWeight: '800',
    fontSize: 12,
    lineHeight: 20,
    marginRight: 8,
    overflow: 'hidden',
  },
  metricLabel: { flex: 1, fontSize: 14, color: C.ink, paddingRight: 8 },
  metricValue: { fontSize: 15, fontWeight: '800', color: C.ink },
  sep: { height: 1, backgroundColor: C.line, marginVertical: 8 },
  posHead: { fontSize: 12, fontWeight: '800', color: C.sub, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 4 },
  position: { paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.line, gap: 8 },
});
