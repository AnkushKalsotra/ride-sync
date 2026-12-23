import { useState } from 'react';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { Button, CodeInput, Notice } from '@/components/ui';
import { joinTrip } from '@/lib/api';
import { failure, success } from '@/lib/haptics';
import { T } from '@/lib/theme';

// Join with a code: "/join". Joins by itself once all six letters are in.
export default function JoinRide() {
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join(value: string) {
    if (joining) return;
    setJoining(true);
    setError(null);
    try {
      const { trip } = await joinTrip(value);
      success();
      router.replace({ pathname: '/map', params: { id: trip.id } });
    } catch (e) {
      failure();
      setError(e instanceof Error ? e.message : 'Could not join.');
      setJoining(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <Text style={T.body}>Enter the 6-letter code from the friend who planned the ride.</Text>
      <CodeInput
        value={code}
        onChange={(c) => {
          setCode(c);
          setError(null);
        }}
        onDone={join}
      />
      {!!error && <Notice text={error} />}
      <Button title="Join ride" onPress={() => join(code)} disabled={code.length !== 6} loading={joining} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({ page: { padding: 20, gap: 20 } });
