/**
 * USD amounts as bigint fixed-point with 18 decimals (1 USD = 10^18). No floating point is
 * used anywhere in accounting; display formatting is the only place values become strings.
 */
export const USD_DECIMALS = 18;
export const USD_SCALE = 10n ** BigInt(USD_DECIMALS);

const DECIMAL = /^(-)?(\d+)(?:\.(\d+))?$/;

/** Parses a decimal string ("12.5", "-0.000001") into USD fixed-point. Rejects extra precision. */
export function usd(value: string): bigint {
  const match = DECIMAL.exec(value.trim());
  if (!match) throw new Error(`Bukan angka desimal: ${value}`);
  const [, sign, whole, frac = ''] = match;
  if (frac.length > USD_DECIMALS)
    throw new Error(`Presisi melebihi ${USD_DECIMALS} desimal: ${value}`);
  const amount = BigInt(whole!) * USD_SCALE + BigInt(frac.padEnd(USD_DECIMALS, '0'));
  return sign ? -amount : amount;
}

/** Formats USD fixed-point as a decimal string with `digits` fractional digits (truncated). */
export function formatUsd(amount: bigint, digits = 2): string {
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const whole = abs / USD_SCALE;
  const frac = (abs % USD_SCALE).toString().padStart(USD_DECIMALS, '0').slice(0, digits);
  return `${negative ? '-' : ''}${whole}${digits > 0 ? `.${frac}` : ''}`;
}

/**
 * USD value of a raw on-chain quantity: amountRaw / 10^decimals × price, where `priceUsd`
 * is the USD price of one whole unit (fixed-point). Rounds toward zero.
 */
export function valueOf(amountRaw: bigint, decimals: number, priceUsd: bigint): bigint {
  if (amountRaw < 0n) throw new Error('amountRaw negatif');
  return (amountRaw * priceUsd) / 10n ** BigInt(decimals);
}

/** Splits `total` proportionally (part/whole) with floor rounding; callers keep the remainder. */
export const proportion = (total: bigint, part: bigint, whole: bigint): bigint =>
  whole === 0n ? 0n : (total * part) / whole;
