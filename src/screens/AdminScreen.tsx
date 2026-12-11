/**
 * ADMIN PANEL (Level 1): join requests, members and their access levels
 * (temporary or permanent admin — owner only), organisation code, company
 * accounts, budgets and categories. Changes here need an internet connection.
 */
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useToast } from '../components/Toast';
import {
  Avatar,
  Badge,
  Banner,
  Button,
  Card,
  Chip,
  ChipRow,
  Empty,
  Field,
  Icon,
  ListItem,
  Muted,
  Overline,
  Page,
  Row,
  SectionCard,
  Segmented,
  webNoOutline,
} from '../components/ui';
import { LEVEL_HELP, LEVEL_NAMES, effectiveLevel } from '../domain/access';
import { addDays, isValidDate, prettyDate, toDateStr } from '../lib/dates';
import { confirmAsync, openUrl, shareText } from '../lib/platform';
import { ScreenHeader, useNav } from '../navigation';
import { useStore } from '../state/AppStore';
import { useRefresh } from '../state/useRefresh';
import { C, R, S } from '../theme';
import { BUILT_IN_CATEGORIES, type AccessLevel, type Member } from '../types';

export function AdminScreen() {
  const refresh = useRefresh();
  const store = useStore();
  const { data, me, perms, online, syncing, syncNow, setMember, newOrgCode, removeCategory } = store;
  const { push } = useNav();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  // Fetch the latest members and requests each time the panel opens.
  useEffect(() => {
    const t = setTimeout(() => {
      syncNow().catch(() => undefined);
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (key: string, fn: () => Promise<void>, ok?: string) => {
    if (!online) {
      toast('You are offline — admin changes need an internet connection.', 'err');
      return;
    }
    setBusy(key);
    try {
      await fn();
      if (ok) toast(ok, 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(null);
    }
  };

  if (!perms.isAdmin || !me) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <ScreenHeader title="Admin panel" />
        <Empty icon="lock-closed-outline" text="Only admins can open the admin panel." />
      </View>
    );
  }

  const byName = (a: Member, b: Member) => Number(b.isOwner) - Number(a.isOwner) || a.name.localeCompare(b.name);
  const requests = data.members.filter((m) => m.status === 'PENDING').sort((a, b) => a.requestedAt.localeCompare(b.requestedAt));
  const active = data.members.filter((m) => m.status === 'ACTIVE').sort(byName);
  const inactive = data.members.filter((m) => m.status === 'REJECTED' || m.status === 'REMOVED').sort(byName);
  const customCats = data.categories.filter(
    (c) => c.active && !(BUILT_IN_CATEGORIES as readonly string[]).some((b) => b.toLowerCase() === c.name.toLowerCase()),
  );

  const approve = (m: Member, level: AccessLevel) =>
    run(`ap-${m.id}`, () => setMember(m.id, { status: 'ACTIVE', level }), `${m.name} approved as ${LEVEL_NAMES[level]}`);

  const share = async () => {
    const msg = `Join ${data.org.name} on SPARC Ledger: sign in with Google and enter the organisation code ${data.org.orgCode}`;
    const r = await shareText(msg);
    if (r === 'copied') toast('Invitation copied — paste it in WhatsApp or e-mail', 'ok');
    if (r === 'failed') toast(`Organisation code: ${data.org.orgCode}`, 'ok');
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScreenHeader title="Admin panel" />
      <Page onRefresh={refresh}>
        {!online ? <Banner kind="warn" text="You are offline. You can look around, but changes need a connection." /> : null}

        {/* ------------------------------------------------ organisation */}
        <Card>
          <Overline color={C.company}>Organisation code</Overline>
          <Text style={styles.code} selectable>
            {data.org.orgCode || '—'}
          </Text>
          <Muted>
            People sign in with Google and enter this code to ask to join. You approve them below and choose their level.
          </Muted>
          <Row style={{ gap: 8, marginTop: S.md }}>
            <Button title="Share code" icon="share-social-outline" small style={{ flex: 1 }} onPress={share} disabled={!data.org.orgCode} />
            {me.isOwner ? (
              <Button
                title="New code"
                icon="refresh"
                small
                variant="outline"
                loading={busy === 'code'}
                onPress={async () => {
                  if (await confirmAsync('Make a new code?', 'The old code stops working for new requests. People already in keep their access.', 'New code')) {
                    run('code', newOrgCode, 'New organisation code ready');
                  }
                }}
              />
            ) : null}
          </Row>
          {data.org.sheetUrl ? (
            <Button
              title="Open the Google Sheet"
              icon="grid-outline"
              small
              variant="ghost"
              style={{ marginTop: S.sm }}
              onPress={() => openUrl(data.org.sheetUrl)}
            />
          ) : null}
        </Card>

        {/* ------------------------------------------------ requests */}
        <SectionCard
          title={`Join requests (${requests.length})`}
          subtitle={requests.length ? 'Approve and choose an access level' : 'Nobody is waiting'}
          icon="person-add"
          iconColor={C.accent}
        >
          {requests.length === 0 ? <Empty icon="checkmark-done-outline" text="No requests waiting." /> : null}
          <Button
            title={syncing ? 'Checking…' : 'Check for new requests'}
            icon="refresh"
            small
            variant="ghost"
            disabled={syncing || !online}
            style={{ margin: S.sm }}
            onPress={() => syncNow().catch((e) => toast((e as Error).message, 'err'))}
          />
          {requests.map((m) => (
            <View key={m.id} style={styles.block}>
              <Row style={{ gap: 10 }}>
                <Avatar id={m.id} name={m.name} emoji={m.emoji} photoUrl={m.photoUrl} size={40} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{m.name}</Text>
                  <Muted>{m.email}</Muted>
                  <Muted>
                    Asked {m.requestedAt ? prettyDate(m.requestedAt.slice(0, 10)) : ''}
                    {m.accounts.length ? ` · accounts: ${m.accounts.join(', ')}` : ''}
                  </Muted>
                </View>
              </Row>
              <Row style={{ gap: 6, marginTop: S.sm, flexWrap: 'wrap' }}>
                <Button title="Approve · Member" small onPress={() => approve(m, 2)} loading={busy === `ap-${m.id}`} />
                <Button title="Viewer" small variant="outline" onPress={() => approve(m, 3)} />
                {me.isOwner ? <Button title="Admin" small variant="outline" onPress={() => approve(m, 1)} /> : null}
                <Button
                  title="Decline"
                  small
                  variant="danger"
                  onPress={async () => {
                    if (await confirmAsync(`Decline ${m.name}?`, 'They can ask again later with the organisation code.', 'Decline', true)) {
                      run(`ap-${m.id}`, () => setMember(m.id, { status: 'REJECTED' }), 'Request declined');
                    }
                  }}
                />
              </Row>
            </View>
          ))}
        </SectionCard>

        {/* ------------------------------------------------ members */}
        <SectionCard title={`Members (${active.length})`} subtitle="Tap someone to change their access" icon="people" iconColor={C.personal}>
          {active.map((m) => {
            const lvl = effectiveLevel(m);
            const temp = m.level === 1 && m.adminUntil && !m.isOwner;
            return (
              <View key={m.id}>
                <ListItem
                  avatar={{ id: m.id, name: m.name, emoji: m.emoji, photoUrl: m.photoUrl }}
                  title={`${m.name}${m.id === me.id ? ' (you)' : ''}`}
                  subtitle={m.email}
                  badges={
                    <>
                      <Badge
                        kind={lvl === 1 ? 'company' : lvl === 2 ? 'personal' : 'settlement'}
                        text={m.isOwner ? 'OWNER' : `L${lvl || m.level} · ${LEVEL_NAMES[(lvl || m.level) as AccessLevel].toUpperCase()}`}
                      />
                      {temp ? (
                        <Badge kind={lvl === 1 ? 'pending' : 'void'} text={lvl === 1 ? `ADMIN UNTIL ${m.adminUntil}` : `ADMIN ENDED ${m.adminUntil}`} />
                      ) : null}
                    </>
                  }
                  right={m.isOwner || m.id === me.id ? undefined : openId === m.id ? '▴' : '▾'}
                  onPress={m.isOwner || m.id === me.id ? undefined : () => setOpenId(openId === m.id ? null : m.id)}
                />
                {openId === m.id ? (
                  <AccessEditor
                    key={`${m.id}:${m.updatedAt}`}
                    member={m}
                    ownerMode={me.isOwner}
                    busy={busy === `m-${m.id}`}
                    onSave={(level, adminUntil) =>
                      run(`m-${m.id}`, () => setMember(m.id, { level, adminUntil }), `${m.name}: access updated`).then(() => setOpenId(null))
                    }
                    onRemove={async () => {
                      if (await confirmAsync(`Remove ${m.name}?`, 'They lose access straight away. Their past entries stay in the ledger.', 'Remove', true)) {
                        await run(`m-${m.id}`, () => setMember(m.id, { status: 'REMOVED' }), `${m.name} removed`);
                        setOpenId(null);
                      }
                    }}
                    onOpen={() => push({ name: 'member', memberId: m.id })}
                  />
                ) : null}
              </View>
            );
          })}
        </SectionCard>

        {inactive.length ? (
          <SectionCard title={`Declined & removed (${inactive.length})`} icon="person-remove" iconColor={C.sub} initiallyOpen={false}>
            {inactive.map((m) => (
              <ListItem
                key={m.id}
                avatar={{ id: m.id, name: m.name, emoji: m.emoji, photoUrl: m.photoUrl }}
                title={m.name}
                subtitle={`${m.email} · ${m.status === 'REJECTED' ? 'declined' : 'removed'}`}
                right="Restore"
                rightColor={C.accent}
                onPress={() =>
                  run(`r-${m.id}`, () => setMember(m.id, { status: 'ACTIVE', level: m.level === 1 && !me.isOwner ? 2 : m.level }), `${m.name} restored`)
                }
              />
            ))}
          </SectionCard>
        ) : null}

        {/* ------------------------------------------------ company money */}
        <CompanyAccounts key={data.org.companyAccounts.join('|')} />

        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <ListItem
            icon="wallet"
            iconColor={C.remaining}
            title="Company budgets"
            subtitle={`${data.budgets.filter((b) => b.active).length} active · only admins see them`}
            right="›"
            onPress={() => push({ name: 'budgets' })}
          />
        </Card>

        <Card>
          <Overline color={C.sub}>Custom categories</Overline>
          {customCats.length === 0 ? (
            <Muted style={{ marginTop: 6 }}>People add them from the Category row when logging a spend.</Muted>
          ) : (
            <ChipRow>
              {customCats.map((c) => (
                <View key={c.name} style={{ marginTop: 8 }}>
                  <Chip
                    label={`${c.name}  ✕`}
                    onPress={async () => {
                      if (await confirmAsync(`Remove “${c.name}”?`, 'Existing entries keep their category.', 'Remove', true)) removeCategory(c.name);
                    }}
                  />
                </View>
              ))}
            </ChipRow>
          )}
        </Card>

        <Card style={{ backgroundColor: '#FBFBFE' }}>
          <Overline color={C.sub}>Access levels</Overline>
          {([1, 2, 3] as const).map((l) => (
            <Row key={l} style={{ gap: 8, marginTop: 8, alignItems: 'flex-start' }}>
              <Text style={styles.levelTag}>L{l}</Text>
              <Muted style={{ flex: 1 }}>
                <Text style={{ fontWeight: '800', color: C.ink }}>{LEVEL_NAMES[l]}</Text> — {LEVEL_HELP[l]}
                {l === 1 ? '. Only the owner can make someone an admin, permanently or until a date.' : ''}
                {l === 2 ? '. Never sees company budgets or company totals.' : ''}
              </Muted>
            </Row>
          ))}
        </Card>
      </Page>
    </View>
  );
}

// ------------------------------------------------------------------ access editor

function AccessEditor({
  member,
  ownerMode,
  busy,
  onSave,
  onRemove,
  onOpen,
}: {
  member: Member;
  ownerMode: boolean;
  busy: boolean;
  onSave: (level: AccessLevel, adminUntil: string) => void;
  onRemove: () => void;
  onOpen: () => void;
}) {
  const [level, setLevel] = useState<AccessLevel>(member.level);
  const [temp, setTemp] = useState(!!member.adminUntil);
  const [until, setUntil] = useState(member.adminUntil || addDays(toDateStr(), 30));
  const lockedAdmin = member.level === 1 && !ownerMode;
  const today = toDateStr();
  const untilError = level === 1 && temp && (!isValidDate(until) || until < today) ? 'Pick a date from today on (YYYY-MM-DD)' : null;

  const options = (ownerMode ? [1, 2, 3] : [2, 3]).map((l) => ({
    value: String(l),
    label: LEVEL_NAMES[l as AccessLevel],
    sub: `Level ${l}`,
  }));

  return (
    <View style={styles.editor}>
      {lockedAdmin ? (
        <Banner kind="info" text="Only the owner can change an admin’s access." />
      ) : (
        <>
          <Segmented
            value={String(level)}
            onChange={(v) => setLevel(Number(v) as AccessLevel)}
            activeColor={level === 1 ? C.company : level === 2 ? C.personal : C.ink}
            options={options}
          />
          <Muted style={{ marginTop: 6 }}>{LEVEL_HELP[level]}</Muted>
          {level === 1 ? (
            <View style={{ marginTop: S.md }}>
              <Segmented
                value={temp ? 'temp' : 'perm'}
                onChange={(v) => setTemp(v === 'temp')}
                options={[
                  { value: 'perm', label: 'Permanent admin' },
                  { value: 'temp', label: 'Temporary', sub: 'until a date' },
                ]}
              />
              {temp ? (
                <View style={{ marginTop: S.sm }}>
                  <Field label="Admin until (last day)" value={until} onChangeText={setUntil} placeholder="YYYY-MM-DD" error={untilError} style={{ marginBottom: 6 }} />
                  <ChipRow>
                    <Chip label="+1 day" onPress={() => setUntil(addDays(today, 1))} />
                    <Chip label="+1 week" onPress={() => setUntil(addDays(today, 7))} />
                    <Chip label="+1 month" onPress={() => setUntil(addDays(today, 30))} />
                  </ChipRow>
                  <Muted style={{ marginTop: 6 }}>After this date they go back to Member (Level 2) automatically.</Muted>
                </View>
              ) : null}
            </View>
          ) : null}
          <Button
            title="Save access"
            icon="checkmark"
            small
            style={{ marginTop: S.md }}
            loading={busy}
            disabled={!!untilError}
            onPress={() => onSave(level, level === 1 && temp ? until : '')}
          />
        </>
      )}
      <Row style={{ gap: 8, marginTop: S.sm }}>
        <Button title="Balances" icon="stats-chart-outline" small variant="outline" style={{ flex: 1 }} onPress={onOpen} />
        {lockedAdmin ? null : <Button title="Remove" icon="person-remove-outline" small variant="danger" style={{ flex: 1 }} onPress={onRemove} />}
      </Row>
    </View>
  );
}

// ------------------------------------------------------------------ company accounts

function CompanyAccounts() {
  const { data, online, setCompanyAccounts } = useStore();
  const toast = useToast();
  const saved = data.org.companyAccounts;
  const [list, setList] = useState<string[]>(saved);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const dirty = list.join('|') !== saved.join('|');

  const add = () => {
    const a = draft.trim().replace(/\s+/g, ' ').slice(0, 40);
    if (!a || list.some((x) => x.toLowerCase() === a.toLowerCase())) return;
    setList([...list, a]);
    setDraft('');
  };

  const save = async () => {
    if (!online) return toast('You are offline — saving needs an internet connection.', 'err');
    setBusy(true);
    try {
      await setCompanyAccounts(list);
      toast('Company accounts saved', 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <Overline color={C.company}>Company accounts</Overline>
      <Muted style={{ marginTop: 4, marginBottom: S.sm }}>
        The company’s bank accounts and cards. Admins choose one when they log spending “Paid through: Company”.
      </Muted>
      {list.map((a) => (
        <Row key={a} style={styles.account}>
          <Icon name="business-outline" size={18} color={C.company} />
          <Text style={styles.accountText}>{a}</Text>
          <Button title="✕" small variant="ghost" onPress={() => setList(list.filter((x) => x !== a))} />
        </Row>
      ))}
      <Row style={{ gap: 8, marginTop: 6 }}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={add}
          placeholder="e.g. ICICI Current a/c, HDFC Corporate Card"
          placeholderTextColor={C.faint}
          style={[styles.input, webNoOutline]}
        />
        <Button title="Add" small variant="outline" onPress={add} />
      </Row>
      {dirty ? <Button title="Save company accounts" small style={{ marginTop: S.md }} loading={busy} onPress={save} /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  code: { fontSize: 30, fontWeight: '800', color: C.ink, letterSpacing: 2, marginVertical: S.sm },
  block: { paddingHorizontal: S.lg, paddingVertical: 12, borderTopWidth: 1, borderTopColor: C.line },
  name: { fontSize: 15, fontWeight: '800', color: C.ink },
  editor: { paddingHorizontal: S.lg, paddingBottom: S.md, paddingTop: 4, backgroundColor: '#FBFBFE' },
  levelTag: {
    fontWeight: '800',
    color: C.white,
    backgroundColor: C.company,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    overflow: 'hidden',
    fontSize: 12,
  },
  account: { gap: 10, paddingLeft: 10, borderRadius: R.md, backgroundColor: C.companySoft, marginTop: 6 },
  accountText: { flex: 1, fontSize: 15, fontWeight: '700', color: C.ink },
  input: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: C.lineStrong,
    borderRadius: R.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 15,
    color: C.ink,
  },
});
