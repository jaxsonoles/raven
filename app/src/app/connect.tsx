import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { getConnection } from '@/api/client';
import { useSession } from '@/lib/session';
import { Button, Card, confirm, Field, Notice, Screen, Text } from '@/ui/kit';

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
    void (async () => {
      const now = getConnection();
      // Any website or message can hold a link like this, and from then on everything logged goes to its server.
      if (now && now.url !== found.url.trim().replace(/\/+$/, '')
        && !(await confirm('Connect to a different server?', `${found.url}\n\nWhat you log from now on, and anything still waiting to send, goes there instead. Only continue if it's your own server.`, 'Connect'))) return;
      setUrl(found.url);
      setToken(found.token);
      await go(found.url, found.token);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link]);

  return (
    <Screen>
      <Card>
        <Text size="title">Connect</Text>
        <Text tone="dim">Run “python -m raven pair” on your server and scan the QR code, or enter below.</Text>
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
