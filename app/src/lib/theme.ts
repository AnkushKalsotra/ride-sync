import { Platform, type TextStyle } from 'react-native';

// The look of the app: highway-sign green, a hi-vis yellow for the main action,
// and a road-sign typeface for headings and numbers. Body text is the phone's own font.

export const C = {
  sign: '#0c3b2e', // deep highway-sign green: hero areas
  signLight: '#1b5241',
  onSign: '#ffffff',
  onSignSoft: '#c1d6cd',
  green: '#0a7350', // links, icons, secondary actions
  greenSoft: '#e0f0e9',
  yellow: '#ffc933', // the one main action on a screen
  ink: '#14231d',
  soft: '#53635c',
  faint: '#7b8a83',
  line: '#dce4e0',
  bg: '#f2f5f3',
  card: '#ffffff',
  danger: '#b3261e',
  dangerSoft: '#fbe9e7',
  stop: '#bc4c00',
  night: '#101915', // ride view panels
  nightSoft: '#24312b',
} as const;

export const FONT = {
  semi: 'BarlowSemiCondensed_600SemiBold',
  bold: 'BarlowSemiCondensed_700Bold',
} as const;

export const T = {
  hero: { fontFamily: FONT.bold, fontSize: 46, lineHeight: 48, color: C.ink },
  title: { fontFamily: FONT.bold, fontSize: 32, lineHeight: 36, color: C.ink },
  heading: { fontFamily: FONT.bold, fontSize: 22, lineHeight: 26, color: C.ink },
  number: { fontFamily: FONT.bold, fontSize: 26, lineHeight: 30, color: C.ink, fontVariant: ['tabular-nums'] },
  strong: { fontSize: 16, lineHeight: 21, fontWeight: '600', color: C.ink },
  body: { fontSize: 16, lineHeight: 22, color: C.soft },
  small: { fontSize: 14, lineHeight: 19, color: C.soft },
} satisfies Record<string, TextStyle>;

export const R = { card: 18, control: 14, pill: 999 } as const;

export const SHADOW = Platform.select({
  android: { elevation: 5 },
  default: { shadowColor: '#0b1f18', shadowOpacity: 0.16, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
});
