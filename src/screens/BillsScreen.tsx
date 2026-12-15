import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ReceiptImage } from '../components/ReceiptImage';
import { Badge, Button, Card, Empty, Muted, Overline, Page, Row, Title } from '../components/ui';
import { parseBillText } from '../domain/receiptParse';
import { prettyDate } from '../lib/dates';
import { formatINR } from '../lib/money';
import { openUrl } from '../lib/platform';
import { ScreenHeader, useNav } from '../navigation';
import { OCR_ENGINE } from '../receipts/ocr';
import { canEditTxn } from '../domain/access';
import { useStore } from '../state/AppStore';
import { useRefresh } from '../state/useRefresh';
import { C, R, S } from '../theme';

export function BillsScreen() {
  const refresh = useRefresh();
  const { data, nameOf } = useStore();
  const { push } = useNav();
  const bills = data.transactions
    .filter((t) => t.receipt && t.entryType === 'EXPENSE')
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  const inDrive = bills.filter((t) => t.receipt?.driveUrl).length;

  return (
    <Page onRefresh={refresh}>
      <Title>Bills</Title>
      <Muted>Optional: add a bill photo to any entry if you want to keep it. Photos upload to Google Drive by themselves and show up, picture and all, in the sheet’s “Bills” tab with the text read from them.</Muted>

      <Card>
        <Row style={{ gap: 10 }}>
          <Button title="Scan a bill" icon="camera" onPress={() => push({ name: 'add', scan: 'camera' })} style={{ flex: 1 }} />
          <Button title="Upload" icon="image" variant="outline" onPress={() => push({ name: 'add', scan: 'library' })} style={{ flex: 1 }} />
        </Row>
        <Row style={{ justifyContent: 'space-around', marginTop: S.lg }}>
          <Stat n={bills.length} label="bills" />
          <Stat n={inDrive} label="in Drive" />
          <Stat n={bills.length - inDrive} label="waiting upload" />
        </Row>
        <Muted style={{ textAlign: 'center', marginTop: S.sm, fontSize: 11 }}>Text extraction: {OCR_ENGINE}</Muted>
      </Card>

      {bills.length === 0 ? (
        <Card>
          <Empty icon="receipt-outline" text="No bills yet. Scan one — the amount, date and shop are filled in for you." />
        </Card>
      ) : (
        bills.map((t) => (
          <Pressable key={t.id} onPress={() => push({ name: 'bill', txnId: t.id })}>
            <Card style={styles.bill}>
              <ReceiptImage receipt={t.receipt} size={64} />
              <View style={{ flex: 1 }}>
                <Text style={styles.billTitle} numberOfLines={1}>
                  {t.description || t.category}
                </Text>
                <Text style={styles.billSub}>
                  {prettyDate(t.date)} · {nameOf(t.paidById)} · {t.category}
                </Text>
                <Row style={{ gap: 5, marginTop: 6 }}>
                  <Badge kind={t.accountType === 'COMPANY' ? 'company' : 'personal'} />
                  {t.receipt?.driveUrl ? <Badge kind="synced" text="IN DRIVE" /> : <Badge kind="pending" text="WAITING UPLOAD" />}
                  {t.receipt?.ocrText ? <Badge kind="bill" text="TEXT" /> : null}
                  {t.status === 'VOID' ? <Badge kind="void" /> : null}
                </Row>
              </View>
              <Text style={styles.billAmt}>{formatINR(t.totalPaise)}</Text>
            </Card>
          </Pressable>
        ))
      )}
    </Page>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <Text style={{ fontSize: 22, fontWeight: '800', color: C.ink }}>{n}</Text>
      <Text style={{ fontSize: 12, color: C.sub }}>{label}</Text>
    </View>
  );
}

export function BillDetailScreen({ txnId }: { txnId: string }) {
  const { data, nameOf, meId, perms } = useStore();
  const { push } = useNav();
  const t = data.transactions.find((x) => x.id === txnId);
  const editable = !!t && canEditTxn(t, meId, perms.level);
  if (!t || !t.receipt) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <ScreenHeader title="Bill" />
        <Empty text="Bill not found." />
      </View>
    );
  }
  const parsed = t.receipt.ocrText ? parseBillText(t.receipt.ocrText) : null;
  const mismatch = parsed?.totalPaise && parsed.totalPaise !== t.totalPaise;

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScreenHeader title={t.description || 'Bill'} />
      <Page>
        <Card style={{ padding: S.sm }}>
          <ReceiptImage receipt={t.receipt} full />
          {t.receipt.driveUrl ? (
            <Button title={/drive\.google\.com/.test(t.receipt.driveUrl) ? 'Open in Google Drive' : 'Open photo'} icon="open-outline" variant="outline" small onPress={() => openUrl(t.receipt!.driveUrl)} style={{ marginTop: S.sm }} />
          ) : (
            <Muted style={{ textAlign: 'center', marginTop: S.sm }}>Uploads to Google Drive and the sheet’s Bills tab automatically when online.</Muted>
          )}
        </Card>

        <Card>
          <Overline color={C.sub}>Logged entry</Overline>
          <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
            <Text style={styles.billTitle}>{t.category}</Text>
            <Text style={styles.billAmt}>{formatINR(t.totalPaise)}</Text>
          </Row>
          <Muted>
            {t.date} {t.time} · paid by {nameOf(t.paidById)} ({t.accountType === 'COMPANY' ? 'Company' : 'Personal'}{t.bankDetails ? ` · ${t.bankDetails}` : ''})
            {t.sponsoredPaise ? ` · ${formatINR(t.sponsoredPaise)} sponsored` : ''}
          </Muted>
          {mismatch ? (
            <Text style={{ color: C.warn, marginTop: 8, fontSize: 13, fontWeight: '600' }}>
              The bill reads {formatINR(parsed!.totalPaise!)} — the entry says {formatINR(t.totalPaise)}.
            </Text>
          ) : null}
          {t.entryType === 'EXPENSE' && editable ? (
            <Button title="Edit entry" icon="create-outline" variant="outline" small onPress={() => push({ name: 'add', editId: t.id })} style={{ marginTop: S.md }} />
          ) : null}
        </Card>

        <Card>
          <Overline color={C.sub}>Extracted text</Overline>
          {parsed ? (
            <View style={styles.parsed}>
              <Text style={styles.parsedLine}>Total: {parsed.totalPaise ? formatINR(parsed.totalPaise) : '—'}</Text>
              <Text style={styles.parsedLine}>Date: {parsed.date ?? '—'}</Text>
              <Text style={styles.parsedLine}>Merchant: {parsed.merchant ?? '—'}</Text>
            </View>
          ) : null}
          {t.receipt.ocrText ? (
            <Text selectable style={styles.ocr}>
              {t.receipt.ocrText}
            </Text>
          ) : (
            <Muted>No text was extracted from this bill.</Muted>
          )}
        </Card>
      </Page>
    </View>
  );
}

const styles = StyleSheet.create({
  bill: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: S.md },
  billTitle: { fontSize: 15, fontWeight: '800', color: C.ink },
  billSub: { fontSize: 12.5, color: C.sub, marginTop: 2 },
  billAmt: { fontSize: 16, fontWeight: '800', color: C.ink },
  parsed: { backgroundColor: C.accentSoft, borderRadius: R.sm, padding: 10, marginTop: 8 },
  parsedLine: { fontSize: 13, color: C.ink, fontWeight: '600', marginVertical: 1 },
  ocr: {
    marginTop: 10,
    padding: 12,
    backgroundColor: '#F7F7FA',
    borderRadius: R.sm,
    fontFamily: 'monospace',
    fontSize: 12,
    lineHeight: 17,
    color: C.ink,
  },
});
