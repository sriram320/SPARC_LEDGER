/**
 * Before the main app: sign in → (new) fill in your details + organisation
 * code → wait for an admin to approve → in.
 */
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ProfileForm } from '../components/ProfileForm';
import { useToast } from '../components/Toast';
import { Avatar, Banner, Button, Card, Field, Icon, Muted, Page, Row } from '../components/ui';
import { APP_NAME, DEV_LOGIN, SPARC_API_URL } from '../config';
import { LEVEL_HELP, LEVEL_NAMES } from '../domain/access';
import { googleAuth } from '../google/auth';
import { ScreenHeader, useNav } from '../navigation';
import { useStore } from '../state/AppStore';
import { C, S } from '../theme';

function Shell({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top }}>
      <Page>{children}</Page>
    </View>
  );
}

function Brand({ subtitle }: { subtitle: string }) {
  const { data } = useStore();
  return (
    <View style={{ alignItems: 'center', marginTop: S.xl, marginBottom: S.md }}>
      <View style={styles.logo}>
        <Icon name="rocket" size={36} color={C.white} />
      </View>
      <Text style={styles.app}>{APP_NAME}</Text>
      <Text style={styles.org}>{data.org.name}</Text>
      <Muted style={{ textAlign: 'center', marginTop: S.sm }}>{subtitle}</Muted>
    </View>
  );
}

// ------------------------------------------------------------------ sign in

export function SignInScreen() {
  const { signIn } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [devEmail, setDevEmail] = useState('');
  const [devName, setDevName] = useState('');

  const go = async (dev?: { email: string; name: string }) => {
    setBusy(true);
    setError(null);
    try {
      await signIn(dev);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell>
      <Brand subtitle="Team expenses, bill splits and company spending — in one ledger." />
      {!SPARC_API_URL ? (
        <Banner kind="warn" text="The server address is not set (EXPO_PUBLIC_SPARC_API_URL). See docs/SERVER_SETUP.md." />
      ) : null}
      <Card>
        <Text style={styles.h}>Sign in</Text>
        <Muted style={{ marginBottom: S.md }}>
          Use your Google account. New here? After signing in you enter the organisation code from your admin and ask to join.
        </Muted>
        {googleAuth.isConfigured() ? (
          <Button title="Sign in with Google" icon="logo-google" onPress={() => go()} loading={busy} variant="dark" />
        ) : (
          <Banner kind="info" text={googleAuth.setupHint} />
        )}
      </Card>

      {DEV_LOGIN ? (
        <Card style={{ borderWidth: 1.5, borderColor: C.lineStrong, borderStyle: 'dashed' }}>
          <Text style={styles.h}>Developer sign-in</Text>
          <Muted style={{ marginBottom: S.md }}>
            Local testing only — works with the test server (npm run server), never with the real one. Use the owner’s e-mail
            to be the admin, any other e-mail to be a new member.
          </Muted>
          <Field label="E-mail" value={devEmail} onChangeText={setDevEmail} placeholder="name@example.com" autoCapitalize="none" keyboardType="email-address" />
          <Field label="Name" value={devName} onChangeText={setDevName} placeholder="Uday Kiran Reddy" autoCapitalize="words" />
          <Button
            title="Sign in for testing"
            variant="outline"
            loading={busy}
            disabled={!devEmail.trim()}
            onPress={() => go({ email: devEmail.trim(), name: devName.trim() })}
          />
        </Card>
      ) : null}

      {error ? <Banner kind="error" text={error} /> : null}
    </Shell>
  );
}

// ------------------------------------------------------------------ join

export function JoinScreen({ onDone }: { onDone: () => void }) {
  const { session, me, join, signOut } = useStore();
  const isOwner = !!session?.isOwner;
  const [code, setCode] = useState('');
  const initial = me
    ? { name: me.name, emoji: me.emoji, photoUrl: me.photoUrl, accounts: me.accounts }
    : { name: session?.name ?? '', emoji: '', photoUrl: session?.picture ?? '', accounts: [] };

  return (
    <Shell>
      <Brand subtitle={isOwner ? 'Set up your organisation' : 'Ask to join your organisation'} />
      <Row style={{ justifyContent: 'center', gap: 6 }}>
        <Icon name="mail-outline" size={15} color={C.sub} />
        <Muted>{session?.email}</Muted>
      </Row>
      <ProfileForm
        initial={initial}
        googlePhoto={session?.picture ?? ''}
        submitLabel={isOwner ? 'Create organisation' : 'Request access'}
        validate={() => (!isOwner && !code.trim() ? 'Enter the organisation code from your admin.' : null)}
        onSubmit={async (p) => {
          await join({ ...p, code: code.trim() });
          onDone();
        }}
      >
        {isOwner ? (
          <Banner
            kind="ok"
            text="You own this organisation — you are the Level 1 admin. Next you get the organisation code to share with your team."
          />
        ) : (
          <Card>
            <Field
              label="Organisation code"
              value={code}
              onChangeText={setCode}
              placeholder="e.g. SPARC-7KQ2M9"
              autoCapitalize="characters"
              hint="Ask your admin for it. An admin approves your request and sets your access level."
              style={{ marginBottom: 0 }}
            />
          </Card>
        )}
      </ProfileForm>
      <Button title="Sign out" variant="ghost" onPress={signOut} />
    </Shell>
  );
}

// ------------------------------------------------------------------ waiting / no access

export function WaitingScreen({ onEdit }: { onEdit: () => void }) {
  const { me, session, syncNow, syncing, signOut } = useStore();
  const toast = useToast();
  const pending = me?.status === 'PENDING';

  const check = async () => {
    try {
      await syncNow({ manual: true });
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };

  return (
    <Shell>
      <Brand subtitle={pending ? 'Your request is with the admin' : 'No access right now'} />
      <Card style={{ alignItems: 'center' }}>
        {me ? <Avatar id={me.id} name={me.name} emoji={me.emoji} photoUrl={me.photoUrl} size={64} /> : null}
        <Text style={[styles.h, { marginTop: S.sm }]}>{me?.name}</Text>
        <Muted>{session?.email}</Muted>
        <View style={{ marginTop: S.md, width: '100%' }}>
          {pending ? (
            <Banner kind="info" text="Request sent. An admin has to approve it and choose your access level. The app opens by itself once you are approved." />
          ) : me?.status === 'REJECTED' ? (
            <Banner kind="error" text="An admin declined your request. Check the organisation code with them and ask again." />
          ) : (
            <Banner kind="error" text="An admin removed your access. You can ask to join again." />
          )}
        </View>
      </Card>
      {pending ? <Button title="Check now" icon="refresh" onPress={check} loading={syncing} /> : null}
      <Button title={pending ? 'Change my details' : 'Ask to join again'} variant="outline" onPress={onEdit} />
      <Button title="Sign out" variant="ghost" onPress={signOut} />
      <Card style={{ backgroundColor: '#FBFBFE' }}>
        <Text style={styles.small}>Access levels</Text>
        {([1, 2, 3] as const).map((l) => (
          <Muted key={l}>
            <Text style={{ fontWeight: '800', color: C.ink }}>Level {l} · {LEVEL_NAMES[l]}</Text> — {LEVEL_HELP[l]}
          </Muted>
        ))}
      </Card>
    </Shell>
  );
}

// ------------------------------------------------------------------ my profile (route)

export function ProfileScreen() {
  const { me, session, perms, updateProfile } = useStore();
  const { pop } = useNav();
  const toast = useToast();
  if (!me) return null;
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScreenHeader title="My profile" />
      <Page>
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <Muted>{session?.email}</Muted>
            <Text style={styles.level}>
              {me.isOwner ? 'Owner · Level 1' : `Level ${perms.level} · ${perms.level ? LEVEL_NAMES[perms.level] : ''}`}
              {me.level === 1 && me.adminUntil ? ` until ${me.adminUntil}` : ''}
            </Text>
          </Row>
        </Card>
        <ProfileForm
          initial={{ name: me.name, emoji: me.emoji, photoUrl: me.photoUrl, accounts: me.accounts }}
          googlePhoto={session?.picture ?? ''}
          submitLabel="Save profile"
          onSubmit={async (p) => {
            await updateProfile(p);
            toast('Profile saved', 'ok');
            pop();
          }}
        />
        <Muted style={{ textAlign: 'center' }}>Saving your profile needs an internet connection.</Muted>
      </Page>
    </View>
  );
}

const styles = StyleSheet.create({
  logo: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: C.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  app: { fontSize: 26, fontWeight: '800', color: C.ink, marginTop: S.md },
  org: { fontSize: 13, fontWeight: '700', color: C.sub, marginTop: 2, textAlign: 'center' },
  h: { fontSize: 18, fontWeight: '800', color: C.ink, marginBottom: 4 },
  small: { fontSize: 12, fontWeight: '800', color: C.sub, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6 },
  level: { fontSize: 13, fontWeight: '800', color: C.company },
});
