import { useEffect, useRef, useState, type ComponentProps, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { tap } from '@/lib/haptics';
import { riderColor } from '@/lib/riders';
import { C, FONT, R, SHADOW, T } from '@/lib/theme';

// The building blocks every screen uses.

export type IconName = ComponentProps<typeof Ionicons>['name'];

// Anything tappable: shrinks slightly under the finger and gives a small haptic tap.
export function Press({
  children,
  onPress,
  disabled,
  label,
  style,
  hitSlop,
}: {
  children: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  label?: string; // for screen readers, when there's no text inside
  style?: StyleProp<ViewStyle>;
  hitSlop?: number;
}) {
  const [scale] = useState(() => new Animated.Value(1));
  const to = (v: number) => Animated.spring(scale, { toValue: v, useNativeDriver: true, speed: 40, bounciness: 4 }).start();
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress?.();
      }}
      onPressIn={() => to(0.97)}
      onPressOut={() => to(1)}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
    >
      <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

type ButtonKind = 'main' | 'plain' | 'white' | 'ghost' | 'danger';

export function Button({
  title,
  onPress,
  kind = 'main',
  icon,
  image,
  loading,
  disabled,
}: {
  title: string;
  onPress: () => void;
  kind?: ButtonKind;
  icon?: IconName;
  image?: ReactNode;
  loading?: boolean;
  disabled?: boolean;
}) {
  const color = { main: C.ink, plain: C.green, white: C.ink, ghost: C.onSign, danger: C.danger }[kind];
  return (
    <Press onPress={onPress} disabled={disabled || loading} style={[styles.button, buttonKinds[kind], disabled && styles.off]}>
      {loading ? (
        <ActivityIndicator color={color} />
      ) : (
        <>
          {image}
          {icon && <Ionicons name={icon} size={20} color={color} />}
          <Text style={[styles.buttonText, { color }]} numberOfLines={1}>
            {title}
          </Text>
        </>
      )}
    </Press>
  );
}

// Round icon button that floats over the map.
export function RoundButton({ icon, label, onPress, on, dark, disabled }: { icon: IconName; label: string; onPress: () => void; on?: boolean; dark?: boolean; disabled?: boolean }) {
  return (
    <Press
      onPress={onPress}
      label={label}
      disabled={disabled}
      hitSlop={4}
      style={[styles.round, dark && { backgroundColor: C.night }, on && { backgroundColor: C.green }, disabled && styles.off]}
    >
      <Ionicons name={icon} size={22} color={on || dark ? '#fff' : C.ink} />
    </Press>
  );
}

export function Avatar({ id, name, url, size = 40, color, ring }: { id: string; name: string; url?: string | null; size?: number; color?: string; ring?: string }) {
  const [broken, setBroken] = useState(false);
  const letters = name.trim().split(/\s+/).slice(0, 2).map((w) => Array.from(w)[0]).join('').toUpperCase();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color ?? riderColor(id),
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        borderWidth: ring ? 2 : 0,
        borderColor: ring,
      }}
    >
      {url && !broken ? (
        <Image source={url} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} onError={() => setBroken(true)} />
      ) : (
        <Text style={{ color: '#fff', fontFamily: FONT.bold, fontSize: size * (letters.length > 1 ? 0.36 : 0.42) }}>{letters || '?'}</Text>
      )}
    </View>
  );
}

export function AvatarStack({ people, ring, max = 4 }: { people: { id: string; name: string; avatar_url?: string | null }[]; ring: string; max?: number }) {
  const extra = people.length - max;
  return (
    <View style={styles.row} accessible accessibilityLabel={`Riders: ${people.map((p) => p.name).join(', ')}`}>
      {people.slice(0, max).map((p, i) => (
        <View key={p.id} style={{ marginLeft: i ? -9 : 0 }}>
          <Avatar id={p.id} name={p.name} url={p.avatar_url} size={32} ring={ring} />
        </View>
      ))}
      {extra > 0 && <Avatar id="more" name={`+ ${extra}`} size={32} color={C.soft} ring={ring} />}
    </View>
  );
}

export function Field({ label, onDark, ...input }: TextInputProps & { label: string; onDark?: boolean }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 8 }}>
      <Text style={[T.small, { fontWeight: '600', color: onDark ? C.onSign : C.ink }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={C.faint}
        {...input}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[styles.input, focused && { borderColor: onDark ? C.yellow : C.green }]}
      />
    </View>
  );
}

// A problem, said plainly, with a way forward when there is one.
export function Notice({ text, action, onAction }: { text: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.notice} accessibilityLiveRegion="polite">
      <Ionicons name="alert-circle" size={20} color={C.danger} />
      <Text style={[T.small, { flex: 1, color: C.danger }]}>{text}</Text>
      {action && onAction && (
        <Press onPress={onAction} hitSlop={10}>
          <Text style={[T.small, { color: C.danger, fontWeight: '700' }]}>{action}</Text>
        </Press>
      )}
    </View>
  );
}

// Grey placeholder that breathes while content loads.
export function Skeleton({ style }: { style?: StyleProp<ViewStyle> }) {
  const [opacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.5, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return <Animated.View style={[{ backgroundColor: C.line, borderRadius: R.card }, style, { opacity }]} />;
}

// Six boxes for a ride code. One hidden text box does the typing, so paste works too.
export function CodeInput({ value, onChange, onDone }: { value: string; onChange: (code: string) => void; onDone?: (code: string) => void }) {
  const ref = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);
  return (
    <Pressable onPress={() => ref.current?.focus()} style={styles.code}>
      {Array.from({ length: 6 }, (_, i) => (
        <View key={i} style={[styles.codeBox, !!value[i] && { borderColor: C.ink }, focused && i === Math.min(value.length, 5) && { borderColor: C.green, borderWidth: 2 }]}>
          <Text style={[T.title, { fontSize: 28 }]}>{value[i] ?? ''}</Text>
        </View>
      ))}
      <TextInput
        ref={ref}
        value={value}
        onChangeText={(t) => {
          // A pasted invite link ends in the code; otherwise keep the first six letters.
          const text = t.toUpperCase();
          const code = (text.match(/\/J\/([A-Z0-9]{6})/)?.[1] ?? text.replace(/[^A-Z0-9]/g, '')).slice(0, 6);
          onChange(code);
          if (code.length === 6 && value.length < 6) onDone?.(code);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        accessibilityLabel="Ride code, 6 letters"
        autoCapitalize="characters"
        autoCorrect={false}
        autoFocus
        caretHidden
        style={styles.codeHidden}
      />
    </Pressable>
  );
}

const buttonKinds = StyleSheet.create({
  main: { backgroundColor: C.yellow },
  plain: { backgroundColor: C.greenSoft },
  white: { backgroundColor: '#fff' },
  ghost: { borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.4)' },
  danger: { backgroundColor: C.dangerSoft },
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  button: { minHeight: 54, borderRadius: R.control, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  buttonText: { fontSize: 17, fontWeight: '700' },
  off: { opacity: 0.45 },
  round: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...SHADOW },
  input: { minHeight: 54, borderWidth: 1.5, borderColor: C.line, borderRadius: R.control, paddingHorizontal: 16, fontSize: 17, color: C.ink, backgroundColor: '#fff' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.dangerSoft, borderRadius: R.control, padding: 14 },
  code: { flexDirection: 'row', gap: 8 },
  codeBox: { flex: 1, height: 62, borderRadius: 12, borderWidth: 1.5, borderColor: C.line, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  codeHidden: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, opacity: 0.02, color: 'transparent' },
});
