import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/** JSON on the device. A corrupt or missing value reads as null. */
export async function load<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function save(key: string, value: unknown): Promise<void> {
  if (value == null) await AsyncStorage.removeItem(key);
  else await AsyncStorage.setItem(key, JSON.stringify(value));
}

/** Every saved key that starts with `prefix`. */
export async function keys(prefix: string): Promise<string[]> {
  try {
    return (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(prefix));
  } catch {
    return [];
  }
}

export const remove = (keys: readonly string[]): Promise<void> => AsyncStorage.multiRemove([...keys]);

export type Connection = { url: string; token: string };
const CONNECTION = 'raven.connection';

/** The access token lives in the iOS Keychain. The browser build has no keychain, so it uses local storage. */
export async function loadConnection(): Promise<Connection | null> {
  const raw = Platform.OS === 'web' ? await AsyncStorage.getItem(CONNECTION) : await SecureStore.getItemAsync(CONNECTION);
  try {
    return raw ? (JSON.parse(raw) as Connection) : null;
  } catch {
    return null;
  }
}

export async function saveConnection(c: Connection | null): Promise<void> {
  if (Platform.OS === 'web') return save(CONNECTION, c);
  if (c) await SecureStore.setItemAsync(CONNECTION, JSON.stringify(c));
  else await SecureStore.deleteItemAsync(CONNECTION);
}
