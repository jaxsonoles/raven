import { useColorScheme } from 'react-native';

const light = { bg: '#f4f4f6', card: '#ffffff', text: '#17171a', dim: '#63636e', line: '#e2e2e8', accent: '#c41e6a', onAccent: '#ffffff', good: '#157a4a', warn: '#9a5b00', field: '#f0f0f3' };
const dark: typeof light = { bg: '#101012', card: '#1b1b1f', text: '#f3f3f5', dim: '#a0a0ac', line: '#303037', accent: '#f472b0', onAccent: '#2a0617', good: '#4ecb8d', warn: '#f0b35a', field: '#26262b' };
export type Colors = typeof light;
export const useColors = (): Colors => (useColorScheme() === 'dark' ? dark : light);
export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24 } as const;
export const radius = 12;
