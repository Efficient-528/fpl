/**
 * Authentic Premier League club kit accent colors keyed by shortName
 * (mapped dynamically from bootstrap-static.teams).
 */
export interface ClubKitTheme {
  primary: string;
  trim: string;
}

const KIT_BY_SHORT: Record<string, ClubKitTheme> = {
  ARS: { primary: '#DC2626', trim: '#F8FAFC' },
  AVL: { primary: '#7C2D12', trim: '#38BDF8' },
  BOU: { primary: '#B91C1C', trim: '#111827' },
  BRE: { primary: '#EF4444', trim: '#F8FAFC' },
  BHA: { primary: '#2563EB', trim: '#F8FAFC' },
  BUR: { primary: '#6B21A8', trim: '#38BDF8' },
  CHE: { primary: '#1D4ED8', trim: '#93C5FD' },
  CRY: { primary: '#1E40AF', trim: '#EF4444' },
  EVE: { primary: '#1D4ED8', trim: '#FFFFFF' },
  FUL: { primary: '#E2E8F0', trim: '#0F172A' },
  IPS: { primary: '#2563EB', trim: '#FFFFFF' },
  LEE: { primary: '#F8FAFC', trim: '#FACC15' },
  LEI: { primary: '#1D4ED8', trim: '#FACC15' },
  LIV: { primary: '#C81E1E', trim: '#FBBF24' },
  MCI: { primary: '#38BDF8', trim: '#F8FAFC' },
  MUN: { primary: '#DC2626', trim: '#0F172A' },
  NEW: { primary: '#E2E8F0', trim: '#18181B' },
  NFO: { primary: '#DC2626', trim: '#FFFFFF' },
  SOU: { primary: '#DC2626', trim: '#F8FAFC' },
  SUN: { primary: '#DC2626', trim: '#FFFFFF' },
  TOT: { primary: '#F1F5F9', trim: '#1E293B' },
  WHU: { primary: '#7F1D1D', trim: '#38BDF8' },
  WOL: { primary: '#F59E0B', trim: '#0F172A' },
};

export function getClubKit(shortName?: string): ClubKitTheme {
  if (!shortName) return { primary: '#10B981', trim: '#38BDF8' };
  return KIT_BY_SHORT[shortName.toUpperCase()] ?? { primary: '#10B981', trim: '#38BDF8' };
}
