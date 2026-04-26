// Design tokens — single source of truth for all visual decisions

export const Colors = {
  light: {
    background: '#FAFAF7',
    surface: '#F0F0EB',
    text: '#1A1A1A',
    textSecondary: '#6B6B65',
    accent: '#2C5F4F',
    accentLight: '#E8F0EE',
    border: '#E2E2DC',
    destructive: '#C0392B',
    white: '#FFFFFF',
    overlay: 'rgba(26,26,26,0.5)',
  },
  dark: {
    background: '#1C1C1A',
    surface: '#252523',
    text: '#EDEDE8',
    textSecondary: '#8A8A82',
    accent: '#7FA89A',
    accentLight: '#253330',
    border: '#333330',
    destructive: '#E05C4B',
    white: '#FFFFFF',
    overlay: 'rgba(0,0,0,0.6)',
  },
} as const;

export type ColorScheme = 'light' | 'dark';
export type ColorTokens = typeof Colors.light;

export const Typography = {
  family: {
    base: 'Onest',
    // Fallback chain for when Onest isn't loaded yet
    fallback: 'System',
  },
  size: {
    xs: 11,
    sm: 13,
    base: 15,
    md: 17,
    lg: 20,
    xl: 24,
    '2xl': 30,
    '3xl': 36,
  },
  weight: {
    regular: '400' as const,
    medium: '500' as const,
    semibold: '600' as const,
    bold: '700' as const,
  },
  lineHeight: {
    tight: 1.2,
    normal: 1.45,
    relaxed: 1.6,
  },
} as const;

export const Spacing = {
  '0': 0,
  '1': 4,
  '2': 8,
  '3': 12,
  '4': 16,
  '5': 20,
  '6': 24,
  '8': 32,
  '10': 40,
  '12': 48,
  '16': 64,
} as const;

export const Radius = {
  sm: 8,   // inputs, small cards
  md: 12,  // large elements, modals
  full: 9999, // avatars, pills
  message: 0, // flat message bubbles — by design
} as const;

export const Easing = {
  // Primary easing for most transitions
  standard: 'cubic-bezier(0.32, 0.72, 0, 1)',
  duration: {
    fast: 150,
    normal: 200,
    slow: 300,
  },
} as const;

export const MessageBarHeight = 3; // px, vertical accent bar on incoming messages
