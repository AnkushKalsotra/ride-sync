import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Button } from '@/components/ui';
import { C, T } from '@/lib/theme';

// A whole screen that's loading, or couldn't.
export function Loading({ text, error, action, onAction }: { text: string; error?: string | null; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.center}>
      {error ? (
        <>
          <Ionicons name="alert-circle-outline" size={44} color={C.danger} />
          <Text style={[T.body, styles.text]}>{error}</Text>
          {action && onAction && <Button title={action} kind="plain" onPress={onAction} />}
        </>
      ) : (
        <>
          <ActivityIndicator color={C.green} size="large" />
          <Text style={[T.body, styles.text]}>{text}</Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32, backgroundColor: C.bg },
  text: { textAlign: 'center' },
});
