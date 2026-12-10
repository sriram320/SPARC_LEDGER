import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { formatINR, paiseToInput, toPaise } from '../lib/money';
import { useStore } from '../state/AppStore';
import { C, MAX_WIDTH, R, S } from '../theme';
import { Avatar, Button, Field, Icon, Row } from './ui';
import { useToast } from './Toast';

export interface SettleRequest {
  fromId: string;
  toId: string;
  amountPaise: number;
}

/** "Mark as Settled" sheet: records a settlement transaction (editable amount for part-payments). */
export function SettleModal({ req, onClose }: { req: SettleRequest | null; onClose: () => void }) {
  if (!req) return null;
  // A new request mounts a fresh sheet, so the form starts from that request's amount.
  return <SettleSheet key={`${req.fromId}>${req.toId}:${req.amountPaise}`} req={req} onClose={onClose} />;
}

function SettleSheet({ req, onClose }: { req: SettleRequest; onClose: () => void }) {
  const { nameOf, avatarOf, online, recordSettlement } = useStore();
  const toast = useToast();
  const [amount, setAmount] = useState(() => paiseToInput(req.amountPaise));
  const [note, setNote] = useState('');

  const p = toPaise(amount);
  const err = p === null || p <= 0 ? 'Enter an amount' : null;

  const save = () => {
    if (err || p === null) return;
    recordSettlement(req.fromId, req.toId, p, note);
    toast(`Recorded: ${nameOf(req.fromId)} paid ${nameOf(req.toId)} ${formatINR(p)}${online ? '' : ' — uploads when back online'}`, 'ok');
    onClose();
  };

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <Text style={styles.title}>Mark as settled</Text>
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
          <Field label="Amount paid" prefix="₹" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" error={err} />
          <Field label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. UPI ref 4521" />
          <Row style={{ gap: 10 }}>
            <Button title="Cancel" variant="outline" onPress={onClose} style={{ flex: 1 }} />
            <Button title="Record settlement" onPress={save} disabled={!!err} style={{ flex: 2 }} />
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
});
