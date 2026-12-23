import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Loading } from '@/components/Loading';
import { joinTrip } from '@/lib/api';
import { rememberInvite } from '@/lib/links';
import { useSession } from '@/lib/session';

// Opened from an invite link: /join/<CODE>. Joins and goes straight to the map.
export default function JoinByLink() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { user, loading } = useSession();
  const userId = user?.id;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (loading || !code) return;
    if (!userId) {
      rememberInvite(code); // Home joins it after signing in
      router.replace('/welcome');
      return;
    }
    let cancelled = false;
    joinTrip(code)
      .then(({ trip }) => {
        if (cancelled) return;
        // Home underneath, so Back from the map goes there.
        router.replace('/');
        router.push({ pathname: '/map', params: { id: trip.id } });
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : 'Could not join.'));
    return () => {
      cancelled = true;
    };
  }, [code, userId, loading]);

  return <Loading text={`Joining ride ${code}`} error={error} action="Go to Home" onAction={() => router.replace('/')} />;
}
