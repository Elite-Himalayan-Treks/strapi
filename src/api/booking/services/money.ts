/**
 * Booking money helpers — keep rounding and remaining-balance
 * invariants identical everywhere (checkout, apply, public API).
 */

export function roundMoney(n: number): number {
  return Math.round(Number(n) * 100) / 100;
}

export function remainingBalance(
  totalAmount: number,
  amountPaid: number,
): number {
  return Math.max(roundMoney(Number(totalAmount) - Number(amountPaid || 0)), 0);
}

export function chargeNowAmount(
  totalAmount: number,
  paymentType: 'full' | 'deposit',
  depositPercent: number,
): number {
  const total = roundMoney(totalAmount);
  if (paymentType !== 'deposit') return total;
  const pct = Math.min(Math.max(Number(depositPercent) || 0, 1), 100);
  return roundMoney((total * pct) / 100);
}

export type SettlementStatus = 'pending' | 'partially_paid' | 'paid';

export function settlementStatus(
  amountPaid: number,
  remaining: number,
): SettlementStatus {
  const paid = roundMoney(Number(amountPaid) || 0);
  const due = roundMoney(Number(remaining) || 0);
  if (paid > 0 && due <= 0) return 'paid';
  if (paid > 0 && due > 0) return 'partially_paid';
  return 'pending';
}

export function amountsMatch(
  expected: number,
  actual: unknown,
): boolean {
  if (actual == null || actual === '') return true;
  const n = Number(actual);
  if (!Number.isFinite(n)) return true;
  return roundMoney(n) === roundMoney(expected);
}

/**
 * 2C2P answers 2002 "Transaction not found" while the customer has not paid yet (page still open).
 * That is only a failure once the payment page has expired; until then the payment stays pending,
 * so we never open a second payment page next to a live one (double-charge risk).
 */
const PENDING_PAYMENT_TTL_MS =
  Math.max(Number(process.env.BOOKING_PAYMENT_PENDING_MINUTES) || 60, 5) * 60_000;

export function isNotYetPaidExpired(createdAt: unknown, now = Date.now()): boolean {
  const created = Date.parse(String(createdAt ?? ''));
  return Number.isFinite(created) && now - created > PENDING_PAYMENT_TTL_MS;
}

/** [amount, currency] pairs reported by 2C2P: the processed pair and, when converted, the original (fx) pair. */
export function gatewayPairs(result: Record<string, unknown>): Array<[number, string]> {
  const pairs: Array<[number, string]> = [];
  for (const [a, c] of [
    [result.amount, result.currencyCode],
    [result.fxAmount, result.fxCurrencyCode],
  ]) {
    const amount = a === '' || a == null ? NaN : Number(a);
    const currency = String(c ?? '').trim().toUpperCase();
    if (Number.isFinite(amount) && currency) pairs.push([amount, currency]);
  }
  return pairs;
}
