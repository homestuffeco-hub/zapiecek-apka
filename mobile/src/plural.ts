// Polska odmiana liczebników: 1 miejsce, 2–4 miejsca, 5+ miejsc (12–14 → miejsc).
export function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const d = n % 10, h = n % 100;
  return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
}

// „Zostało 1 miejsce”, „Zostały 3 miejsca”, „Zostało 5 miejsc”.
export function seatsLeft(n: number): string {
  const verb = plural(n, 'Zostało', 'Zostały', 'Zostało');
  return `${verb} ${n} ${plural(n, 'miejsce', 'miejsca', 'miejsc')}`;
}
