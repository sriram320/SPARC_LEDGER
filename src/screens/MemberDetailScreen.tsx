import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SettleModal, type SettleRequest } from '../components/SettleModal';
import { TxnRow } from '../components/TxnRow';
import { Avatar, Badge, Button, Card, Empty, ListItem, Muted, Overline, Page, Row, SectionCard } from '../components/ui';
import { LEVEL_NAMES, canRecordSettlement, effectiveLevel } from '../domain/access';
import { memberActivity, pairwiseNet, relationsOf } from '../domain/stats';
import { formatINR } from '../lib/money';
import { ScreenHeader, useNav } from '../navigation';
import { useStore } from '../state/AppStore';
import { useRefresh } from '../state/useRefresh';
import { C, S } from '../theme';
import { COMPANY_ID } from '../types';

/** Drill-down: how much one person owes / is owed by EACH teammate and the Company. */
export function MemberDetailScreen({ memberId }: { memberId: string }) {
  const refresh = useRefresh();
  const { data, balances, nameOf, avatarOf, memberById, meId, perms } = useStore();
  const { push } = useNav();
  const [req, setReq] = useState<SettleRequest | null>(null);
  const m = memberById(memberId);
  const isMe = memberId === meId;
  /** Members and viewers only see their OWN position with the Company. */
  const showCompany = perms.isAdmin || isMe;
  const canSettle = (fromId: string, toId: string) => canRecordSettlement(fromId, toId, meId, perms.level);
  const pairs = useMemo(() => pairwiseNet(data.transactions), [data.transactions]);
  const relations = relationsOf(memberId, pairs);
  const people = relations.filter((r) => r.otherId !== COMPANY_ID);
  const company = relations.find((r) => r.otherId === COMPANY_ID);
  const activity = useMemo(() => memberActivity(memberId, data.transactions), [memberId, data.transactions]);
  const net = balances.memberNet[memberId] ?? 0;
  const simplified = balances.transfers.filter((t) => t.fromId === memberId || t.toId === memberId);
  const entries = data.transactions
    .filter((t) => t.paidById === memberId || t.shares.some((s) => s.memberId === memberId))
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
    .slice(0, 20);

  if (!m) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <ScreenHeader title="Member" />
        <Empty text="Member not found." />
      </View>
    );
  }
  const owedTotal = people.filter((r) => r.amountPaise > 0).reduce((a, r) => a + r.amountPaise, 0);
  const oweTotal = people.filter((r) => r.amountPaise < 0).reduce((a, r) => a - r.amountPaise, 0);

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScreenHeader
        title={m.name}
        right={
          perms.isAdmin ? (
            <Button title="Access" small variant="ghost" onPress={() => push({ name: 'admin' })} />
          ) : isMe ? (
            <Button title="Edit" small variant="ghost" onPress={() => push({ name: 'profile' })} />
          ) : undefined
        }
      />
      <Page onRefresh={refresh}>
        <Card>
          <Row style={{ gap: 14 }}>
            <Avatar {...avatarOf(m.id)} size={56} />
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>
                {m.name}
                {isMe ? ' (you)' : ''}
              </Text>
              <Row style={{ gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                <Badge
                  kind={effectiveLevel(m) === 1 ? 'company' : 'personal'}
                  text={m.isOwner ? 'OWNER' : m.status !== 'ACTIVE' ? m.status : LEVEL_NAMES[m.level].toUpperCase()}
                />
                {m.accounts.map((a) => (
                  <Badge key={a} kind="settlement" text={a.toUpperCase()} />
                ))}
              </Row>
            </View>
          </Row>
          <View style={styles.statRow}>
            <Stat label="Owes teammates" value={formatINR(oweTotal)} color={oweTotal ? C.neg : C.sub} />
            <Stat label="Teammates owe" value={formatINR(owedTotal)} color={owedTotal ? C.pos : C.sub} />
            {showCompany ? (
              <Stat
                label={company && company.amountPaise > 0 ? 'Company owes' : 'Owes Company'}
                value={formatINR(Math.abs(company?.amountPaise ?? 0))}
                color={company ? (company.amountPaise > 0 ? C.company : C.neg) : C.sub}
              />
            ) : null}
          </View>
          <Muted style={{ textAlign: 'center', marginTop: S.sm }}>
            Net with team: {net === 0 ? 'settled' : `${formatINR(net, { signed: true })} (${net > 0 ? 'gets back' : 'owes'})`}
          </Muted>
        </Card>

        <SectionCard title="With each person" subtitle="Direct balances from shared bills" icon="people" iconColor={C.accent}>
          {people.length === 0 ? <Empty icon="checkmark-circle-outline" text={`${m.name} is square with everyone.`} /> : null}
          {people.map((r) => {
            const theyOwe = r.amountPaise > 0; // other owes this member
            return (
              <View key={r.otherId} style={styles.relRow}>
                <Avatar {...avatarOf(r.otherId)} size={32} />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={styles.relText}>
                    {theyOwe ? `${nameOf(r.otherId)} owes ${m.name}` : `${m.name} owes ${nameOf(r.otherId)}`}
                  </Text>
                  <Text style={[styles.relAmt, { color: theyOwe ? C.pos : C.neg }]}>{formatINR(Math.abs(r.amountPaise))}</Text>
                </View>
                {canSettle(theyOwe ? r.otherId : memberId, theyOwe ? memberId : r.otherId) ? (
                  <Button
                    title="Settle"
                    small
                    variant="outline"
                    onPress={() =>
                      setReq(
                        theyOwe
                          ? { fromId: r.otherId, toId: memberId, amountPaise: r.amountPaise }
                          : { fromId: memberId, toId: r.otherId, amountPaise: -r.amountPaise },
                      )
                    }
                  />
                ) : null}
              </View>
            );
          })}
        </SectionCard>

        {showCompany ? (
        <SectionCard title="With the Company" icon="business" iconColor={C.company}>
          {!company ? (
            <Empty icon="business-outline" text="Nothing outstanding with the Company." />
          ) : (
            <View style={styles.relRow}>
              <Avatar id={COMPANY_ID} name="Company" size={32} />
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={styles.relText}>
                  {company.amountPaise > 0 ? `Company owes ${m.name}` : `${m.name} owes the Company`}
                </Text>
                <Text style={[styles.relAmt, { color: company.amountPaise > 0 ? C.company : C.neg }]}>
                  {formatINR(Math.abs(company.amountPaise))}
                </Text>
              </View>
              {perms.isAdmin ? (
                <Button
                  title={company.amountPaise > 0 ? 'Reimbursed' : 'Recovered'}
                  small
                  variant="outline"
                  onPress={() =>
                    setReq(
                      company.amountPaise > 0
                        ? { fromId: COMPANY_ID, toId: memberId, amountPaise: company.amountPaise }
                        : { fromId: memberId, toId: COMPANY_ID, amountPaise: -company.amountPaise },
                    )
                  }
                />
              ) : null}
            </View>
          )}
        </SectionCard>
        ) : null}

        {simplified.length ? (
          <Card>
            <Overline color={C.sub}>Fastest way to settle (simplified)</Overline>
            {simplified.map((t) => (
              <Text key={`${t.fromId}${t.toId}`} style={[styles.relText, { marginTop: 6 }]}>
                {nameOf(t.fromId)} → {nameOf(t.toId)}: <Text style={{ fontWeight: '800' }}>{formatINR(t.amountPaise)}</Text>
              </Text>
            ))}
          </Card>
        ) : null}

        <SectionCard title="Spending" icon="wallet" iconColor={C.personal}>
          <ListItem icon="wallet" iconColor={C.personal} title="Paid from personal account" right={formatINR(activity.paidPersonal)} />
          {perms.isAdmin ? (
            <ListItem icon="card" iconColor={C.company} title="Paid from company account" right={formatINR(activity.paidCompany)} />
          ) : null}
          <ListItem icon="pie-chart" iconColor={C.accent} title="Own share of bills" subtitle={`${activity.entries} entries involve ${m.name}`} right={formatINR(activity.consumed)} />
        </SectionCard>

        <SectionCard title="Recent entries" icon="list" iconColor={C.sub} initiallyOpen={false}>
          {entries.length === 0 ? <Empty text="No entries yet." /> : null}
          {entries.map((t) => (
            <TxnRow key={t.id} t={t} onPress={t.entryType === 'EXPENSE' ? () => push({ name: 'add', editId: t.id }) : undefined} />
          ))}
        </SectionCard>
      </Page>
      <SettleModal req={req} onClose={() => setReq(null)} />
    </View>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text style={{ fontSize: 17, fontWeight: '800', color }}>{value}</Text>
      <Text style={{ fontSize: 11, color: C.sub, marginTop: 2, textAlign: 'center' }}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  name: { fontSize: 22, fontWeight: '800', color: C.ink },
  statRow: { flexDirection: 'row', marginTop: S.lg, paddingTop: S.md, borderTopWidth: 1, borderTopColor: C.line },
  relRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: S.lg, paddingVertical: 11, borderTopWidth: 1, borderTopColor: C.line },
  relText: { fontSize: 14, color: C.ink },
  relAmt: { fontSize: 17, fontWeight: '800', marginTop: 1 },
});
