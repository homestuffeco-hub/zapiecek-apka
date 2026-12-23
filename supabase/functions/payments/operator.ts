// What every payment operator looks like to payments.ts. Implementations: payu.ts, p24.ts.
export type Method = 'blik' | 'gpay' | 'card' | 'any';
export type State = {
  state: 'open' | 'cancelled' | 'paid';
  grosze?: number;
  currency?: string;
  with?: 'blik' | 'card' | 'transfer' | 'other'; // = vouchers.paid_with
  opStatus?: string; // „NEW” = nobody is working on it yet; anything else while open = the client reads „czekamy na bank”
  opMethod?: string;
};
export type Refund = { ref: string | null; state: 'pending' | 'done' | 'failed'; grosze: number }; // ref = null: made in the operator's own panel
export type NewOrder = {
  id: string; grosze: number; currency: string; description: string; method: Method;
  email?: string; ip: string; returnUrl: string; notifyUrl: string;
};
export type NewRefund = { ref: string; grosze: number; currency: string; description: string; notifyUrl: string };
export type Notice = { externalId?: string; id?: string; refund: boolean; told?: Refund }; // told = the refund itself, when the signature covers it
export interface Operator {
  sandbox: boolean;
  start(o: NewOrder): Promise<{ externalId: string; url: string }>;
  status(externalId: string, id: string, startedAt?: string): Promise<State>;
  cancel?(externalId: string): Promise<void>; // missing = this operator cannot close an open payment, it only runs out of time
  refund(externalId: string, r: NewRefund): Promise<{ ok: boolean; error?: string }>;
  // null = this account has never had such an order; „hidden” = this account may not read its refunds
  refunds(externalId: string, ours?: { ref: string; grosze: number }): Promise<Refund[] | null | 'hidden'>;
  notice(headers: Headers, raw: string): Notice | null; // null = not signed by the operator
  check(): Promise<void>;                               // are the keys good?
}

export class OperatorError extends Error {
  rejected = false; // the operator does not accept our keys (anything else may be a passing failure)
}

export function same(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ (b.charCodeAt(i % (b.length || 1)) || 0);
  return diff === 0;
}
