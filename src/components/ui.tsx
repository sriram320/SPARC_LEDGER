import { Ionicons } from '@expo/vector-icons';
import React, { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type KeyboardTypeOptions,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { C, MAX_WIDTH, R, S, avatarColor, shadow } from '../theme';
import { PullScroll } from './PullScroll';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Browsers draw a focus outline inside our bordered inputs — the wrapper border is enough. */
export const webNoOutline = (Platform.OS === 'web' ? { outlineStyle: 'none' } : null) as TextStyle | null;

export function Icon({ name, size = 20, color = C.ink }: { name: string; size?: number; color?: string }) {
  return <Ionicons name={name as IconName} size={size} color={color} />;
}

// ----------------------------------------------------------------- layout

/** A scrolling page. With `onRefresh`, pulling it down refreshes. */
export function Page({ children, onRefresh }: { children: ReactNode; onRefresh?: () => Promise<unknown> }) {
  return (
    <PullScroll
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={st.pageContent}
      keyboardShouldPersistTaps="handled"
      onRefresh={onRefresh}
    >
      <View style={st.pageInner}>{children}</View>
    </PullScroll>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[st.card, style]}>{children}</View>;
}

export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center' }, style]}>{children}</View>;
}

export function Spacer({ h = S.md }: { h?: number }) {
  return <View style={{ height: h }} />;
}

export function Divider() {
  return <View style={{ height: 1, backgroundColor: C.line, marginVertical: S.sm }} />;
}

// ----------------------------------------------------------------- text

export function Title({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[st.title, style]}>{children}</Text>;
}

export function Overline({ children, color = C.ink }: { children: ReactNode; color?: string }) {
  return <Text style={[st.overline, { color }]}>{children}</Text>;
}

export function Muted({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[st.muted, style]}>{children}</Text>;
}

// ----------------------------------------------------------------- buttons

type Variant = 'primary' | 'dark' | 'outline' | 'ghost' | 'danger' | 'soft';

export function Button({
  title,
  onPress,
  variant = 'primary',
  icon,
  disabled,
  loading,
  small,
  style,
}: {
  title: string;
  onPress?: () => void;
  variant?: Variant;
  icon?: string;
  disabled?: boolean;
  loading?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const v = VARIANTS[variant];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={disabled || loading ? undefined : onPress}
      style={({ pressed }) => [
        st.btn,
        small && st.btnSmall,
        { backgroundColor: v.bg, borderColor: v.border },
        (disabled || loading) && { opacity: 0.45 },
        pressed && { opacity: 0.8 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={small ? 16 : 19} color={v.fg} /> : null}
          <Text style={[st.btnText, small && { fontSize: 13 }, { color: v.fg }, icon ? { marginLeft: 6 } : null]}>
            {title}
          </Text>
        </>
      )}
    </Pressable>
  );
}

const VARIANTS: Record<Variant, { bg: string; fg: string; border: string }> = {
  primary: { bg: C.accent, fg: C.white, border: C.accent },
  dark: { bg: C.ink, fg: C.white, border: C.ink },
  outline: { bg: C.card, fg: C.ink, border: C.lineStrong },
  ghost: { bg: 'transparent', fg: C.ink, border: 'transparent' },
  danger: { bg: C.card, fg: C.neg, border: '#F4C7C5' },
  soft: { bg: C.accentSoft, fg: C.accent, border: C.accentSoft },
};

export function IconButton({
  name,
  onPress,
  color = C.ink,
  size = 22,
  label,
}: {
  name: string;
  onPress?: () => void;
  color?: string;
  size?: number;
  label?: string;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      hitSlop={10}
      style={({ pressed }) => [st.iconBtn, pressed && { backgroundColor: C.line }]}
    >
      <Icon name={name} size={size} color={color} />
    </Pressable>
  );
}

// ----------------------------------------------------------------- chips & badges

export function Chip({
  label,
  selected,
  onPress,
  color = C.ink,
  icon,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  color?: string;
  icon?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        st.chip,
        selected ? { backgroundColor: color, borderColor: color } : null,
        pressed && { opacity: 0.8 },
      ]}
    >
      {icon ? <Icon name={icon} size={15} color={selected ? C.white : color} /> : null}
      <Text style={[st.chipText, { color: selected ? C.white : C.ink }, icon ? { marginLeft: 5 } : null]}>{label}</Text>
    </Pressable>
  );
}

export function ChipRow({ children }: { children: ReactNode }) {
  return <View style={st.chipRow}>{children}</View>;
}

type BadgeKind = 'personal' | 'company' | 'sponsor' | 'pending' | 'synced' | 'void' | 'settlement' | 'bill';

export function Badge({ kind, text }: { kind: BadgeKind; text?: string }) {
  const map: Record<BadgeKind, { bg: string; fg: string; label: string; border?: string }> = {
    personal: { bg: C.personalSoft, fg: '#0D7A71', label: 'PERSONAL' },
    company: { bg: C.company, fg: C.white, label: 'COMPANY' },
    sponsor: { bg: C.sponsorSoft, fg: '#8A5A00', label: 'SPONSORED' },
    pending: { bg: '#FFF1DB', fg: '#A15C00', label: 'PENDING' },
    synced: { bg: C.posSoft, fg: C.synced, label: 'SYNCED' },
    void: { bg: C.negSoft, fg: C.neg, label: 'DELETED' },
    settlement: { bg: C.line, fg: C.sub, label: 'SETTLEMENT' },
    bill: { bg: '#E8EEFE', fg: '#3559C7', label: 'BILL' },
  };
  const s = map[kind];
  return (
    <View style={[st.badge, { backgroundColor: s.bg }]}>
      <Text style={[st.badgeText, { color: s.fg }]}>{text ?? s.label}</Text>
    </View>
  );
}

// ----------------------------------------------------------------- inputs

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  multiline,
  error,
  hint,
  autoFocus,
  prefix,
  big,
  autoCapitalize,
  style,
}: {
  label?: string;
  value: string;
  onChangeText: (s: string) => void;
  placeholder?: string;
  keyboardType?: KeyboardTypeOptions;
  multiline?: boolean;
  error?: string | null;
  hint?: string;
  autoFocus?: boolean;
  prefix?: string;
  big?: boolean;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ marginBottom: S.md }, style]}>
      {label ? <Text style={st.label}>{label}</Text> : null}
      <View style={[st.inputWrap, error ? { borderColor: C.neg } : null, big && { paddingVertical: 6 }]}>
        {prefix ? <Text style={[st.prefix, big && { fontSize: 30 }]}>{prefix}</Text> : null}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={C.faint}
          keyboardType={keyboardType}
          multiline={multiline}
          autoFocus={autoFocus}
          autoCapitalize={autoCapitalize}
          style={[st.input, webNoOutline, big && st.inputBig, multiline && { minHeight: 64, textAlignVertical: 'top' }]}
        />
      </View>
      {error ? <Text style={st.error}>{error}</Text> : hint ? <Text style={st.hint}>{hint}</Text> : null}
    </View>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  activeColor = C.ink,
}: {
  options: { value: T; label: string; sub?: string }[];
  value: T | null;
  onChange: (v: T) => void;
  activeColor?: string;
}) {
  return (
    <View style={st.seg}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            style={[st.segItem, on && { backgroundColor: activeColor }]}
          >
            <Text style={[st.segText, on && { color: C.white }]}>{o.label}</Text>
            {o.sub ? (
              <Text style={[st.segSub, on && { color: 'rgba(255,255,255,0.85)' }]} numberOfLines={1}>
                {o.sub}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

// ----------------------------------------------------------------- sections

/** Collapsible card like the meal sections in the reference design. */
export function SectionCard({
  title,
  subtitle,
  icon,
  iconColor = C.ink,
  onAdd,
  right,
  initiallyOpen = true,
  children,
}: {
  title: string;
  subtitle?: string;
  icon?: string;
  iconColor?: string;
  onAdd?: () => void;
  right?: ReactNode;
  initiallyOpen?: boolean;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <View style={[st.card, { padding: 0, overflow: 'hidden' }]}>
      <Pressable onPress={() => setOpen((o) => !o)} style={[st.sectionHead, open && { backgroundColor: C.sectionHead }]}>
        {onAdd ? (
          <Pressable onPress={onAdd} hitSlop={10} style={{ marginRight: 10 }}>
            <Icon name="add" size={22} color={C.ink} />
          </Pressable>
        ) : icon ? (
          <View style={{ marginRight: 10 }}>
            <Icon name={icon} size={20} color={iconColor} />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          <Text style={st.sectionTitle}>{title}</Text>
          {subtitle ? (
            <Text style={st.sectionSub} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {right}
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={20} color={C.sub} />
      </Pressable>
      {open ? <View>{children}</View> : null}
    </View>
  );
}

export function ListItem({
  icon,
  iconColor = C.ink,
  avatar,
  title,
  subtitle,
  right,
  rightSub,
  rightColor = C.ink,
  onPress,
  badges,
}: {
  icon?: string;
  iconColor?: string;
  avatar?: AvatarInfo;
  title: string;
  subtitle?: string;
  right?: string;
  rightSub?: string;
  rightColor?: string;
  onPress?: () => void;
  badges?: ReactNode;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [st.item, pressed && onPress ? { backgroundColor: '#F8F8FB' } : null]}>
      {avatar ? (
        <Avatar {...avatar} />
      ) : icon ? (
        <View style={{ width: 34, alignItems: 'center' }}>
          <Icon name={icon} size={20} color={iconColor} />
        </View>
      ) : null}
      <View style={{ flex: 1, marginLeft: icon || avatar ? 10 : 0 }}>
        <Text style={st.itemTitle} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={st.itemSub} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
        {badges ? <View style={st.badgeRow}>{badges}</View> : null}
      </View>
      {right !== undefined ? (
        <View style={{ alignItems: 'flex-end', marginLeft: 8 }}>
          <Text style={[st.itemRight, { color: rightColor }]}>{right}</Text>
          {rightSub ? <Text style={st.itemRightSub}>{rightSub}</Text> : null}
        </View>
      ) : null}
    </Pressable>
  );
}

export interface AvatarInfo {
  id: string;
  name: string;
  emoji?: string;
  photoUrl?: string;
}

export function Avatar({ id, name, emoji, photoUrl, size = 34 }: AvatarInfo & { size?: number }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
  const [photoFailed, setPhotoFailed] = useState(false);
  const showPhoto = !!photoUrl && !emoji && !photoFailed;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: id === 'COMPANY' ? C.company : emoji ? C.sectionHead : avatarColor(id),
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {id === 'COMPANY' ? (
        <Icon name="business" size={size * 0.5} color={C.white} />
      ) : emoji ? (
        <Text style={{ fontSize: size * 0.56 }}>{emoji}</Text>
      ) : showPhoto ? (
        <Image source={{ uri: photoUrl }} style={{ width: size, height: size }} onError={() => setPhotoFailed(true)} />
      ) : (
        <Text style={{ color: C.white, fontWeight: '800', fontSize: size * 0.38 }}>{initials || '?'}</Text>
      )}
    </View>
  );
}

// ----------------------------------------------------------------- dropdown

export interface SelectOption {
  value: string;
  label: string;
  sub?: string;
  icon?: string;
}

/** A dropdown: shows the chosen value; tapping opens the list of options. */
export function Select({
  label,
  value,
  options,
  onChange,
  placeholder = 'Choose…',
  hint,
}: {
  label?: string;
  value: string;
  options: SelectOption[];
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <View style={{ marginBottom: S.md }}>
      {label ? <Text style={st.label}>{label}</Text> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label ? `${label}: ${current?.label ?? placeholder}` : undefined}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [st.inputWrap, { paddingVertical: 11 }, pressed && { backgroundColor: '#F8F8FB' }]}
      >
        {current?.icon ? <Icon name={current.icon} size={18} color={C.sub} /> : null}
        <Text
          style={[st.input, { paddingVertical: 0, marginLeft: current?.icon ? 8 : 0 }, !current && { color: C.faint }]}
          numberOfLines={1}
        >
          {current?.label ?? (value || placeholder)}
        </Text>
        <Icon name="chevron-down" size={18} color={C.sub} />
      </Pressable>
      {hint ? <Text style={st.hint}>{hint}</Text> : null}
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={st.sheetBackdrop} onPress={() => setOpen(false)}>
          <Pressable style={st.sheet} onPress={() => undefined}>
            {label ? <Text style={[st.label, { marginBottom: S.sm }]}>{label}</Text> : null}
            <ScrollView style={{ maxHeight: 420 }}>
              {options.map((o) => {
                const on = o.value === value;
                return (
                  <Pressable
                    key={o.value || '__none'}
                    accessibilityRole="button"
                    onPress={() => {
                      onChange(o.value);
                      setOpen(false);
                    }}
                    style={({ pressed }) => [st.option, on && { backgroundColor: C.accentSoft }, pressed && { opacity: 0.8 }]}
                  >
                    {o.icon ? <Icon name={o.icon} size={19} color={on ? C.accent : C.sub} /> : null}
                    <View style={{ flex: 1, marginLeft: o.icon ? 10 : 0 }}>
                      <Text style={[st.optionText, on && { color: C.accent }]}>{o.label}</Text>
                      {o.sub ? <Text style={st.itemSub}>{o.sub}</Text> : null}
                    </View>
                    {on ? <Icon name="checkmark" size={20} color={C.accent} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

export function ProgressBar({ ratio, color = C.accent }: { ratio: number; color?: string }) {
  const pct = Math.max(0, Math.min(1, ratio)) * 100;
  return (
    <View style={st.track}>
      <View style={{ width: `${pct}%`, height: '100%', backgroundColor: ratio > 1 ? C.neg : color, borderRadius: 4 }} />
    </View>
  );
}

export function Banner({
  kind = 'info',
  text,
  action,
  onAction,
}: {
  kind?: 'info' | 'warn' | 'error' | 'ok';
  text: string;
  action?: string;
  onAction?: () => void;
}) {
  const map = {
    info: { bg: '#EEF1FB', fg: '#3446A0', icon: 'information-circle' },
    warn: { bg: C.warnSoft, fg: C.warn, icon: 'alert-circle' },
    error: { bg: C.negSoft, fg: C.neg, icon: 'close-circle' },
    ok: { bg: C.posSoft, fg: C.pos, icon: 'checkmark-circle' },
  }[kind];
  return (
    <View style={[st.banner, { backgroundColor: map.bg }]}>
      <Icon name={map.icon} size={18} color={map.fg} />
      <Text style={[st.bannerText, { color: map.fg }]}>{text}</Text>
      {action ? (
        <Pressable onPress={onAction} hitSlop={8}>
          <Text style={[st.bannerAction, { color: map.fg }]}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Empty({ icon = 'leaf-outline', text }: { icon?: string; text: string }) {
  return (
    <View style={{ alignItems: 'center', padding: S.xl }}>
      <Icon name={icon} size={30} color={C.faint} />
      <Text style={[st.muted, { textAlign: 'center', marginTop: 8 }]}>{text}</Text>
    </View>
  );
}

// ----------------------------------------------------------------- styles

export const st = StyleSheet.create({
  pageContent: { paddingBottom: 120, alignItems: 'center' },
  pageInner: { width: '100%', maxWidth: MAX_WIDTH, padding: S.lg, gap: S.md },
  card: { backgroundColor: C.card, borderRadius: R.lg, padding: S.lg, ...shadow },
  title: { fontSize: 22, fontWeight: '800', color: C.ink, letterSpacing: -0.3 },
  overline: { fontSize: 12, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' },
  muted: { fontSize: 13, color: C.sub, lineHeight: 18 },
  btn: {
    minHeight: 50,
    borderRadius: R.pill,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    borderWidth: 1.5,
  },
  btnSmall: { minHeight: 36, paddingHorizontal: 12 },
  btnText: { fontSize: 15, fontWeight: '700' },
  iconBtn: { padding: 6, borderRadius: R.pill },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: R.pill,
    borderWidth: 1.5,
    borderColor: C.lineStrong,
    backgroundColor: C.card,
  },
  chipText: { fontSize: 14, fontWeight: '600' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  badge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  badgeText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 5 },
  label: { fontSize: 12, fontWeight: '800', color: C.sub, marginBottom: 6, letterSpacing: 0.6, textTransform: 'uppercase' },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: C.lineStrong,
    borderRadius: R.md,
    backgroundColor: C.card,
    paddingHorizontal: 12,
  },
  prefix: { fontSize: 18, fontWeight: '700', color: C.sub, marginRight: 4 },
  input: { flex: 1, fontSize: 16, color: C.ink, paddingVertical: 11, minWidth: 0 },
  inputBig: { fontSize: 34, fontWeight: '800', paddingVertical: 4 },
  error: { color: C.neg, fontSize: 12, marginTop: 4, fontWeight: '600' },
  hint: { color: C.sub, fontSize: 12, marginTop: 4 },
  seg: { flexDirection: 'row', backgroundColor: C.line, borderRadius: R.md, padding: 3, gap: 3 },
  segItem: { flex: 1, paddingVertical: 9, paddingHorizontal: 6, borderRadius: R.sm, alignItems: 'center' },
  segText: { fontSize: 14, fontWeight: '700', color: C.ink },
  segSub: { fontSize: 11, color: C.sub, marginTop: 1 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: S.lg, paddingVertical: 13 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: C.ink },
  sectionSub: { fontSize: 12, color: C.sub, marginTop: 1 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: S.lg,
    paddingVertical: 11,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  itemTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  itemSub: { fontSize: 12.5, color: C.sub, marginTop: 2 },
  itemRight: { fontSize: 15, fontWeight: '800' },
  itemRightSub: { fontSize: 11, color: C.sub, marginTop: 2 },
  track: { height: 8, backgroundColor: C.track, borderRadius: 4, overflow: 'hidden' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: R.md },
  bannerText: { flex: 1, fontSize: 13, fontWeight: '600', lineHeight: 18 },
  bannerAction: { fontSize: 13, fontWeight: '800', textDecorationLine: 'underline' },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: MAX_WIDTH,
    backgroundColor: C.card,
    borderTopLeftRadius: R.lg,
    borderTopRightRadius: R.lg,
    padding: S.lg,
    paddingBottom: S.xl,
  },
  option: { flexDirection: 'row', alignItems: 'center', paddingVertical: 13, paddingHorizontal: 10, borderRadius: R.md },
  optionText: { fontSize: 16, fontWeight: '700', color: C.ink },
});
