import { Redirect } from 'expo-router';

import { useSession } from '@/lib/session';

export default function Index() {
  const { connected, profile } = useSession();
  if (!connected) return <Redirect href="/connect" />;
  return <Redirect href={profile?.onboarded ? '/today' : '/onboarding'} />;
}
