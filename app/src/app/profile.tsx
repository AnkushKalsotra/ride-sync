import { useState } from 'react';
import { Alert, Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { Avatar, Button, Field, Notice } from '@/components/ui';
import { failure, success } from '@/lib/haptics';
import { MY_COLOR } from '@/lib/riders';
import { useSession } from '@/lib/session';
import { C, R, T } from '@/lib/theme';

// Your name, how you're signed in, and signing out: "/profile".
export default function Profile() {
  const { user, isGuest, rename, signInWithGoogle, signOut } = useSession();
  const [name, setName] = useState(user?.name ?? '');
  const [busy, setBusy] = useState<'name' | 'google' | 'out' | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!user) return null;

  async function run(kind: 'name' | 'google' | 'out', action: () => Promise<unknown>) {
    setBusy(kind);
    setError(null);
    try {
      if ((await action()) !== null) success();
    } catch (e) {
      failure();
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  async function connectGoogle() {
    const before = user!.id;
    const next = await signInWithGoogle();
    if (next) setName(next.name);
    if (next && next.id !== before) {
      Alert.alert('Switched account', `That Google account already had a RideSync profile, so you're now signed in as ${next.name}.`);
    }
    return next;
  }

  function confirmSignOut() {
    Alert.alert(
      'Sign out?',
      isGuest ? "You're a guest, so you won't be able to get this profile or its rides back. Connect Google first to keep them." : 'Your rides will be here when you sign in again.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign out', style: 'destructive', onPress: () => run('out', signOut) },
      ],
    );
  }

  const changed = name.trim() !== '' && name.trim() !== user.name;
  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <View style={styles.who}>
        <Avatar id={user.id} name={user.name} url={user.avatar_url} color={MY_COLOR} size={84} />
        <Text style={T.heading}>{user.name}</Text>
        <Text style={T.small}>{isGuest ? 'Guest' : user.email}</Text>
      </View>

      {!!error && <Notice text={error} />}

      {isGuest && (
        <View style={styles.card}>
          <Text style={T.strong}>Keep your rides</Text>
          <Text style={T.small}>Connect Google to use this profile on any phone. Your name and rides stay the same.</Text>
          <Button
            title="Connect Google"
            kind="plain"
            image={<Image source={require('../../assets/google.png')} style={{ width: 20, height: 20 }} />}
            onPress={() => run('google', connectGoogle)}
            loading={busy === 'google'}
          />
        </View>
      )}

      <Field label="Name other riders see" value={name} onChangeText={setName} maxLength={40} returnKeyType="done" />
      {changed && <Button title="Save name" onPress={() => run('name', () => rename(name))} loading={busy === 'name'} />}

      <Button title="Sign out" kind="danger" onPress={confirmSignOut} loading={busy === 'out'} />
      <Text style={[T.small, { textAlign: 'center', color: C.faint }]}>RideSync {Constants.expoConfig?.version}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 20, gap: 20 },
  who: { alignItems: 'center', gap: 6 },
  card: { backgroundColor: C.card, borderRadius: R.card, padding: 18, gap: 10 },
});
