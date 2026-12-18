import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSession } from '@/lib/session';
import { joinTrip } from '@/lib/api';

// Home screen: the "/" route. Asks for a name the first time, then offers
// creating a trip or joining one with a code.
export default function Home() {
  const { user, loading } = useSession();
  // A join link opened before signing in comes back here with ?code=...
  const { code: codeFromLink } = useLocalSearchParams<{ code?: string }>();

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.container}>
        <Text style={styles.title}>RideSync</Text>
        <Text style={styles.subtitle}>Ride together, stay together.</Text>
        {user ? <Start name={user.name} initialCode={codeFromLink} /> : <NameForm />}
      </View>
    </KeyboardAvoidingView>
  );
}

function NameForm() {
  const { signIn } = useSession();
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      await signIn(name);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your name.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={styles.section}>
      <Text style={styles.label}>Your name (other riders see this)</Text>
      <TextInput
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder="Ankush"
        placeholderTextColor="#999"
        maxLength={40}
        returnKeyType="done"
        onSubmitEditing={() => name.trim() && submit()}
      />
      <Button title="Continue" onPress={submit} disabled={!name.trim()} loading={saving} />
      {!!error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

function Start({ name, initialCode }: { name: string; initialCode?: string }) {
  const { signOut } = useSession();
  const [code, setCode] = useState((initialCode ?? '').toUpperCase());
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join() {
    setJoining(true);
    setError(null);
    try {
      const { trip } = await joinTrip(code);
      router.push({ pathname: '/map', params: { id: trip.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not join.');
    } finally {
      setJoining(false);
    }
  }

  return (
    <>
      <Text style={styles.hello}>Hi {name} 👋</Text>

      <Button title="Create trip" onPress={() => router.push('/create')} />

      <View style={styles.section}>
        <Text style={styles.label}>Or join a friend’s trip</Text>
        <View style={styles.row}>
          <TextInput
            style={[styles.input, styles.codeInput]}
            value={code}
            onChangeText={(t) => setCode(t.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            placeholder="CODE"
            placeholderTextColor="#999"
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={6}
          />
          <Button title="Join" onPress={join} disabled={code.length !== 6} loading={joining} compact />
        </View>
        {!!error && <Text style={styles.error}>{error}</Text>}
      </View>

      <Pressable onPress={signOut} hitSlop={8}>
        <Text style={styles.link}>Not {name}? Change name</Text>
      </Pressable>
    </>
  );
}

function Button({
  title,
  onPress,
  disabled,
  loading,
  compact,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  compact?: boolean;
}) {
  const off = disabled || loading;
  return (
    <Pressable
      style={({ pressed }) => [styles.button, compact && styles.buttonCompact, off && styles.disabled, pressed && styles.pressed]}
      onPress={onPress}
      disabled={off}
    >
      {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{title}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: '#fff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  container: { flex: 1, justifyContent: 'center', padding: 24, gap: 14 },
  title: { fontSize: 36, fontWeight: '700' },
  subtitle: { fontSize: 16, color: '#555', marginBottom: 16 },
  hello: { fontSize: 18, fontWeight: '600', marginBottom: 4 },
  section: { gap: 8, marginTop: 8 },
  label: { fontSize: 14, fontWeight: '600', color: '#333' },
  row: { flexDirection: 'row', gap: 10 },
  input: {
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: '#111',
  },
  codeInput: { flex: 1, letterSpacing: 4, fontSize: 18, fontWeight: '600' },
  button: { backgroundColor: '#1f6feb', borderRadius: 8, paddingVertical: 14, alignItems: 'center' },
  buttonCompact: { paddingHorizontal: 22, justifyContent: 'center' },
  disabled: { backgroundColor: '#9bbcf5' },
  pressed: { opacity: 0.7 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  error: { color: '#cf222e', fontSize: 14 },
  link: { color: '#1f6feb', fontSize: 14, textAlign: 'center', marginTop: 12 },
});
