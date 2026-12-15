import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { planSettlement, type SettleMode } from '../domain/settle';
import { formatINR, toPaise } from '../lib/money';
import { useStore } from '../state/AppStore';
import { C, MAX_WIDTH, R, S } from '../theme';
import { Avatar, Button, Field, Icon, Row, Segmented } from './ui';
import { useToast } from './Toast';

export interface SettleRequest {
  fromId: string;
  toId: string;
  /** What is owed right now: the full settlement amount. */
  amountPaise: number;
}

/** "Mark as Settled" sheet: settles the whole amount, or a custom part of it and shows what is left. */
export function SettleModal({ req, onClose }: { req: SettleRequest | null; onClose: () => void }) {
  if (!req) return null;
  // A new request mounts a fresh sheet, so the form starts from that request's amount.
  return <SettleSheet key={`${req.fromId}>${req.toId}:${req.amountPaise}`} req={req} onClose={onClose} />;
}

function SettleSheet({ req, onClose }: { req: SettleRequest; onClose: () => void }) {
  const { nameOf, avatarOf, online, recordSettlement } = useStore();
  const toast = useToast();
  const [mode, setMode] = useState<SettleMode>('FULL');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');

  const owed = req.amountPaise;
  const plan = planSettlement(owed, mode, toPaise(amount));
  const partial = mode === 'CUSTOM' && !plan.error && plan.remainingPaise > 0;
  const fieldError =
    mode !== 'CUSTOM' || !amount.trim() ? null : plan.error === 'More than what is owed' ? `More than the ${formatINR(owed)} owed` : plan.error;

  const save = () => {
    if (plan.error) return;
    recordSettlement(req.fromId, req.toId, plan.amountPaise, note, partial ? plan.remainingPaise : 0);
    const left = partial ? ` · ${formatINR(plan.remainingPaise)} still owed` : ' · fully settled';
    toast(
      `Recorded: ${nameOf(req.fromId)} paid ${nameOf(req.toId)} ${formatINR(plan.amountPaise)}${left}${online ? '' : ' — uploads when back online'}`,
      'ok',
    );
    onClose();
  };

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <Text style={styles.title}>Settle up</Text>
          <Row style={{ justifyContent: 'center', gap: 12, marginVertical: S.lg }}>
            <View style={{ alignItems: 'center' }}>
              <Avatar {...avatarOf(req.fromId)} size={44} />
              <Text style={styles.name}>{nameOf(req.fromId)}</Text>
            </View>
            <Icon name="arrow-forward" size={26} color={C.sub} />
            <View style={{ alignItems: 'center' }}>
              <Avatar {...avatarOf(req.toId)} size={44} />
              <Text style={styles.name}>{nameOf(req.toId)}</Text>
            </View>
          </Row>

          <View style={styles.owedBox}>
            <Text style={styles.owedLabel}>Owed now</Text>
            <Text style={styles.owedAmt}>{formatINR(owed)}</Text>
          </View>

          <Segmented<SettleMode>
            options={[
              { value: 'FULL', label: 'Full settlement', sub: formatINR(owed) },
              { value: 'CUSTOM', label: 'Custom amount', sub: 'pay part now' },
            ]}
            value={mode}
            onChange={setMode}
          />

          {mode === 'CUSTOM' ? (
            <>
              <Field
                label="Amount paid now"
                prefix="₹"
                value={amount}
                onChangeText={setAmount}
                keyboardType="decimal-pad"
                placeholder={`up to ${formatINR(owed).replace('₹', '')}`}
                error={fieldError}
              />
              <View style={styles.remainBox}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text style={styles.remainLabel}>Paying now</Text>
                  <Text style={styles.remainValue}>{plan.error ? '—' : formatINR(plan.amountPaise)}</Text>
                </Row>
                <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
                  <Text style={styles.remainLabel}>Still owed after this</Text>
                  <Text style={[styles.remainValue, { color: partial ? C.neg : C.pos }]}>
                    {plan.error ? '—' : plan.remainingPaise ? formatINR(plan.remainingPaise) : 'Nothing — fully settled'}
                  </Text>
                </Row>
              </View>
            </>
          ) : (
            <Text style={styles.fullHint}>Clears the whole {formatINR(owed)}.</Text>
          )}

          <Field label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. UPI ref 4521" />
          <Row style={{ gap: 10 }}>
            <Button title="Cancel" variant="outline" onPress={onClose} style={{ flex: 1 }} />
            <Button
              title={partial ? `Record ${formatINR(plan.amountPaise)}` : 'Settle in full'}
              onPress={save}
              disabled={!!plan.error}
              style={{ flex: 2 }}
            />
          </Row>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,15,30,0.45)', justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: MAX_WIDTH,
    backgroundColor: C.card,
    borderTopLeftRadius: R.lg + 4,
    borderTopRightRadius: R.lg + 4,
    padding: S.xl,
    paddingBottom: 36,
  },
  title: { fontSize: 20, fontWeight: '800', color: C.ink, textAlign: 'center' },
  name: { marginTop: 6, fontWeight: '700', color: C.ink },
  owedBox: { alignItems: 'center', marginBottom: S.md },
  owedLabel: { color: C.sub, fontSize: 13, fontWeight: '600' },
  owedAmt: { color: C.ink, fontSize: 26, fontWeight: '800', marginTop: 2 },
  fullHint: { color: C.sub, textAlign: 'center', marginVertical: S.md },
  remainBox: { backgroundColor: C.bg, borderRadius: R.md, padding: S.md, marginBottom: S.md },
  remainLabel: { color: C.sub, fontSize: 13, fontWeight: '600' },
  remainValue: { color: C.ink, fontSize: 14, fontWeight: '800' },
});
