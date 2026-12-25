import type { BillingCurrency } from '../types/fpl.ts';

const CURRENCY_STORAGE_KEY = 'fpl_oracle_preferred_currency_v1';

/**
 * Reads a user's manually chosen currency or auto-detects the most natural
 * default currency (GBP for UK, NGN for Nigeria, USD for all other global regions)
 * using browser timezone and language hints.
 */
export function detectDefaultCurrency(): BillingCurrency {
  if (typeof window === 'undefined') return 'USD';

  try {
    const saved = window.localStorage.getItem(CURRENCY_STORAGE_KEY);
    if (saved === 'NGN' || saved === 'USD' || saved === 'GBP') {
      return saved;
    }
  } catch {
    // ignore storage errors
  }

  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const lang = (navigator.language || '').toLowerCase();

    if (tz === 'Africa/Lagos' || lang.endsWith('-ng')) {
      return 'NGN';
    }
    if (
      tz === 'Europe/London' ||
      tz === 'Europe/Belfast' ||
      tz === 'Europe/Guernsey' ||
      tz === 'Europe/Jersey' ||
      lang === 'en-gb'
    ) {
      return 'GBP';
    }
  } catch {
    // ignore Intl fallback issues
  }

  return 'USD';
}

export function savePreferredCurrency(currency: BillingCurrency): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CURRENCY_STORAGE_KEY, currency);
  } catch {
    // ignore storage errors
  }
}

/**
 * Formats an epoch timestamp into the manager's local date, time, and timezone
 * abbreviation (e.g., "Sat, 11:00 GMT" or "Sat, 12:00 WAT" or "Sat, 06:00 EST").
 */
export function formatLocalDeadline(timestampMs: number): string {
  try {
    const dt = new Date(timestampMs);
    if (Number.isNaN(dt.getTime())) return '';
    return new Intl.DateTimeFormat(undefined, {
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(dt);
  } catch {
    return '';
  }
}

/**
 * Converts the daily FPL price-change window (~01:30 UTC) into the user's
 * local timezone (e.g., "01:30 GMT", "02:30 WAT", "20:30 EST").
 */
export function getLocalPriceChangeWindow(): string {
  try {
    const now = new Date();
    const utcWindow = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 1, 30, 0)
    );
    return new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(utcWindow);
  } catch {
    return '01:30 UTC';
  }
}

export function getLocalTimeZoneName(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}
