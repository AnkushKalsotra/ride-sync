import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Loading } from '@/components/Loading';
import { useSession } from '@/lib/session';

// Google sends the browser back to /auth?code=... On iPhone the sign-in page catches
// that itself; on Android the link can open this screen, which finishes the job.
export default function Auth() {
  const { code, error } = useLocalSearchParams<{ code?: string; error?: string }>();
  const { loading, finishGoogleSignIn } = useSession();
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!code) {
      if (error !== 'failed') router.replace('/');
      return;
    }
    finishGoogleSignIn(`?code=${encodeURIComponent(code)}`)
      .then(() => router.replace('/'))
      .catch((e) => setProblem(e instanceof Error ? e.message : 'Could not sign you in.'));
  }, [code, error, loading, finishGoogleSignIn]);

  const message = problem ?? (error === 'failed' ? "Google sign-in didn't finish. Please try again." : null);
  return <Loading text="Signing you in" error={message} action="Back" onAction={() => router.replace('/')} />;
}
