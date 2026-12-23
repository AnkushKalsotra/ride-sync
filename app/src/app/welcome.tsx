import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Animated, BackHandler, Easing, Image, KeyboardAvoidingView,
  Platform, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NIGHT, RoadScene } from '@/components/RoadScene';
import { Notice, Press } from '@/components/ui';
import { isWaking, onWakingChange } from '@/lib/api';
import { failure, success } from '@/lib/haptics';
import { useSession } from '@/lib/session';
import { C, R } from '@/lib/theme';

function useReducedMotion() {
  const [reduced, setReduced] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => { if (active) setReduced(value); })
      .catch(() => { if (active) setReduced(true); });
    return () => {
      active = false;
      listener.remove();
    };
  }, []);
  return reduced;
}

function Reveal({ children, reduced, delay = 0 }: { children: ReactNode; reduced: boolean | null; delay?: number }) {
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced === null) return;
    if (reduced) return progress.setValue(1);
    const entrance = Animated.timing(progress, {
      toValue: 1, delay, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: true,
    });
    entrance.start();
    return () => entrance.stop();
  }, [progress, reduced, delay]);
  return (
    <Animated.View style={{ opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }] }}>
      {children}
    </Animated.View>
  );
}

export default function Welcome() {
  const { user, signInWithGoogle, signInAsGuest } = useSession();
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const [asGuest, setAsGuest] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<'google' | 'guest' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const waking = useSyncExternalStore(onWakingChange, isWaking);
  const compact = height < 720;
  const titleSize = Math.min(width * 0.15, compact ? 48 : 62);
  const skipMotion = paused || reduced;
  // Leave the sign-in controls clear of the global server startup banner.
  const paddingBottom = insets.bottom + (waking ? 88 : compact ? 16 : 24);

  function changeMode(guest: boolean) {
    setError(null);
    setAsGuest(guest);
  }

  useFocusEffect(useCallback(() => {
    if (!asGuest || Platform.OS !== 'android') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy) changeMode(false);
      return true;
    });
    return () => back.remove();
  }, [asGuest, busy]));

  async function signIn(kind: 'google' | 'guest') {
    if (busy || (kind === 'guest' && !name.trim())) return;
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'guest') await signInAsGuest(name.trim());
      else if (!(await signInWithGoogle())) return;
      success();
    } catch (e) {
      failure();
      setError(e instanceof Error ? e.message : 'Could not sign you in. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  if (user) return <Redirect href="/" />;
  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false}>
        <View style={{ flexGrow: 1, minHeight: asGuest ? insets.top + 104 : height * 0.42 }}>
          <RoadScene reduced={skipMotion} guest={asGuest} />
          <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
            {asGuest ? (
              <Press onPress={() => changeMode(false)} label="Back to sign in" disabled={!!busy} style={styles.back}>
                <Ionicons name="arrow-back" size={20} color="#fff" />
                <Text style={styles.backText}>Back</Text>
              </Press>
            ) : (
              <>
                <View style={styles.brand}>
                  <Image source={require('../../assets/splash-icon.png')} style={styles.logo} />
                  <Text maxFontSizeMultiplier={1.2} style={styles.wordmark}>RideSync</Text>
                </View>
                {reduced === false && (
                  <Press label={paused ? 'Play animation' : 'Pause animation'} onPress={() => setPaused(!paused)} style={styles.play} hitSlop={6}>
                    <Ionicons name={paused ? 'play' : 'pause'} size={17} color="#fff" />
                  </Press>
                )}
              </>
            )}
          </View>
        </View>

        <View style={[styles.panel, { paddingBottom }]}>
          {asGuest ? (
            <Reveal key="guest" reduced={skipMotion}>
              <Text accessibilityRole="header" style={styles.guestTitle}>Your rider name</Text>
              <Text style={styles.caption}>Your group will see this on the map.</Text>
              <View style={[styles.actions, styles.compactActions]}>
                <RiderName name={name} onChange={setName} disabled={!!busy} onSubmit={() => signIn('guest')} />
                {!!error && <Notice text={error} />}
                <Press
                  label="Continue"
                  style={[styles.button, styles.continue, !name.trim() && styles.disabled]}
                  disabled={!!busy || !name.trim()}
                  onPress={() => signIn('guest')}
                >
                  {busy === 'guest' ? <ActivityIndicator color={C.ink} /> : (
                    <>
                      <Text style={styles.buttonText}>Continue</Text>
                      <Ionicons name="arrow-forward" size={20} color={C.ink} />
                    </>
                  )}
                </Press>
              </View>
            </Reveal>
          ) : (
            <>
              <Reveal reduced={skipMotion}>
                <Text
                  accessibilityRole="header"
                  adjustsFontSizeToFit
                  numberOfLines={2}
                  maxFontSizeMultiplier={1.15}
                  style={[styles.title, { fontSize: titleSize, lineHeight: titleSize }]}
                >
                  Ride together.{'\n'}<Text style={styles.highlight}>Stay together.</Text>
                </Text>
                <Text style={styles.caption}>See your group live on one map.</Text>
              </Reveal>
              <Reveal reduced={skipMotion} delay={120}>
                <View style={[styles.actions, compact && styles.compactActions]}>
                  {!!error && <Notice text={error} />}
                  <Press label="Continue with Google" style={[styles.button, styles.google]} onPress={() => signIn('google')} disabled={!!busy}>
                    {busy === 'google' ? <ActivityIndicator color={C.ink} /> : (
                      <>
                        <Image source={require('../../assets/google.png')} style={styles.googleIcon} />
                        <Text style={styles.buttonText}>Continue with Google</Text>
                      </>
                    )}
                  </Press>
                  <Press label="Continue as guest" style={[styles.button, styles.guest]} onPress={() => changeMode(true)} disabled={!!busy}>
                    <Ionicons name="person-outline" size={21} color="#fff" />
                    <Text style={[styles.buttonText, styles.guestText]}>Continue as guest</Text>
                  </Press>
                </View>
                {!waking && (
                  <View style={[styles.note, compact && { marginTop: 12 }]}>
                    <Ionicons name="cloud-done-outline" color="#a0b8b2" size={16} />
                    <Text style={styles.noteText}>Sync rides across devices with Google.</Text>
                  </View>
                )}
              </Reveal>
            </>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

type RiderNameProps = { name: string; onChange: (name: string) => void; disabled: boolean; onSubmit: () => void };

function RiderName({ name, onChange, disabled, onSubmit }: RiderNameProps) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.field, focused && styles.focused]}>
      <Ionicons name="person-outline" size={21} color={focused ? C.yellow : C.onSignSoft} />
      <TextInput
        accessibilityLabel="Your rider name"
        value={name}
        onChangeText={onChange}
        editable={!disabled}
        placeholder="Enter your name"
        placeholderTextColor="#99b2ac"
        style={styles.input}
        maxLength={40}
        autoFocus
        autoCapitalize="words"
        autoCorrect={false}
        autoComplete="given-name"
        returnKeyType="go"
        enablesReturnKeyAutomatically
        selectionColor={C.yellow}
        underlineColorAndroid="transparent"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onSubmitEditing={onSubmit}
      />
    </View>
  );
}

const display = 'BarlowSemiCondensed_800ExtraBold_Italic';
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: NIGHT },
  page: { flexGrow: 1 },
  header: { flexDirection: 'row', paddingHorizontal: 24, alignItems: 'center', justifyContent: 'space-between' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 1, marginLeft: -8 },
  logo: { width: 51, height: 51 },
  wordmark: { color: '#fff', fontFamily: display, fontSize: 30, letterSpacing: -0.8 },
  play: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: '#ffffff50', backgroundColor: '#06212055', alignItems: 'center', justifyContent: 'center' },
  back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7 },
  backText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  panel: { alignSelf: 'center', width: '100%', maxWidth: 510, paddingHorizontal: 24, marginTop: -42 },
  // Leave room for the descenders below the second tight line.
  title: { color: '#fff', fontFamily: display, letterSpacing: -1.3, paddingBottom: 8, marginBottom: -8 },
  highlight: { color: C.yellow },
  caption: { fontSize: 16, lineHeight: 23, color: '#c5d6d1', marginTop: 12 },
  guestTitle: { color: '#fff', fontFamily: display, fontSize: 38, lineHeight: 42, letterSpacing: -0.8 },
  actions: { marginTop: 28, gap: 12 },
  compactActions: { marginTop: 16, gap: 10 },
  button: { borderRadius: R.pill, minHeight: 56, flexDirection: 'row', gap: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, paddingVertical: 12 },
  buttonText: { color: C.ink, flexShrink: 1, fontWeight: '700', fontSize: 17, textAlign: 'center' },
  google: { backgroundColor: '#fff' },
  googleIcon: { width: 22, height: 22 },
  guest: { backgroundColor: '#ffffff0d', borderColor: '#ffffff42', borderWidth: 1.25 },
  guestText: { color: '#fff' },
  note: { marginTop: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  noteText: { fontSize: 13, color: '#a0b8b2', lineHeight: 18, flexShrink: 1 },
  field: { minHeight: 56, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#ffffff0d', borderWidth: 1.5, borderColor: '#ffffff42', borderRadius: R.control },
  focused: { borderColor: C.yellow },
  input: { flex: 1, fontSize: 17, color: '#fff', minHeight: 54 },
  continue: { backgroundColor: C.yellow },
  disabled: { opacity: 0.5 },
});
