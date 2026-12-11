import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { Ring, compactINR } from '../components/Ring';
import { SyncCard } from '../components/SyncCard';
import { TxnRow } from '../components/TxnRow';
import {
  Avatar,
  Card,
  Empty,
  Icon,
  IconButton,
  ListItem,
  Muted,
  Overline,
  Page,
  ProgressBar,
  Row,
  SectionCard,
  Segmented,
} from '../components/ui';
import { budgetUsage, describeBudget, primaryBudget } from '../domain/budget';
import { inPeriod, myStats, pairwiseNet, periodLabel, relationsOf, shiftRef, spendStats, type PeriodMode } from '../domain/stats';
import { toDateStr } from '../lib/dates';
import { formatINR } from '../lib/money';
import { isWeb } from '../lib/platform';
import { useNav, type DashboardView } from '../navigation';
import { useStore } from '../state/AppStore';
import { useRefresh } from '../state/useRefresh';
import { C, MAX_WIDTH, S, categoryColor, categoryIcon } from '../theme';
import { COMPANY_ID, SETTLEMENT_CATEGORY, type Transaction } from '../types';

/**
 * Each level sees a different dashboard:
 *   Admin            → two tabs, side by side: Personal (the same one members have), then Company
 *                      (personal + company spending, budgets, company accountability)
 *   Member / Viewer  → only their own and member-to-member figures (no company budget or totals)
 */
export function DashboardScreen() {
  const { perms } = useStore();
  return perms.isAdmin ? <AdminDashboards /> : <PersonalDashboard />;
}


/**
 * Web: swiping right on the first tab would make the browser go back a page and
 * leave the app. keepGesturesInApp() asks it not to; this makes sure.
 */
function useNoSwipeBack(pager: React.RefObject<ScrollViewInstance | null>) {
  useEffect(() => {
    if (!isWeb) return;
    const el = pager.current?.getScrollableNode() as unknown as HTMLElement | undefined;
    if (!el) return;
    let start: { x: number; y: number } | null = null;
    let blocked = false;
    const begin = (e: TouchEvent) => {
      const t = e.touches[0];
      blocked = false;
      start = t && e.touches.length === 1 && el.scrollLeft <= 0 ? { x: t.clientX, y: t.clientY } : null;
    };
    const move = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!start || !t) return;
      const dx = t.clientX - start.x;
      if (dx > 0 && dx > Math.abs(t.clientY - start.y)) blocked = true;
      if (blocked && e.cancelable) e.preventDefault();
    };
    el.addEventListener('touchstart', begin, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    return () => {
      el.removeEventListener('touchstart', begin);
      el.removeEventListener('touchmove', move);
    };
  }, [pager]);
}

const VIEWS: DashboardView[] = ['personal', 'company'];

/** Personal | Company: tap a tab, or swipe left and right. */
function AdminDashboards() {
  const { dashboard, setDashboard } = useNav();
  const pager = useRef<ScrollViewInstance>(null);
  useNoSwipeBack(pager);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const width = size.width;
  /** Where it is scrolling to by itself: the pages passed on the way don't count. */
  const target = useRef<number | null>(null);
  /** The page on screen. */
  const shown = useRef<DashboardView>('personal');

  // First layout, coming back to the dashboard, or a resized window: show the chosen one.
  useEffect(() => {
    if (!width) return;
    shown.current = dashboard;
    pager.current?.scrollTo({ x: VIEWS.indexOf(dashboard) * width, animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width]);

  // A tab was tapped, or "back" was pressed: slide there.
  useEffect(() => {
    if (!width || shown.current === dashboard) return;
    shown.current = dashboard;
    target.current = VIEWS.indexOf(dashboard);
    pager.current?.scrollTo({ x: target.current * width, animated: true });
  }, [dashboard, width]);

  const scrolled = (x: number) => {
    if (!width) return;
    if (target.current !== null) {
      if (Math.abs(x - target.current * width) < 2) target.current = null;
      return;
    }
    const view = VIEWS[Math.round(x / width)];
    if (!view || view === shown.current) return;
    shown.current = view;
    setDashboard(view);
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.tabs}>
        <View style={styles.tabsInner}>
          <Segmented<DashboardView>
            value={dashboard}
            onChange={setDashboard}
            activeColor={C.accent}
            options={[
              { value: 'personal', label: 'Personal' },
              { value: 'company', label: 'Company' },
            ]}
          />
        </View>
      </View>
      <View style={{ flex: 1 }} onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
        <ScrollView
          ref={pager}
          horizontal
          pagingEnabled
          style={{ flex: 1 }}
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onTouchStart={() => {
            target.current = null;
          }}
          onScroll={(e) => scrolled(e.nativeEvent.contentOffset.x)}
        >
          {/* each one a direct child: the pager makes a page of every child */}
          <View style={size}>{width ? <PersonalDashboard /> : null}</View>
          <View style={size}>{width ? <CompanyDashboard /> : null}</View>
        </ScrollView>
      </View>
    </View>
  );
}

// ====================================================================== company (admins)

function CompanyDashboard() {
  const refresh = useRefresh();
  const { data, meId, activeMembers, balances, nameOf, avatarOf, categories } = useStore();
  const { push, setTab } = useNav();
  const today = toDateStr();
  const [mode, setMode] = useState<PeriodMode>('DAY');
  const [ref, setRef] = useState(today);
  const [page, setPage] = useState(0);
  const [pageW, setPageW] = useState(0);
  const pager = useRef<ScrollViewInstance>(null);

  const stats = useMemo(() => spendStats(data.transactions, mode, ref), [data.transactions, mode, ref]);
  const budget = primaryBudget(data.budgets);
  const budgetRef = mode === 'ALL' ? today : ref;
  const usage = budget ? budgetUsage(budget, data.transactions, budgetRef) : null;
  const pairs = useMemo(() => pairwiseNet(data.transactions), [data.transactions]);

  const periodTxns = useMemo(
    () =>
      data.transactions
        .filter((t) => inPeriod(t.date, mode, ref))
        .sort((a, b) => (b.date + b.time + b.createdAt).localeCompare(a.date + a.time + a.createdAt)),
    [data.transactions, mode, ref],
  );
  const grouped = useMemo(() => {
    const map = new Map<string, Transaction[]>();
    for (const t of periodTxns) {
      const key = t.entryType === 'SETTLEMENT' ? SETTLEMENT_CATEGORY : t.category || 'Other';
      map.set(key, [...(map.get(key) ?? []), t]);
    }
    return map;
  }, [periodTxns]);
  const catOrder = [
    ...categories,
    ...[...grouped.keys()].filter((k) => !categories.includes(k) && k !== SETTLEMENT_CATEGORY),
    ...(grouped.has(SETTLEMENT_CATEGORY) ? [SETTLEMENT_CATEGORY] : []),
  ];

  const segs = (m: Record<string, number>) =>
    Object.entries(m).map(([cat, value]) => ({ value, color: categoryColor(cat) }));
  const legendCats = Object.keys(stats.totalByCategory);

  const goPage = (i: number) => {
    setPage(i);
    pager.current?.scrollTo({ x: i * pageW, animated: true });
  };

  const openEntry = (t: Transaction) =>
    t.entryType === 'EXPENSE' ? push({ name: 'add', editId: t.id }) : setTab('settle');

  return (
    <Page onRefresh={refresh}>
      {/* ---------------------------------------------------------- summary card */}
      <Card style={{ paddingHorizontal: S.md }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <IconButton name="today-outline" label="Jump to today" onPress={() => setRef(today)} />
          <Row style={{ gap: 4 }}>
            <IconButton name="chevron-back" label="Previous" onPress={() => setRef(shiftRef(mode, ref, -1))} />
            <Text style={styles.period}>{periodLabel(mode, ref, today)}</Text>
            <IconButton name="chevron-forward" label="Next" onPress={() => setRef(shiftRef(mode, ref, 1))} />
          </Row>
          <Row>
            <IconButton name="add" label="Add expense" onPress={() => push({ name: 'add' })} />
            <IconButton name="ellipsis-horizontal-circle-outline" label="More" onPress={() => setTab('more')} />
          </Row>
        </Row>

        <View style={{ paddingHorizontal: S.sm, marginTop: 6 }}>
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: 'DAY', label: 'Day' },
              { value: 'MONTH', label: 'Month' },
              { value: 'ALL', label: 'All' },
            ]}
          />
        </View>

        <Row style={{ justifyContent: 'space-between', marginTop: S.md, paddingHorizontal: S.sm }}>
          <Pressable onPress={() => goPage((page + 1) % 3)}>
            <Row>
              <Overline>Spend summary</Overline>
              <Icon name="chevron-forward" size={14} color={C.personal} />
            </Row>
          </Pressable>
          <Pressable onPress={() => push({ name: 'budgets' })}>
            <Row style={{ gap: 4 }}>
              <Overline>Budget</Overline>
              <Icon name="options-outline" size={15} color={C.ink} />
            </Row>
          </Pressable>
        </Row>

        <View onLayout={(e) => setPageW(e.nativeEvent.layout.width)} style={{ marginTop: S.md }}>
          <ScrollView
            ref={pager}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={16}
            onScroll={(e) => pageW && setPage(Math.round(e.nativeEvent.contentOffset.x / pageW))}
          >
            {/* page 1: the three rings */}
            <View style={[styles.page, { width: pageW || 320 }]}>
              <Row style={{ justifyContent: 'space-around' }}>
                <Ring
                  segments={segs(stats.personalByCategory)}
                  total={Math.max(stats.totalPaise, 1)}
                  centerTop={compactINR(stats.personalCostPaise)}
                  centerBottom="members"
                  label="Personal"
                  labelColor={C.personal}
                />
                <Ring
                  segments={segs(stats.companyByCategory)}
                  total={Math.max(stats.totalPaise, 1)}
                  centerTop={compactINR(stats.companyCostPaise)}
                  centerBottom="company"
                  label="Company"
                  labelColor={C.company}
                />
                <Pressable onPress={() => push({ name: 'budgets' })}>
                  {usage ? (
                    <Ring
                      segments={[{ value: Math.max(0, usage.remainingPaise), color: usage.over ? C.neg : C.remaining }]}
                      total={usage.budget.amountPaise}
                      centerTop={compactINR(usage.remainingPaise)}
                      centerBottom={usage.over ? 'over!' : `of ${compactINR(usage.budget.amountPaise)}`}
                      label="Budget left"
                      labelColor={usage.over ? C.neg : C.remaining}
                    />
                  ) : (
                    <Ring segments={[]} centerTop="Set" centerBottom="a budget" label="Budget" labelColor={C.remaining} />
                  )}
                </Pressable>
              </Row>
              <View style={styles.legend}>
                {legendCats.length === 0 ? (
                  <Muted>No spend in this period yet — tap ＋ to log one.</Muted>
                ) : (
                  legendCats.map((c) => (
                    <Row key={c} style={{ gap: 4 }}>
                      <View style={[styles.dot, { backgroundColor: categoryColor(c) }]} />
                      <Text style={styles.legendText}>{c}</Text>
                    </Row>
                  ))
                )}
              </View>
            </View>

            {/* page 2: where the money came from */}
            <View style={[styles.page, { width: pageW || 320, paddingHorizontal: S.md }]}>
              <Text style={styles.big}>{formatINR(stats.totalPaise)}</Text>
              <Muted style={{ textAlign: 'center', marginBottom: S.md }}>
                overall spend · {stats.count} bill{stats.count === 1 ? '' : 's'}
              </Muted>
              <Bar label="Paid from Company account" value={stats.paidFromCompanyPaise} total={stats.totalPaise} color={C.company} />
              <Bar label="Paid from Personal accounts" value={stats.paidFromPersonalPaise} total={stats.totalPaise} color={C.personal} />
              <Bar label="Company-sponsored (company cost)" value={stats.companyCostPaise} total={stats.totalPaise} color={C.sponsor} />
            </View>

            {/* page 3: by category */}
            <View style={[styles.page, { width: pageW || 320, paddingHorizontal: S.md }]}>
              {legendCats.length === 0 ? (
                <Muted style={{ textAlign: 'center', marginTop: S.xl }}>No categories in this period.</Muted>
              ) : (
                legendCats
                  .sort((a, b) => stats.totalByCategory[b] - stats.totalByCategory[a])
                  .slice(0, 6)
                  .map((c) => (
                    <Bar
                      key={c}
                      label={`${c} · ${stats.countByCategory[c]}`}
                      value={stats.totalByCategory[c]}
                      total={stats.totalPaise}
                      color={categoryColor(c)}
                    />
                  ))
              )}
            </View>
          </ScrollView>
        </View>

        <Row style={{ justifyContent: 'center', gap: 10, marginTop: S.sm }}>
          <IconButton name="chevron-back" size={16} color={C.faint} onPress={() => goPage(Math.max(0, page - 1))} />
          {[0, 1, 2].map((i) => (
            <Pressable key={i} onPress={() => goPage(i)} hitSlop={6}>
              <View style={[styles.pageDot, page === i && { backgroundColor: C.ink, width: 8, height: 8 }]} />
            </Pressable>
          ))}
          <IconButton name="chevron-forward" size={16} color={C.faint} onPress={() => goPage(Math.min(2, page + 1))} />
        </Row>
      </Card>

      <SyncCard />

      {/* ---------------------------------------------------------- people */}
      <SectionCard
        title="Who owes what"
        subtitle="Tap a person to see what they owe each teammate & the Company"
        icon="people"
        iconColor={C.accent}
      >
        {activeMembers.length <= 1 ? <Empty icon="people-outline" text="Share the organisation code (More → Admin panel) and approve people as they ask to join." /> : null}
        {activeMembers.map((m) => {
          const net = balances.memberNet[m.id] ?? 0;
          const co = balances.company.positions.find((p) => p.memberId === m.id)?.amountPaise ?? 0;
          const owesTo = relationsOf(m.id, pairs)
            .filter((r) => r.amountPaise < 0)
            .slice(0, 2)
            .map((r) => `${nameOf(r.otherId)} ${formatINR(-r.amountPaise)}`);
          const parts = [
            owesTo.length ? `owes ${owesTo.join(', ')}` : net > 0 ? `gets back ${formatINR(net)}` : 'settled with team',
            co > 0 ? `Company owes ${formatINR(co)}` : co < 0 ? `owes Company ${formatINR(-co)}` : '',
          ].filter(Boolean);
          return (
            <ListItem
              key={m.id}
              avatar={avatarOf(m.id)}
              title={`${m.name}${m.id === meId ? ' (you)' : ''}`}
              subtitle={parts.join(' · ')}
              right={net === 0 ? '₹0' : formatINR(net, { signed: true })}
              rightColor={net > 0 ? C.pos : net < 0 ? C.neg : C.sub}
              rightSub={net > 0 ? 'gets back' : net < 0 ? 'owes' : 'settled'}
              onPress={() => push({ name: 'member', memberId: m.id })}
            />
          );
        })}
        <ListItem
          avatar={{ id: COMPANY_ID, name: 'Company' }}
          title="Company"
          subtitle={`owes members ${formatINR(sumPos(balances.company.positions))} · members owe it ${formatINR(sumNeg(balances.company.positions))}`}
          right={formatINR(balances.company.companyAccountSpendPaise)}
          rightSub="paid from Co. a/c"
          onPress={() => setTab('settle')}
        />
      </SectionCard>

      {/* ---------------------------------------------------------- company vs personal */}
      <SectionCard
        title="Company vs Personal"
        subtitle={`${periodLabel(mode, ref, today)} · ${formatINR(stats.totalPaise)} overall`}
        icon="business"
        iconColor={C.company}
      >
        <ListItem icon="business" iconColor={C.company} title="Company expenditure" subtitle="Company-sponsored portions (company cost)" right={formatINR(stats.companyCostPaise)} onPress={() => setTab('settle')} />
        <ListItem icon="person" iconColor={C.personal} title="Personal expenditure" subtitle="Shares borne by members" right={formatINR(stats.personalCostPaise)} />
        <ListItem icon="card" iconColor={C.company} title="Paid from Company account" subtitle="Direct company-account spend" right={formatINR(stats.paidFromCompanyPaise)} />
        <ListItem icon="wallet" iconColor={C.personal} title="Paid from Personal accounts" subtitle="Bank / UPI of members" right={formatINR(stats.paidFromPersonalPaise)} />
        <ListItem icon="return-down-back" iconColor={C.warn} title="Reimbursements outstanding" subtitle="Company still owes members (all time)" right={formatINR(balances.company.outstandingReimbursementPaise)} onPress={() => setTab('settle')} />
        <ListItem icon="return-down-forward" iconColor={C.warn} title="Recoveries outstanding" subtitle="Members still owe the Company (all time)" right={formatINR(balances.company.outstandingRecoveryPaise)} onPress={() => setTab('settle')} />
      </SectionCard>

      {/* ---------------------------------------------------------- budgets */}
      <SectionCard
        title="Budgets"
        subtitle={data.budgets.filter((b) => b.active).length ? 'What we have and how much is used' : 'No budget set yet'}
        onAdd={() => push({ name: 'budgets' })}
      >
        {data.budgets.filter((b) => b.active).length === 0 ? (
          <Empty icon="wallet-outline" text="Set a monthly or trip budget to track how much is left." />
        ) : (
          data.budgets
            .filter((b) => b.active)
            .map((b) => {
              const u = budgetUsage(b, data.transactions, budgetRef);
              return (
                <Pressable key={b.id} onPress={() => push({ name: 'budgets' })} style={styles.budgetRow}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text style={styles.budgetName}>{b.name}</Text>
                    <Text style={[styles.budgetAmt, { color: u.over ? C.neg : C.ink }]}>
                      {u.over ? `${formatINR(-u.remainingPaise)} over` : `${formatINR(u.remainingPaise)} left`}
                    </Text>
                  </Row>
                  <Muted style={{ marginBottom: 6 }}>
                    {describeBudget(b)} · {formatINR(u.spentPaise)} of {formatINR(b.amountPaise)}
                  </Muted>
                  <ProgressBar ratio={u.ratio} color={b.category ? categoryColor(b.category) : C.remaining} />
                </Pressable>
              );
            })
        )}
      </SectionCard>

      {/* ---------------------------------------------------------- entries by category */}
      {catOrder.map((cat) => {
        const list = grouped.get(cat) ?? [];
        const active = list.filter((t) => t.status === 'ACTIVE');
        const total = active.reduce((a, t) => a + t.totalPaise, 0);
        const sponsored = active.reduce((a, t) => a + (t.entryType === 'EXPENSE' ? t.sponsoredPaise : 0), 0);
        const isSettle = cat === SETTLEMENT_CATEGORY;
        return (
          <SectionCard
            // re-mount when entries arrive (e.g. after a sync) so the section opens
            key={`${cat}:${list.length > 0 ? 1 : 0}`}
            title={cat}
            subtitle={
              list.length
                ? `${formatINR(total)} · ${active.length} entr${active.length === 1 ? 'y' : 'ies'}${sponsored ? ` · ${formatINR(sponsored)} sponsored` : ''}`
                : undefined
            }
            onAdd={isSettle ? undefined : () => push({ name: 'add', category: cat })}
            icon={isSettle ? categoryIcon(cat) : undefined}
            iconColor={categoryColor(cat)}
            initiallyOpen={list.length > 0}
          >
            {list.length === 0 ? (
              <Empty icon={categoryIcon(cat)} text={`No ${cat.toLowerCase()} entries for ${periodLabel(mode, ref, today).toLowerCase()}.`} />
            ) : (
              list.map((t) => <TxnRow key={t.id} t={t} onPress={() => openEntry(t)} />)
            )}
          </SectionCard>
        );
      })}

      <Row style={{ justifyContent: 'center', gap: 8, marginTop: S.sm }}>
        <Avatar id={COMPANY_ID} name="SPARC" size={22} />
        <Muted>{data.org.name}</Muted>
      </Row>
    </Page>
  );
}

// ====================================================================== personal (everyone)

function PersonalDashboard() {
  const refresh = useRefresh();
  const { data, me, meId, perms, activeMembers, balances, nameOf, avatarOf, categories } = useStore();
  const { push } = useNav();
  const today = toDateStr();
  const [mode, setMode] = useState<PeriodMode>('MONTH');
  const [ref, setRef] = useState(today);

  const stats = useMemo(() => myStats(data.transactions, meId, mode, ref), [data.transactions, meId, mode, ref]);
  const pairs = useMemo(() => pairwiseNet(data.transactions), [data.transactions]);
  const mine = relationsOf(meId, pairs);
  const people = mine.filter((r) => r.otherId !== COMPANY_ID);
  const company = mine.find((r) => r.otherId === COMPANY_ID)?.amountPaise ?? 0;
  const iOwe = people.filter((r) => r.amountPaise < 0).reduce((a, r) => a - r.amountPaise, 0);
  const owedToMe = people.filter((r) => r.amountPaise > 0).reduce((a, r) => a + r.amountPaise, 0);
  const net = balances.memberNet[meId] ?? 0;

  const myTxns = useMemo(
    () =>
      data.transactions
        .filter((t) => inPeriod(t.date, mode, ref) && (t.paidById === meId || t.shares.some((s) => s.memberId === meId)))
        .sort((a, b) => (b.date + b.time + b.createdAt).localeCompare(a.date + a.time + a.createdAt)),
    [data.transactions, meId, mode, ref],
  );
  const segs = (m: Record<string, number>) => Object.entries(m).map(([cat, value]) => ({ value, color: categoryColor(cat) }));
  const ringTotal = Math.max(stats.mySharePaise, stats.iPaidPaise, 1);
  const legendCats = [...new Set([...Object.keys(stats.shareByCategory), ...Object.keys(stats.paidByCategory)])];

  return (
    <Page onRefresh={refresh}>
      <Card style={{ paddingHorizontal: S.md }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <IconButton name="today-outline" label="Jump to today" onPress={() => setRef(today)} />
          <Row style={{ gap: 4 }}>
            <IconButton name="chevron-back" label="Previous" onPress={() => setRef(shiftRef(mode, ref, -1))} />
            <Text style={styles.period}>{periodLabel(mode, ref, today)}</Text>
            <IconButton name="chevron-forward" label="Next" onPress={() => setRef(shiftRef(mode, ref, 1))} />
          </Row>
          {perms.canLog ? <IconButton name="add" label="Add expense" onPress={() => push({ name: 'add' })} /> : <View style={{ width: 34 }} />}
        </Row>
        <View style={{ paddingHorizontal: S.sm, marginTop: 6 }}>
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: 'DAY', label: 'Day' },
              { value: 'MONTH', label: 'Month' },
              { value: 'ALL', label: 'All' },
            ]}
          />
        </View>
        <Row style={{ justifyContent: 'space-between', marginTop: S.md, paddingHorizontal: S.sm }}>
          <Overline>{me ? `${me.name.split(' ')[0]}’s summary` : 'My summary'}</Overline>
          <Text style={styles.levelTag}>{me?.isOwner ? 'OWNER' : perms.isAdmin ? 'ADMIN' : perms.level === 3 ? 'VIEWER' : 'MEMBER'}</Text>
        </Row>
        <Row style={{ justifyContent: 'space-around', marginTop: S.md }}>
          <Ring segments={segs(stats.shareByCategory)} total={ringTotal} centerTop={compactINR(stats.mySharePaise)} centerBottom="my share" label="My spend" labelColor={C.personal} />
          <Ring segments={segs(stats.paidByCategory)} total={ringTotal} centerTop={compactINR(stats.iPaidPaise)} centerBottom="paid" label="I paid" labelColor={C.accent} />
          <Pressable onPress={() => push({ name: 'member', memberId: meId })}>
            <Ring
              segments={net ? [{ value: Math.abs(net), color: net > 0 ? C.pos : C.neg }] : []}
              total={Math.max(Math.abs(net), iOwe + owedToMe, 1)}
              centerTop={net === 0 ? '₹0' : compactINR(Math.abs(net))}
              centerBottom={net > 0 ? 'to get' : net < 0 ? 'to pay' : 'settled'}
              label="Balance"
              labelColor={net > 0 ? C.pos : net < 0 ? C.neg : C.sub}
            />
          </Pressable>
        </Row>
        <View style={styles.legend}>
          {legendCats.length === 0 ? (
            <Muted>No spends for you in this period.</Muted>
          ) : (
            legendCats.map((c) => (
              <Row key={c} style={{ gap: 4 }}>
                <View style={[styles.dot, { backgroundColor: categoryColor(c) }]} />
                <Text style={styles.legendText}>{c}</Text>
              </Row>
            ))
          )}
        </View>
      </Card>

      {perms.canLog ? <SyncCard /> : null}

      {/* ------------------------------------------------ me with each person */}
      <SectionCard
        title="My balances"
        subtitle={`You owe ${formatINR(iOwe)} · you get back ${formatINR(owedToMe)}`}
        icon="swap-horizontal"
        iconColor={C.accent}
      >
        {people.length === 0 ? <Empty icon="checkmark-circle-outline" text="You are square with everyone." /> : null}
        {people.map((r) => (
          <ListItem
            key={r.otherId}
            avatar={avatarOf(r.otherId)}
            title={r.amountPaise > 0 ? `${nameOf(r.otherId)} owes you` : `You owe ${nameOf(r.otherId)}`}
            right={formatINR(Math.abs(r.amountPaise))}
            rightColor={r.amountPaise > 0 ? C.pos : C.neg}
            onPress={() => push({ name: 'member', memberId: r.otherId })}
          />
        ))}
        {company ? (
          <ListItem
            avatar={{ id: COMPANY_ID, name: 'Company' }}
            title={company > 0 ? 'The Company owes you' : 'You owe the Company'}
            subtitle="Settled by an admin"
            right={formatINR(Math.abs(company))}
            rightColor={company > 0 ? C.company : C.neg}
          />
        ) : null}
      </SectionCard>

      {/* ------------------------------------------------ team (interpersonal only) */}
      <SectionCard title="Who owes what in the team" subtitle="Between people only" icon="people" iconColor={C.personal} initiallyOpen={false}>
        {activeMembers.map((m) => {
          const v = balances.memberNet[m.id] ?? 0;
          return (
            <ListItem
              key={m.id}
              avatar={avatarOf(m.id)}
              title={`${m.name}${m.id === meId ? ' (you)' : ''}`}
              right={v === 0 ? '₹0' : formatINR(v, { signed: true })}
              rightColor={v > 0 ? C.pos : v < 0 ? C.neg : C.sub}
              rightSub={v > 0 ? 'gets back' : v < 0 ? 'owes' : 'settled'}
              onPress={() => push({ name: 'member', memberId: m.id })}
            />
          );
        })}
      </SectionCard>

      {/* ------------------------------------------------ my entries */}
      <SectionCard
        title="My entries"
        subtitle={`${periodLabel(mode, ref, today)} · ${myTxns.length} entr${myTxns.length === 1 ? 'y' : 'ies'}`}
        icon="list"
        iconColor={C.sub}
        onAdd={perms.canLog ? () => push({ name: 'add' }) : undefined}
      >
        {myTxns.length === 0 ? <Empty text="Nothing for you in this period." /> : null}
        {myTxns.map((t) => (
          <TxnRow key={t.id} t={t} onPress={t.entryType === 'EXPENSE' ? () => push({ name: 'add', editId: t.id }) : undefined} />
        ))}
      </SectionCard>

      {categories.length && perms.level === 3 ? (
        <Muted style={{ textAlign: 'center' }}>You have view-only access. Ask an admin if you need to log spends.</Muted>
      ) : null}

      <Row style={{ justifyContent: 'center', gap: 8, marginTop: S.sm }}>
        <Avatar id={COMPANY_ID} name="SPARC" size={22} />
        <Muted>{data.org.name}</Muted>
      </Row>
    </Page>
  );
}

const sumPos = (ps: { amountPaise: number }[]) => ps.reduce((a, p) => a + Math.max(0, p.amountPaise), 0);
const sumNeg = (ps: { amountPaise: number }[]) => ps.reduce((a, p) => a + Math.max(0, -p.amountPaise), 0);

function Bar({ label, value, total, color }: { label: string; value: number; total: number; color: string }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Row style={{ justifyContent: 'space-between', marginBottom: 4 }}>
        <Text style={styles.barLabel}>{label}</Text>
        <Text style={styles.barValue}>{formatINR(value)}</Text>
      </Row>
      <ProgressBar ratio={total > 0 ? value / total : 0} color={color} />
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { alignItems: 'center', backgroundColor: C.bg },
  tabsInner: { width: '100%', maxWidth: MAX_WIDTH, paddingHorizontal: S.lg, paddingTop: S.sm },
  period: { fontSize: 19, fontWeight: '800', color: C.ink, minWidth: 96, textAlign: 'center' },
  page: { paddingVertical: 4 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 12, marginTop: S.md },
  legendText: { fontSize: 12, color: C.sub, fontWeight: '600' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pageDot: { width: 6, height: 6, borderRadius: 4, backgroundColor: C.lineStrong },
  big: { fontSize: 30, fontWeight: '800', color: C.ink, textAlign: 'center', marginTop: 4 },
  barLabel: { fontSize: 13, color: C.ink, fontWeight: '600' },
  barValue: { fontSize: 13, color: C.ink, fontWeight: '800' },
  budgetRow: { paddingHorizontal: S.lg, paddingVertical: 12, borderTopWidth: 1, borderTopColor: C.line },
  budgetName: { fontSize: 15, fontWeight: '800', color: C.ink },
  budgetAmt: { fontSize: 14, fontWeight: '800' },
  levelTag: { fontSize: 11, fontWeight: '800', color: C.personal, letterSpacing: 0.6 },
});
