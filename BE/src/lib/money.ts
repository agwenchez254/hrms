/** All money is stored/computed as integer cents (KES minor units). */
export const toDecimal = (cents: number) => (cents / 100).toFixed(2);
export const pct = (cents: number, rate: number) => Math.round(cents * rate);
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
