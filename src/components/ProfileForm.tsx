import React, { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ProfileInput } from '../api/client';
import { C, R, S } from '../theme';
import { Avatar, Button, Card, Chip, ChipRow, Field, Icon, Muted, Overline, Row, webNoOutline } from './ui';

const EMOJIS = ['🚀', '🛰️', '🧑‍🚀', '🔧', '⚙️', '🔥', '⚡', '🌟', '🎯', '🧠', '😎', '😀', '🦁', '🐯', '🦊', '🐼', '☕', '🍕'];
const SUGGESTED = ['HDFC', 'SBI', 'ICICI', 'Axis', 'Kotak', 'GPay UPI', 'PhonePe UPI', 'Paytm UPI'];

/**
 * The only details the app asks for: a name, a picture (emoji or Google
 * photo) and the names of your own payment accounts.
 */
export function ProfileForm({
  initial,
  googlePhoto,
  submitLabel,
  onSubmit,
  children,
  validate,
}: {
  initial: ProfileInput;
  googlePhoto: string;
  submitLabel: string;
  onSubmit: (p: ProfileInput) => Promise<void>;
  /** Extra fields shown above the button (e.g. the organisation code). */
  children?: ReactNode;
  /** Extra check before submitting; return an error message or null. */
  validate?: () => string | null;
}) {
  const [name, setName] = useState(initial.name);
  const [emoji, setEmoji] = useState(initial.emoji);
  const [photoUrl, setPhotoUrl] = useState(initial.photoUrl);
  const [accounts, setAccounts] = useState<string[]>(initial.accounts);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addAccount = (raw: string) => {
    const a = raw.trim().replace(/\s+/g, ' ').slice(0, 30);
    if (!a || accounts.some((x) => x.toLowerCase() === a.toLowerCase())) return;
    setAccounts([...accounts, a].slice(0, 8));
    setDraft('');
  };

  const submit = async () => {
    const extra = validate?.() ?? null;
    if (!name.trim()) return setError('Please enter your name.');
    if (extra) return setError(extra);
    setError(null);
    setBusy(true);
    try {
      const pending = draft.trim() ? [...accounts, draft.trim()] : accounts;
      await onSubmit({ name: name.trim(), emoji, photoUrl: emoji ? '' : photoUrl, accounts: pending });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: S.md }}>
      <Card>
        <Row style={{ gap: 14, marginBottom: S.md }}>
          <Avatar id="preview" name={name || '?'} emoji={emoji} photoUrl={emoji ? '' : photoUrl} size={64} />
          <View style={{ flex: 1 }}>
            <Field label="Your name" value={name} onChangeText={setName} placeholder="e.g. Uday Kiran Reddy" autoCapitalize="words" style={{ marginBottom: 0 }} />
          </View>
        </Row>
        <Overline color={C.sub}>Profile picture</Overline>
        <View style={styles.emojiGrid}>
          <Pressable onPress={() => { setEmoji(''); setPhotoUrl(''); }} style={[styles.emojiCell, !emoji && !photoUrl && styles.emojiOn]}>
            <Text style={styles.initials}>Aa</Text>
          </Pressable>
          {googlePhoto ? (
            <Pressable onPress={() => { setEmoji(''); setPhotoUrl(googlePhoto); }} style={[styles.emojiCell, !emoji && !!photoUrl && styles.emojiOn]}>
              <Avatar id="g" name={name || '?'} photoUrl={googlePhoto} size={34} />
            </Pressable>
          ) : null}
          {EMOJIS.map((e) => (
            <Pressable key={e} onPress={() => setEmoji(e)} style={[styles.emojiCell, emoji === e && styles.emojiOn]}>
              <Text style={{ fontSize: 24 }}>{e}</Text>
            </Pressable>
          ))}
        </View>
        <Muted style={{ marginTop: 6 }}>
          “Aa” uses your initials{googlePhoto ? ', the photo is your Google picture' : ''}.
        </Muted>
      </Card>

      <Card>
        <Overline color={C.sub}>Your payment accounts</Overline>
        <Muted style={{ marginTop: 4, marginBottom: S.sm }}>
          Name them any way you like — a bank, a UPI app, a card. You pick one when you log a spend. Cash, UPI, credit and
          debit card are always available.
        </Muted>
        {accounts.length ? (
          <View style={{ gap: 6, marginBottom: S.sm }}>
            {accounts.map((a) => (
              <Row key={a} style={styles.account}>
                <Icon name="wallet-outline" size={18} color={C.personal} />
                <Text style={styles.accountText}>{a}</Text>
                <Pressable accessibilityLabel={`Remove ${a}`} onPress={() => setAccounts(accounts.filter((x) => x !== a))} hitSlop={8}>
                  <Icon name="close-circle" size={20} color={C.faint} />
                </Pressable>
              </Row>
            ))}
          </View>
        ) : null}
        <Row style={{ gap: 8 }}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={() => addAccount(draft)}
            placeholder="e.g. HDFC Savings"
            placeholderTextColor={C.faint}
            style={[styles.input, webNoOutline]}
          />
          <Button title="Add" small onPress={() => addAccount(draft)} />
        </Row>
        <ChipRow>
          {SUGGESTED.filter((s) => !accounts.includes(s)).map((s) => (
            <View key={s} style={{ marginTop: 8 }}>
              <Chip label={s} icon="add" onPress={() => addAccount(s)} />
            </View>
          ))}
        </ChipRow>
      </Card>

      {children}

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button title={submitLabel} icon="checkmark" onPress={submit} loading={busy} />
    </View>
  );
}

const styles = StyleSheet.create({
  emojiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: S.sm },
  emojiCell: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: C.sectionHead,
  },
  emojiOn: { borderColor: C.accent, backgroundColor: C.accentSoft },
  initials: { fontWeight: '800', color: C.sub, fontSize: 15 },
  account: { gap: 10, padding: 10, borderRadius: R.md, backgroundColor: C.personalSoft },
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
  error: { color: C.neg, fontWeight: '700', textAlign: 'center' },
});
