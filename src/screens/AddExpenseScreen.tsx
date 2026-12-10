import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useToast } from '../components/Toast';
import {
  Avatar,
  Banner,
  Button,
  Card,
  Chip,
  ChipRow,
  Field,
  Icon,
  Muted,
  Overline,
  Page,
  Row,
  Segmented,
  Select,
  webNoOutline,
  type SelectOption,
} from '../components/ui';
import { ReceiptImage } from '../components/ReceiptImage';
import { canEditTxn } from '../domain/access';
import { companyCover } from '../domain/budget';
import { describeEffect } from '../domain/ledger';
import { parseBillText, type ParsedBill } from '../domain/receiptParse';
import { computeShares, netSplittable } from '../domain/split';
import { addDays, isValidDate, isValidTime, normaliseTime, toDateStr, toTimeStr } from '../lib/dates';
import { formatINR, paiseToInput, toPaise } from '../lib/money';
import { confirmAsync } from '../lib/platform';
import { ScreenHeader, useNav } from '../navigation';
import { captureBill, previewSource, type CapturedImage } from '../receipts/capture';
import { OCR_ENGINE, extractText } from '../receipts/ocr';
import { deleteReceipt, persistReceipt } from '../receipts/receiptStore';
import { useStore } from '../state/AppStore';
import { C, MAX_WIDTH, R, S, categoryColor, categoryIcon } from '../theme';
import { PAYMENT_METHODS, type AccountType, type ReceiptInfo, type SplitType } from '../types';

export function AddExpenseScreen({
  editId,
  presetCategory,
  scan,
}: {
  editId?: string;
  presetCategory?: string;
  scan?: 'camera' | 'library';
}) {
  const store = useStore();
  const { data, meId, perms, online, activeMembers, categories, nameOf, memberById, saveExpense, voidTransaction, addCategory } =
    store;
  const isAdmin = perms.isAdmin;
  const { pop } = useNav();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const editing = editId ? data.transactions.find((t) => t.id === editId) : undefined;
  const today = toDateStr();
  const readOnly = editing ? !canEditTxn(editing, meId, perms.level) : !perms.canLog;

  // ------------------------------------------------------------ form state
  const [amount, setAmount] = useState(editing ? paiseToInput(editing.totalPaise) : '');
  const [payerId, setPayerId] = useState(editing?.paidById ?? meId);
  const [account, setAccount] = useState<AccountType>(editing ? editing.accountType : 'PERSONAL');
  const [bank, setBank] = useState(editing?.bankDetails ?? '');
  const [category, setCategory] = useState(editing?.category ?? presetCategory ?? 'Food');
  const [customOpen, setCustomOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [description, setDescription] = useState(editing?.description ?? '');
  const [date, setDate] = useState(editing?.date ?? today);
  const [time, setTime] = useState(editing?.time ?? toTimeStr());
  const [sponsorOn, setSponsorOn] = useState(editing ? editing.sponsoredPaise > 0 : false);
  // COVER = up to the company's budget (automatic) · FULL = whole bill · CUSTOM = amount typed in
  const [sponsorMode, setSponsorMode] = useState<'COVER' | 'FULL' | 'CUSTOM'>(() =>
    !editing
      ? 'COVER'
      : editing.sponsoredPaise > 0 && editing.sponsoredPaise === editing.totalPaise
        ? 'FULL'
        : 'CUSTOM',
  );
  const [sponsorAmt, setSponsorAmt] = useState(editing ? paiseToInput(editing.sponsoredPaise) : '');
  const [splitType, setSplitType] = useState<SplitType>(editing?.splitType ?? 'EQUAL');
  const [participants, setParticipants] = useState<string[]>(
    editing && editing.shares.length ? editing.shares.map((s) => s.memberId) : activeMembers.map((m) => m.id),
  );
  const [exact, setExact] = useState<Record<string, string>>(() =>
    editing?.splitType === 'EXACT'
      ? Object.fromEntries(editing.shares.map((s) => [s.memberId, paiseToInput(s.amountPaise)]))
      : {},
  );
  const [percent, setPercent] = useState<Record<string, string>>(() =>
    editing?.splitType === 'PERCENT'
      ? Object.fromEntries(editing.shares.map((s) => [s.memberId, String(s.percent ?? '')]))
      : {},
  );
  const [showErrors, setShowErrors] = useState(false);

  // ------------------------------------------------------------ bill photo + OCR
  const [receipt, setReceipt] = useState<ReceiptInfo | null>(editing?.receipt ?? null);
  const [freshPreview, setFreshPreview] = useState<string | null>(null);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedBill | null>(null);
  const [showText, setShowText] = useState(false);
  const createdRefs = useRef<string[]>([]);
  const savedRef = useRef<string | null>(null);

  // Delete photos captured on this screen that were never saved.
  useEffect(
    () => () => {
      for (const ref of createdRefs.current) if (ref !== savedRef.current) deleteReceipt(ref).catch(() => undefined);
    },
    [],
  );

  /** Store the photo, read its text and pre-fill empty fields. */
  const processImage = async (img: CapturedImage) => {
    try {
      setFreshPreview(previewSource(img));
      setOcrBusy(true);
      setOcrError(null);
      setParsed(null);
      const localRef = await persistReceipt(img);
      createdRefs.current.push(localRef);
      let text = '';
      let failed = false;
      try {
        text = await extractText(img);
      } catch (e) {
        failed = true;
        setOcrError((e as Error).message);
      }
      setReceipt({ localRef, driveFileId: '', driveUrl: '', ocrText: text });
      if (text) {
        const p = parseBillText(text);
        setParsed(p);
        if (p.totalPaise) setAmount((a) => a || paiseToInput(p.totalPaise!));
        if (p.merchant) setDescription((d) => d || p.merchant!);
        if (p.date && !editing) setDate((d) => (d === today ? p.date! : d));
        setShowText(true);
      } else if (!failed) {
        setOcrError('No text found — try a sharper, well-lit photo.');
      }
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setOcrBusy(false);
    }
  };

  const runScan = (source: 'camera' | 'library') =>
    captureBill(source)
      .then((img) => (img ? processImage(img) : undefined))
      .catch((e: Error) => toast(e.message, 'err'));

  // Opened via "Scan a bill": go straight to the camera / file picker.
  useEffect(() => {
    if (scan) runScan(scan);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------------------ derived values
  const payer = memberById(payerId);
  const totalPaise = toPaise(amount);
  const payerAccounts = payerId === meId ? (data.me?.accounts ?? []) : (payer?.accounts ?? []);
  const methodOptions: SelectOption[] = [
    { value: '', label: 'Not specified', icon: 'remove-circle-outline' },
    ...(account === 'COMPANY'
      ? data.org.companyAccounts.map((a) => ({ value: a, label: a, sub: 'Company account', icon: 'business-outline' }))
      : payerAccounts.map((a) => ({ value: a, label: a, sub: `${payerId === meId ? 'Your' : `${payer?.name ?? ''}’s`} account`, icon: 'wallet-outline' }))),
    ...PAYMENT_METHODS.map((m) => ({ value: account === 'COMPANY' ? `Company ${m}` : m, label: account === 'COMPANY' ? `Company ${m}` : m, icon: METHOD_ICONS[m] })),
  ];
  if (bank && !methodOptions.some((o) => o.value === bank)) methodOptions.push({ value: bank, label: bank, icon: 'card-outline' });
  const cover = companyCover(data.budgets, data.transactions, category, date, editing?.id);
  const coverPaise = Math.min(totalPaise ?? 0, cover.paise);
  const sponsoredPaise = !sponsorOn
    ? 0
    : sponsorMode === 'FULL'
      ? (totalPaise ?? 0)
      : sponsorMode === 'COVER'
        ? coverPaise
        : (toPaise(sponsorAmt) ?? 0);
  const net = netSplittable(totalPaise ?? 0, sponsoredPaise);
  const chipMembers = useMemo(() => {
    const extra = participants.filter((id) => !activeMembers.some((m) => m.id === id)).map((id) => memberById(id));
    return [...activeMembers, ...extra.filter((m): m is NonNullable<typeof m> => !!m)];
  }, [activeMembers, participants, memberById]);
  const split = computeShares({ netPaise: net, splitType, participantIds: participants, exact, percent });

  const limitNames = cover.limits.map((b) => `“${b.name}”`).join(' & ');
  const coverText =
    totalPaise === null
      ? 'Enter the bill amount first.'
      : !cover.limits.length
        ? `No company budget is set for ${category || 'this category'}, so the company covers nothing and the whole bill is split. Set one in the Admin panel → Budgets (funding: Company).`
        : cover.paise <= 0
          ? `The company budget ${limitNames} is used up. Everyone pays their own share.`
          : coverPaise >= totalPaise
            ? `Within the company budget ${limitNames} (${formatINR(cover.paise)} left). The company covers the whole bill.`
            : `The company budget ${limitNames} has ${formatINR(cover.paise)} left, so it covers ${formatINR(coverPaise)}. The remaining ${formatINR(totalPaise - coverPaise)} is split.`;

  const errors = {
    amount: totalPaise === null || totalPaise <= 0 ? 'Enter the bill amount' : null,
    payer: !payer ? 'Choose who paid' : null,
    sponsor:
      sponsorOn && sponsorMode === 'CUSTOM' && toPaise(sponsorAmt) === null
        ? 'Enter the sponsored amount'
        : totalPaise !== null && sponsoredPaise > totalPaise
          ? 'Sponsored amount can’t exceed the bill'
          : null,
    date: !isValidDate(date) ? 'Use YYYY-MM-DD' : null,
    time: !isValidTime(time) ? 'Use HH:MM (24h)' : null,
    category: !category ? 'Pick a category' : null,
    split: split.error,
  };
  const firstError = Object.values(errors).find(Boolean) ?? null;

  // ------------------------------------------------------------ handlers
  const choosePayer = (id: string) => {
    setPayerId(id);
    setAccount('PERSONAL');
    setBank('');
    if (sponsorMode !== 'CUSTOM') setSponsorOn(false);
  };

  const chooseAccount = (a: AccountType) => {
    setAccount(a);
    setBank('');
    if (a === 'COMPANY' && !sponsorOn) {
      // Company-account bills: the company covers what its budget allows; the rest is split back.
      setSponsorOn(true);
      setSponsorMode('COVER');
    }
    if (a === 'PERSONAL' && sponsorMode !== 'CUSTOM') {
      setSponsorOn(false);
    }
  };

  const toggleParticipant = (id: string) =>
    setParticipants((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const evenPercents = () => {
    const n = participants.length;
    if (!n) return;
    const base = Math.floor((100 / n) * 100) / 100;
    const last = Math.round((100 - base * (n - 1)) * 100) / 100;
    setPercent(Object.fromEntries(participants.map((id, i) => [id, String(i === n - 1 ? last : base)])));
  };

  const addCustom = () => {
    const name = addCategory(customName);
    if (name) {
      setCategory(name);
      setCustomName('');
      setCustomOpen(false);
    }
  };

  const save = () => {
    setShowErrors(true);
    if (readOnly) return;
    if (firstError || totalPaise === null) {
      toast(firstError ?? 'Check the form', 'err');
      return;
    }
    const txn = saveExpense(
      {
        paidById: payerId,
        accountType: account,
        bankDetails: bank.trim(),
        category,
        description: description.trim(),
        date,
        time: normaliseTime(time),
        totalPaise,
        sponsoredPaise: isAdmin ? sponsoredPaise : 0,
        splitType,
        shares: split.shares,
        receipt,
      },
      editId,
    );
    savedRef.current = txn.receipt?.localRef ?? null;
    const where = online ? 'uploading now' : 'saved on this device, uploads when you are back online';
    toast(editId ? `Updated — ${where}` : `Saved ${formatINR(totalPaise)} — ${where}`, 'ok');
    pop();
  };

  const remove = async () => {
    if (!editing) return;
    const ok = await confirmAsync(
      'Delete this entry?',
      editing.syncedAt
        ? 'It stays in the Google Sheet marked DELETED (audit trail) and stops counting in balances.'
        : 'It was never uploaded, so it will be removed completely.',
      'Delete',
      true,
    );
    if (!ok) return;
    voidTransaction(editing.id);
    toast('Entry deleted', 'ok');
    pop();
  };

  const effect =
    !firstError && totalPaise
      ? describeEffect(
          { paidById: payerId, accountType: account, totalPaise, sponsoredPaise, shares: split.shares },
          nameOf,
          formatINR,
        )
      : [];

  // ------------------------------------------------------------ render
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScreenHeader title={readOnly ? 'Expense' : editing ? 'Edit expense' : 'Add expense'} close />
      <Page>
        {editing?.status === 'VOID' ? <Banner kind="error" text="This entry is deleted." /> : null}
        {readOnly && editing ? <Banner kind="info" text="View only — this entry was logged by someone else, or your access level cannot change it." /> : null}
        {editing?.syncError ? <Banner kind="error" text={`Not accepted by the server: ${editing.syncError} Fix it and save again.`} /> : null}

        {/* ------------------------------------------------ bill capture */}
        <Card>
          <Row style={{ justifyContent: 'space-between', marginBottom: S.sm }}>
            <Overline>Bill photo</Overline>
            <Text style={styles.engine}>Text: {OCR_ENGINE}</Text>
          </Row>
          {receipt || freshPreview ? (
            <Row style={{ gap: 12, alignItems: 'flex-start' }}>
              {freshPreview ? (
                <Image source={{ uri: freshPreview }} style={styles.thumb} />
              ) : (
                <ReceiptImage receipt={receipt} size={76} />
              )}
              <View style={{ flex: 1 }}>
                {ocrBusy ? (
                  <Row style={{ gap: 8 }}>
                    <ActivityIndicator color={C.accent} />
                    <Muted>Extracting text from the bill…</Muted>
                  </Row>
                ) : (
                  <>
                    {parsed ? (
                      <View style={{ gap: 4 }}>
                        <Text style={styles.detected}>Detected on bill</Text>
                        <DetectRow label="Total" value={parsed.totalPaise ? formatINR(parsed.totalPaise) : '—'} onUse={parsed.totalPaise ? () => setAmount(paiseToInput(parsed.totalPaise!)) : undefined} />
                        <DetectRow label="Date" value={parsed.date ?? '—'} onUse={parsed.date ? () => setDate(parsed.date!) : undefined} />
                        <DetectRow label="Merchant" value={parsed.merchant ?? '—'} onUse={parsed.merchant ? () => setDescription(parsed.merchant!) : undefined} />
                      </View>
                    ) : null}
                    {ocrError ? <Text style={styles.ocrErr}>{ocrError}</Text> : null}
                    {!parsed && !ocrError && receipt?.driveUrl ? <Muted>Photo saved in Google Drive.</Muted> : null}
                  </>
                )}
              </View>
            </Row>
          ) : (
            <Muted>Snap the bill — the amount, date and shop name are read automatically.</Muted>
          )}
          <Row style={{ gap: 8, marginTop: S.md }}>
            <Button title={receipt ? 'Retake' : 'Scan bill'} icon="camera" small onPress={() => runScan('camera')} style={{ flex: 1 }} variant="soft" />
            <Button title="Upload" icon="image" small onPress={() => runScan('library')} style={{ flex: 1 }} variant="outline" />
            {receipt ? (
              <Button
                title="Remove"
                icon="trash-outline"
                small
                variant="danger"
                onPress={() => {
                  setReceipt(null);
                  setFreshPreview(null);
                  setParsed(null);
                  setOcrError(null);
                }}
              />
            ) : null}
          </Row>
          {receipt?.ocrText ? (
            <View style={{ marginTop: S.md }}>
              <Pressable onPress={() => setShowText((s) => !s)}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text style={styles.detected}>Extracted text ({receipt.ocrText.split('\n').length} lines)</Text>
                  <Icon name={showText ? 'chevron-up' : 'chevron-down'} size={18} color={C.sub} />
                </Row>
              </Pressable>
              {showText ? (
                <Text selectable style={styles.ocrText}>
                  {receipt.ocrText}
                </Text>
              ) : null}
            </View>
          ) : null}
        </Card>

        {/* ------------------------------------------------ amount + payer */}
        <Card>
          <Field label="Amount" prefix="₹" big value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" error={showErrors ? errors.amount : null} autoFocus={!editing && !scan} />

          <Text style={styles.label}>Paid by</Text>
          {isAdmin ? (
            <ChipRow>
              {activeMembers.map((m) => (
                <Chip key={m.id} label={m.id === meId ? `${m.name} (me)` : m.name} selected={payerId === m.id} onPress={() => choosePayer(m.id)} color={C.ink} />
              ))}
            </ChipRow>
          ) : (
            <Row style={{ gap: 10 }}>
              <Avatar id={payerId} name={payer?.name ?? '?'} emoji={payer?.emoji} photoUrl={payer?.photoUrl} size={30} />
              <Text style={styles.payerName}>{payerId === meId ? `${payer?.name ?? 'You'} (you)` : (payer?.name ?? '—')}</Text>
            </Row>
          )}
          {showErrors && errors.payer ? <Text style={styles.err}>{errors.payer}</Text> : null}

          {isAdmin ? (
            <View style={{ marginTop: S.md }}>
              <Text style={styles.label}>Paid through</Text>
              <Segmented
                value={account}
                onChange={chooseAccount}
                activeColor={account === 'COMPANY' ? C.company : C.personal}
                options={[
                  { value: 'PERSONAL', label: 'Personal', sub: 'Own money' },
                  { value: 'COMPANY', label: 'Company', sub: data.org.companyAccounts[0] || 'Company money' },
                ]}
              />
            </View>
          ) : null}
          <View style={{ marginTop: S.md }}>
            <Select
              label="Paid with"
              value={bank}
              onChange={setBank}
              options={methodOptions}
              placeholder="Cash, UPI, card…"
              hint={account === 'PERSONAL' && payerId === meId && !payerAccounts.length ? 'Add your own accounts (e.g. HDFC, GPay) in More → My profile.' : undefined}
            />
          </View>
        </Card>

        {/* ------------------------------------------------ category + description + date */}
        <Card>
          <Text style={styles.label}>Category</Text>
          <ChipRow>
            {categories.map((c) => (
              <Chip key={c} label={c} icon={categoryIcon(c)} color={categoryColor(c)} selected={category === c} onPress={() => setCategory(c)} />
            ))}
            {!categories.includes(category) && category ? (
              <Chip label={category} icon={categoryIcon(category)} color={categoryColor(category)} selected />
            ) : null}
            <Chip label="Custom" icon="add" onPress={() => setCustomOpen((o) => !o)} />
          </ChipRow>
          {customOpen ? (
            <Row style={{ gap: 8, marginTop: S.sm }}>
              <TextInput value={customName} onChangeText={setCustomName} placeholder="New category, e.g. Hardware" placeholderTextColor={C.faint} style={[styles.inlineInput, webNoOutline]} onSubmitEditing={addCustom} autoFocus />
              <Button title="Add" small onPress={addCustom} />
            </Row>
          ) : null}

          <Field label="Description" value={description} onChangeText={setDescription} placeholder="e.g. Team lunch at Panchami Garden" style={{ marginTop: S.md }} autoCapitalize="sentences" />

          <Row style={{ gap: 10 }}>
            <Field label="Date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" error={showErrors ? errors.date : null} style={{ flex: 1.3 }} />
            <Field label="Time" value={time} onChangeText={setTime} placeholder="HH:MM" error={showErrors ? errors.time : null} style={{ flex: 1 }} />
          </Row>
          <ChipRow>
            <Chip label="Now" icon="time-outline" onPress={() => { setDate(toDateStr()); setTime(toTimeStr()); }} />
            <Chip label="Yesterday" onPress={() => setDate(addDays(toDateStr(), -1))} />
          </ChipRow>
        </Card>

        {/* ------------------------------------------------ company sponsor (admins) */}
        {isAdmin ? (
        <Card style={sponsorOn ? { borderWidth: 1.5, borderColor: '#F3D98B' } : null}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>Sponsored by Company</Text>
              <Muted>Company covers the bill up to its budget; the rest is split.</Muted>
            </View>
            <Switch
              value={sponsorOn}
              onValueChange={(v) => {
                setSponsorOn(v);
                if (v) setSponsorMode('COVER');
              }}
              trackColor={{ true: C.sponsor, false: C.lineStrong }}
              thumbColor={C.white}
            />
          </Row>
          {sponsorOn ? (
            <View style={{ marginTop: S.md }}>
              {sponsorMode === 'COVER' ? (
                <Banner kind="info" text={coverText} />
              ) : sponsorMode === 'FULL' ? (
                <Banner kind="info" text={`Full bill sponsored (${formatINR(totalPaise ?? 0)}). Nothing is split.`} action="Edit" onAction={() => { setSponsorMode('CUSTOM'); setSponsorAmt(paiseToInput(totalPaise ?? 0)); }} />
              ) : (
                <Field label="Company sponsored amount" prefix="₹" value={sponsorAmt} onChangeText={setSponsorAmt} keyboardType="decimal-pad" error={showErrors || sponsoredPaise > (totalPaise ?? 0) ? errors.sponsor : null} />
              )}
              <ChipRow>
                <Chip label={cover.limits.length ? `Company budget ${formatINR(cover.paise)}` : 'Company budget'} selected={sponsorMode === 'COVER'} onPress={() => setSponsorMode('COVER')} color={C.sponsor} />
                <Chip label="Full bill" selected={sponsorMode === 'FULL'} onPress={() => setSponsorMode('FULL')} color={C.sponsor} />
                <Chip label="Custom ₹" selected={sponsorMode === 'CUSTOM'} onPress={() => { if (sponsorMode !== 'CUSTOM') setSponsorAmt(paiseToInput(coverPaise)); setSponsorMode('CUSTOM'); }} />
              </ChipRow>
              {account === 'COMPANY' && sponsoredPaise < (totalPaise ?? 0) ? (
                <Muted style={{ marginTop: 8 }}>The unsponsored part of a Company-account bill is owed back to the Company by the people it is split with.</Muted>
              ) : null}
            </View>
          ) : null}
          <View style={styles.formula}>
            <Formula label="Total bill" value={formatINR(totalPaise ?? 0)} />
            <Text style={styles.op}>−</Text>
            <Formula label="Sponsored" value={formatINR(sponsoredPaise)} color={C.sponsor} />
            <Text style={styles.op}>=</Text>
            <Formula label="To split" value={formatINR(net)} bold />
          </View>
        </Card>
        ) : null}

        {/* ------------------------------------------------ split */}
        {net > 0 ? (
          <Card>
            <Text style={styles.cardTitle}>Split {formatINR(net)} among</Text>
            <Segmented
              value={splitType}
              onChange={setSplitType}
              options={[
                { value: 'EQUAL', label: 'Equal' },
                { value: 'EXACT', label: 'Exact ₹' },
                { value: 'PERCENT', label: 'Percent' },
              ]}
            />
            <Row style={{ justifyContent: 'space-between', marginTop: S.md, marginBottom: 6 }}>
              <Text style={styles.label}>People ({participants.length})</Text>
              <Row style={{ gap: 14 }}>
                <Pressable onPress={() => setParticipants(activeMembers.map((m) => m.id))}>
                  <Text style={styles.link}>All</Text>
                </Pressable>
                <Pressable onPress={() => setParticipants([])}>
                  <Text style={styles.link}>None</Text>
                </Pressable>
                {splitType === 'PERCENT' ? (
                  <Pressable onPress={evenPercents}>
                    <Text style={styles.link}>Even %</Text>
                  </Pressable>
                ) : null}
              </Row>
            </Row>

            {splitType === 'EQUAL' ? (
              <ChipRow>
                {chipMembers.map((m) => (
                  <Chip key={m.id} label={m.name} selected={participants.includes(m.id)} onPress={() => toggleParticipant(m.id)} color={C.personal} />
                ))}
              </ChipRow>
            ) : (
              chipMembers.map((m) => {
                const on = participants.includes(m.id);
                return (
                  <Row key={m.id} style={styles.splitRow}>
                    <Pressable onPress={() => toggleParticipant(m.id)} style={{ flexDirection: 'row', alignItems: 'center', flex: 1, gap: 10 }}>
                      <Icon name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? C.personal : C.faint} />
                      <Avatar id={m.id} name={m.name} emoji={m.emoji} photoUrl={m.photoUrl} size={28} />
                      <Text style={[styles.splitName, !on && { color: C.faint }]}>{m.name}</Text>
                    </Pressable>
                    {on ? (
                      <View style={styles.splitInputWrap}>
                        {splitType === 'EXACT' ? <Text style={styles.splitUnit}>₹</Text> : null}
                        <TextInput
                          value={(splitType === 'EXACT' ? exact : percent)[m.id] ?? ''}
                          onChangeText={(v) =>
                            splitType === 'EXACT'
                              ? setExact((x) => ({ ...x, [m.id]: v }))
                              : setPercent((x) => ({ ...x, [m.id]: v }))
                          }
                          keyboardType="decimal-pad"
                          placeholder="0"
                          placeholderTextColor={C.faint}
                          style={[styles.splitInput, webNoOutline]}
                        />
                        {splitType === 'PERCENT' ? <Text style={styles.splitUnit}>%</Text> : null}
                      </View>
                    ) : null}
                  </Row>
                );
              })
            )}
            <Text style={[styles.splitHint, split.error ? { color: C.neg } : null]}>{split.error ?? split.hint}</Text>
          </Card>
        ) : null}

        {effect.length ? (
          <Card style={{ backgroundColor: '#FBFBFE' }}>
            <Overline color={C.sub}>What this records</Overline>
            {effect.map((line) => (
              <Row key={line} style={{ gap: 8, marginTop: 6 }}>
                <Icon name="arrow-forward-circle" size={16} color={C.accent} />
                <Text style={styles.effect}>{line}</Text>
              </Row>
            ))}
          </Card>
        ) : null}

        {editing && !readOnly && editing.status === 'ACTIVE' ? (
          <Button title="Delete entry" icon="trash-outline" variant="danger" onPress={remove} />
        ) : null}
      </Page>

      <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={{ width: '100%', maxWidth: MAX_WIDTH, flexDirection: 'row', gap: 10 }}>
          <Button title={readOnly ? 'Close' : 'Cancel'} variant="outline" onPress={pop} style={{ flex: 1 }} />
          {readOnly ? null : (
            <Button title={editing ? 'Update expense' : 'Save expense'} icon="checkmark" onPress={save} style={{ flex: 2 }} />
          )}
        </View>
      </View>
    </View>
  );
}

const METHOD_ICONS: Record<string, string> = {
  Cash: 'cash-outline',
  UPI: 'phone-portrait-outline',
  'Credit card': 'card-outline',
  'Debit card': 'card',
};

function DetectRow({ label, value, onUse }: { label: string; value: string; onUse?: () => void }) {
  return (
    <Row style={{ gap: 6 }}>
      <Text style={{ width: 66, fontSize: 12, color: C.sub }}>{label}</Text>
      <Text style={{ flex: 1, fontSize: 13, fontWeight: '700', color: C.ink }} numberOfLines={1}>
        {value}
      </Text>
      {onUse ? (
        <Pressable onPress={onUse} hitSlop={6}>
          <Text style={styles.link}>Use</Text>
        </Pressable>
      ) : null}
    </Row>
  );
}

function Formula({ label, value, color = C.ink, bold }: { label: string; value: string; color?: string; bold?: boolean }) {
  return (
    <View style={{ alignItems: 'center', flex: 1 }}>
      <Text style={{ fontSize: 11, color: C.sub }}>{label}</Text>
      <Text style={{ fontSize: bold ? 16 : 14, fontWeight: bold ? '800' : '700', color }}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 12, fontWeight: '800', color: C.sub, marginBottom: 8, letterSpacing: 0.6, textTransform: 'uppercase' },
  err: { color: C.neg, fontSize: 12, marginTop: 6, fontWeight: '600' },
  payerName: { fontSize: 16, fontWeight: '800', color: C.ink },
  cardTitle: { fontSize: 16, fontWeight: '800', color: C.ink, marginBottom: 4 },
  engine: { fontSize: 11, color: C.faint },
  thumb: { width: 76, height: 76, borderRadius: R.sm, backgroundColor: C.line },
  detected: { fontSize: 12, fontWeight: '800', color: C.ink, textTransform: 'uppercase', letterSpacing: 0.5 },
  ocrErr: { color: C.warn, fontSize: 12.5, marginTop: 6 },
  ocrText: {
    marginTop: 8,
    padding: 10,
    backgroundColor: '#F7F7FA',
    borderRadius: R.sm,
    fontFamily: 'monospace',
    fontSize: 12,
    color: C.ink,
    lineHeight: 17,
  },
  inlineInput: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: C.lineStrong,
    borderRadius: R.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 15,
    color: C.ink,
  },
  formula: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: S.md,
    paddingTop: S.md,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  op: { fontSize: 18, color: C.sub, fontWeight: '700' },
  link: { color: C.accent, fontWeight: '800', fontSize: 13 },
  splitRow: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line },
  splitName: { fontSize: 15, fontWeight: '700', color: C.ink },
  splitInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: C.lineStrong,
    borderRadius: R.sm,
    paddingHorizontal: 8,
    width: 116,
  },
  splitUnit: { color: C.sub, fontWeight: '700' },
  splitInput: { flex: 1, paddingVertical: 7, fontSize: 15, color: C.ink, textAlign: 'right', minWidth: 0 },
  splitHint: { marginTop: S.md, fontSize: 13, fontWeight: '700', color: C.pos },
  effect: { flex: 1, fontSize: 14, color: C.ink },
  bottom: {
    backgroundColor: C.card,
    borderTopWidth: 1,
    borderTopColor: C.line,
    paddingTop: 10,
    paddingHorizontal: S.lg,
    alignItems: 'center',
  },
});
