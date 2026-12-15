import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { useSession } from '@/lib/session';
import { Button, Card, Field, Notice, Screen, Text } from '@/ui/kit';

/** `raven://connect?url=…&token=…`, or `https://server/connect#url=…&token=…` (a # part never reaches server logs). */
function readLink(link: string | null): { url: string; token: string } | null {
  const q = new URLSearchParams(link?.split(/[?#]/).slice(1).join('&') ?? '');
  const [url, token] = [q.get('url'), q.get('token')];
  return url && token ? { url, token } : null;
}

export default function Connect() {
  const { connect, connected } = useSession();
  const router = useRouter();
  const link = Linking.useLinkingURL();
  const [url, setUrl] = useState(Platform.OS === 'web' ? window.location.origin : 'https://');
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const tried = useRef('');

  const go = async (u: string, t: string) => {
    setBusy(true);
    setError('');
    try {
      if (!/^https?:\/\/[^\s/]+/.test(u.trim())) throw new Error('The address should start with https://');
      await connect({ url: u.trim().replace(/\/+$/, ''), token: t.trim() });
      router.replace('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not connect.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const found = readLink(Platform.OS === 'web' ? window.location.href : link);
    if (!found || tried.current === found.token + found.url) return;
    tried.current = found.token + found.url;
    if (Platform.OS === 'web') window.history.replaceState(null, '', '/connect'); // keep the token out of history
    setUrl(found.url);
    setToken(found.token);
    void go(found.url, found.token);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link]);

  return (
    <Screen>
      <Card>
        <Text size="title">Connect to your server</Text>
        <Text tone="dim">Raven keeps your data on your own server. On it, run “python -m raven pair” and scan the code with your iPhone camera, or fill these in.</Text>
      </Card>
      <Card>
        <Field label="Server address" value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
        <Field label="Access token" value={token} onChangeText={setToken} autoCapitalize="none" autoCorrect={false} secureTextEntry />
        {error ? <Notice tone="warn">{error}</Notice> : null}
        <Button title={connected ? 'Reconnect' : 'Connect'} onPress={() => go(url, token)} busy={busy} disabled={!token.trim()} />
      </Card>
    </Screen>
  );
}
