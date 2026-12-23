import { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Redirect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RoadScene } from '@/components/RoadScene';
import { Button, Field, Notice } from '@/components/ui';
import { failure, success } from '@/lib/haptics';
import { useSession } from '@/lib/session';
import { C, T } from '@/lib/theme';

// First screen for someone who isn't signed in: "/welcome".
export default function Welcome() {
  const { user, signInWithGoogle, signInAsGuest } = useSession();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [asGuest, setAsGuest] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<'google' | 'guest' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(kind: 'google' | 'guest', action: () => Promise<unknown>) {
    setBusy(kind);
    setError(null);
    try {
      if ((await action()) !== null) success(); // having a user moves us on to Home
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
      {/* Small phones: the keyboard needs this space while typing a name. */}
      {!(asGuest && height < 740) && (
        <View style={[styles.top, { paddingTop: insets.top + 24 }]}>
          <Text style={[T.hero, { color: C.onSign }]} accessibilityRole="header">
            Ride together.{'\n'}Stay together.
          </Text>
          <Text style={[T.body, { color: C.onSignSoft }]}>See your whole group live on one route.</Text>
        </View>
      )}

      <View style={styles.scene}>
        <RoadScene scale={height < 720 ? 0.8 : 1} />
      </View>

      <View style={[styles.actions, { paddingBottom: insets.bottom + 16 }]}>
        {!!error && <Notice text={error} />}
        {asGuest ? (
          <>
            <Field
              label="What should other riders call you?"
              onDark
              value={name}
              onChangeText={setName}
              placeholder="Your name"
              maxLength={40}
              autoFocus
              autoComplete="given-name"
              returnKeyType="go"
              onSubmitEditing={() => name.trim() && run('guest', () => signInAsGuest(name))}
            />
            <Button title="Continue" onPress={() => run('guest', () => signInAsGuest(name))} disabled={!name.trim()} loading={busy === 'guest'} />
            <Button title="Back" kind="ghost" onPress={() => setAsGuest(false)} disabled={busy !== null} />
          </>
        ) : (
          <>
            <Button
              title="Continue with Google"
              kind="white"
              image={<Image source={require('../../assets/google.png')} style={styles.google} />}
              onPress={() => run('google', signInWithGoogle)}
              loading={busy === 'google'}
            />
            <Button title="Continue as guest" kind="ghost" onPress={() => setAsGuest(true)} disabled={busy !== null} />
            <Text style={[T.small, styles.note]}>With Google, your rides follow you to a new phone.</Text>
          </>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.sign },
  top: { paddingHorizontal: 24, gap: 10 },
  scene: { flex: 1, minHeight: 60 },
  actions: { paddingHorizontal: 24, paddingTop: 16, gap: 12, backgroundColor: C.sign },
  google: { width: 20, height: 20 },
  note: { color: C.onSignSoft, textAlign: 'center' },
});
