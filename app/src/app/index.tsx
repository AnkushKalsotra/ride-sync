import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

// Home screen: the "/" route.
export default function Home() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>RideSync</Text>
      <Text style={styles.subtitle}>Ride together, stay together.</Text>

      {/* router.push navigates to another route. (<Link asChild> would override the
          Pressable's style function and hide the blue background.) */}
      <Pressable
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        onPress={() => router.push('/create')}
      >
        <Text style={styles.buttonText}>Create trip</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 24, gap: 12, backgroundColor: '#fff' },
  title: { fontSize: 36, fontWeight: '700' },
  subtitle: { fontSize: 16, color: '#555', marginBottom: 24 },
  button: { backgroundColor: '#1f6feb', borderRadius: 8, paddingVertical: 14, alignItems: 'center' },
  pressed: { opacity: 0.7 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
