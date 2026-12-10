import React, { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useToast } from '../components/Toast';
import { Button, Card, Chip, ChipRow, Field, Icon, Muted, Overline, Page, ProgressBar, Row, Segmented } from '../components/ui';
import { budgetUsage, describeBudget } from '../domain/budget';
import { monthBounds } from '../domain/stats';
import { isValidDate, toDateStr } from '../lib/dates';
import { formatINR, paiseToInput, toPaise } from '../lib/money';
import { ScreenHeader } from '../navigation';
import { useStore } from '../state/AppStore';
import { C, S, categoryColor } from '../theme';
import type { Budget, BudgetFunding, BudgetPeriod } from '../types';

interface Draft {
  name: string;
  amount: string;
  category: string;
  funding: BudgetFunding;
  period: BudgetPeriod;
  startDate: string;
  endDate: string;
  active: boolean;
}

export function BudgetsScreen() {
  const { data, categories, saveBudget, perms } = useStore();
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const today = toDateStr();
  const month = monthBounds(today);
  const blank: Draft = {
    name: 'Monthly team budget',
    amount: '',
    category: '',
    funding: 'ALL',
    period: 'MONTHLY',
    startDate: month.start,
    endDate: month.end,
    active: true,
  };
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [d, setD] = useState<Draft>(blank);

  const start = (b?: Budget) => {
    if (!b) {
      setEditing('new');
      setD(blank);
      return;
    }
    setEditing(b.id);
    setD({
      name: b.name,
      amount: paiseToInput(b.amountPaise),
      category: b.category,
      funding: b.funding,
      period: b.period,
      startDate: b.startDate || month.start,
      endDate: b.endDate || month.end,
      active: b.active,
    });
  };

  const save = async () => {
    const amountPaise = toPaise(d.amount);
    if (!d.name.trim()) return toast('Give the budget a name', 'err');
    if (!amountPaise) return toast('Enter the budget amount', 'err');
    if (d.period === 'CUSTOM' && (!isValidDate(d.startDate) || !isValidDate(d.endDate) || d.startDate > d.endDate)) {
      return toast('Enter a valid date range (YYYY-MM-DD)', 'err');
    }
    setBusy(true);
    try {
      await saveBudget(
      {
        name: d.name.trim(),
        amountPaise,
        category: d.category,
        funding: d.funding,
        period: d.period,
        startDate: d.period === 'CUSTOM' ? d.startDate : '',
        endDate: d.period === 'CUSTOM' ? d.endDate : '',
        active: d.active,
      },
      editing && editing !== 'new' ? editing : undefined,
      );
      toast('Budget saved to the sheet’s “Budgets” tab', 'ok');
      setEditing(null);
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const form = (
    <View style={{ marginTop: S.md }}>
      <Field label="Name" value={d.name} onChangeText={(name) => setD({ ...d, name })} placeholder="e.g. December food budget" />
      <Field label="Amount" prefix="₹" value={d.amount} onChangeText={(amount) => setD({ ...d, amount })} keyboardType="decimal-pad" placeholder="50000" />
      <Text style={styles.label}>Category</Text>
      <ChipRow>
        <Chip label="All" selected={!d.category} onPress={() => setD({ ...d, category: '' })} />
        {categories.map((c) => (
          <Chip key={c} label={c} color={categoryColor(c)} selected={d.category === c} onPress={() => setD({ ...d, category: c })} />
        ))}
      </ChipRow>
      <Text style={[styles.label, { marginTop: S.md }]}>Counts</Text>
      <Segmented
        value={d.funding}
        onChange={(funding) => setD({ ...d, funding })}
        options={[
          { value: 'ALL', label: 'All spend' },
          { value: 'COMPANY', label: 'Company', sub: 'sponsored' },
          { value: 'PERSONAL', label: 'Personal', sub: 'member shares' },
        ]}
      />
      <Text style={[styles.label, { marginTop: S.md }]}>Period</Text>
      <Segmented
        value={d.period}
        onChange={(period) => setD({ ...d, period })}
        options={[
          { value: 'MONTHLY', label: 'Every month' },
          { value: 'CUSTOM', label: 'Date range', sub: 'trip / project' },
        ]}
      />
      {d.period === 'CUSTOM' ? (
        <Row style={{ gap: 10, marginTop: S.md }}>
          <Field label="From" value={d.startDate} onChangeText={(startDate) => setD({ ...d, startDate })} placeholder="YYYY-MM-DD" style={{ flex: 1 }} />
          <Field label="To" value={d.endDate} onChangeText={(endDate) => setD({ ...d, endDate })} placeholder="YYYY-MM-DD" style={{ flex: 1 }} />
        </Row>
      ) : null}
      {editing !== 'new' ? (
        <Row style={{ gap: 10, marginVertical: S.md }}>
          <Text style={{ flex: 1, fontSize: 15, fontWeight: '700', color: C.ink }}>Active</Text>
          <Switch value={d.active} onValueChange={(active) => setD({ ...d, active })} trackColor={{ true: C.pos, false: C.lineStrong }} thumbColor={C.white} />
        </Row>
      ) : null}
      <Row style={{ gap: 8, marginTop: S.md }}>
        <Button title="Cancel" variant="outline" style={{ flex: 1 }} onPress={() => setEditing(null)} />
        <Button title="Save budget" style={{ flex: 2 }} onPress={save} loading={busy} />
      </Row>
    </View>
  );

  const budgets = [...data.budgets].sort((a, b) => Number(b.active) - Number(a.active));

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScreenHeader title="Budgets" />
      <Page>
        {!perms.isAdmin ? <Muted>Only admins can see and change company budgets.</Muted> : null}
        <Card style={{ backgroundColor: '#FFF7F2' }}>
          <Overline color={C.remaining}>How budgeting works</Overline>
          <Muted style={{ marginTop: 6 }}>
            • <Text style={styles.b}>Monthly</Text> budgets reset on the 1st; <Text style={styles.b}>date-range</Text> budgets cover a trip or project.{'\n'}
            • Limit one <Text style={styles.b}>category</Text> (e.g. Food) or all spend.{'\n'}
            • Track <Text style={styles.b}>all spend</Text>, only the <Text style={styles.b}>company-sponsored</Text> cost, or only what <Text style={styles.b}>members</Text> pay.{'\n'}
            • The first all-category budget drives the “Budget left” ring on the dashboard.{'\n'}
            • Only admins see budgets. Saving needs an internet connection.
          </Muted>
        </Card>

        {perms.isAdmin ? <Card>{editing === 'new' ? (<><Overline>New budget</Overline>{form}</>) : <Button title="Add budget" icon="add" onPress={() => start()} />}</Card> : null}

        {budgets.map((b) => {
          const u = budgetUsage(b, data.transactions, today);
          return (
            <Card key={b.id} style={!b.active ? { opacity: 0.55 } : null}>
              <Pressable onPress={() => (editing === b.id ? setEditing(null) : start(b))}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text style={styles.name}>{b.name}</Text>
                  <Icon name={editing === b.id ? 'chevron-up' : 'create-outline'} size={19} color={C.sub} />
                </Row>
                <Muted style={{ marginBottom: 8 }}>{describeBudget(b)}{b.active ? '' : ' · inactive'}</Muted>
                <ProgressBar ratio={u.ratio} color={b.category ? categoryColor(b.category) : C.remaining} />
                <Row style={{ justifyContent: 'space-between', marginTop: 8 }}>
                  <Text style={styles.small}>
                    Used {formatINR(u.spentPaise)} of {formatINR(b.amountPaise)} ({Math.round(u.ratio * 100)}%)
                  </Text>
                  <Text style={[styles.small, { fontWeight: '800', color: u.over ? C.neg : C.pos }]}>
                    {u.over ? `${formatINR(-u.remainingPaise)} over` : `${formatINR(u.remainingPaise)} left`}
                  </Text>
                </Row>
                <Text style={[styles.small, { color: C.faint, marginTop: 2 }]}>
                  Window {u.start} → {u.end}
                </Text>
              </Pressable>
              {editing === b.id ? form : null}
            </Card>
          );
        })}
      </Page>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 12, fontWeight: '800', color: C.sub, marginBottom: 8, letterSpacing: 0.6, textTransform: 'uppercase' },
  name: { fontSize: 16, fontWeight: '800', color: C.ink },
  small: { fontSize: 12.5, color: C.sub },
  b: { fontWeight: '800', color: C.ink },
});
