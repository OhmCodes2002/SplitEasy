/**
 * Formats an integer minor-unit amount (e.g. paise/cents) into a localized currency string.
 */
export function formatMinor(amountMinor: number, currency = 'INR', locale = 'en-IN'): string {
  const major = amountMinor / 100;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(major);
}

/**
 * Parses a decimal string or number in major units (e.g. "123.45") into integer minor units.
 * Throws if invalid or negative when allowNegative is false.
 */
export function toMinorUnits(value: string | number, allowNegative = false): number {
  const num = typeof value === 'number' ? value : Number(value.trim());
  if (!Number.isFinite(num)) {
    throw new Error('Invalid monetary amount');
  }
  const minor = Math.round(num * 100);
  if (!allowNegative && minor < 0) {
    throw new Error('Amount cannot be negative');
  }
  return minor;
}

/**
 * Converts integer minor units into a fixed 2-decimal major-unit string suitable for form inputs.
 */
export function fromMinorUnits(amountMinor: number): string {
  return (amountMinor / 100).toFixed(2);
}
