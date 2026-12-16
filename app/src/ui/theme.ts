import { useColorScheme } from 'react-native';

/** Black and white. Light is white paper with outlined cards; dark is true black with filled cards. */
const light = {
  bg: '#ffffff', card: '#ffffff', edge: '#e6e6e6', text: '#111111', dim: '#6b6b6b', line: '#e6e6e6',
  accent: '#111111', onAccent: '#ffffff', good: '#111111', warn: '#b3261e', field: '#f2f2f2',
};
const dark: typeof light = {
  bg: '#000000', card: '#1c1c1e', edge: '#1c1c1e', text: '#ffffff', dim: '#9a9a9a', line: '#2c2c2e',
  accent: '#ffffff', onAccent: '#000000', good: '#ffffff', warn: '#ff8a80', field: '#2c2c2e',
};
export type Colors = typeof light;
export const useColors = (): Colors => (useColorScheme() === 'dark' ? dark : light);
export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24 } as const;
export const radius = 16;
