/**
 * Visual language (from the reference design): soft grey canvas, white rounded
 * cards, dark typography, colourful donut rings, collapsible section cards and
 * a bottom bar with a round orange "+" in the middle.
 */
import { Platform } from 'react-native';

export const C = {
  bg: '#F2F2F6',
  card: '#FFFFFF',
  sectionHead: '#E9EAF3',
  ink: '#1D1D25',
  sub: '#6B6F80',
  faint: '#A3A7B7',
  line: '#ECEDF3',
  lineStrong: '#D9DBE5',
  white: '#FFFFFF',

  accent: '#FF6A3D', // orange "+" / primary actions
  accentSoft: '#FFE9E1',

  // Fund identity
  personal: '#1BB5A8', // teal
  personalSoft: '#E1F6F4',
  company: '#7E2E96', // plum
  companySoft: '#F2E6F6',
  sponsor: '#E0A100',
  sponsorSoft: '#FFF6D6',
  remaining: '#FF7A45',

  pos: '#12946B', // gets back
  neg: '#E0443E', // owes
  posSoft: '#E4F6EF',
  negSoft: '#FDECEB',
  warn: '#B76E00',
  warnSoft: '#FFF5E0',
  pending: '#F29100',
  synced: '#12946B',
  track: '#ECEDF3',
};

/** Category colours used for ring segments, icons and bars. */
const CATEGORY_COLORS: Record<string, string> = {
  food: '#1BB5A8',
  amenities: '#E86FB0',
  travel: '#F5B62F',
  stay: '#8E3BA8',
  settlement: '#9AA0B4',
};
const EXTRA = ['#4F7DF3', '#FF8A5B', '#3BB273', '#C2410C', '#6366F1', '#0EA5E9', '#D946EF'];

export function categoryColor(name: string): string {
  const key = name.trim().toLowerCase();
  if (CATEGORY_COLORS[key]) return CATEGORY_COLORS[key];
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return EXTRA[h % EXTRA.length];
}

/** Ionicons glyph per category. */
export function categoryIcon(name: string): string {
  switch (name.trim().toLowerCase()) {
    case 'food':
      return 'restaurant';
    case 'travel':
      return 'airplane';
    case 'stay':
      return 'bed';
    case 'amenities':
      return 'cube';
    case 'settlement':
      return 'swap-horizontal';
    default:
      return 'pricetag';
  }
}

export const R = { sm: 10, md: 14, lg: 20, pill: 999 };
export const S = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const MAX_WIDTH = 560;

export const shadow = Platform.select({
  web: { boxShadow: '0 1px 3px rgba(20,20,40,0.06), 0 6px 16px rgba(20,20,40,0.05)' } as object,
  default: {
    shadowColor: '#14142B',
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
});

const AVATAR = ['#1BB5A8', '#7E2E96', '#FF6A3D', '#4F7DF3', '#E86FB0', '#F5B62F', '#3BB273', '#0EA5E9'];
export function avatarColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 33 + id.charCodeAt(i)) >>> 0;
  return AVATAR[h % AVATAR.length];
}
