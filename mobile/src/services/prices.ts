import { numberText } from './pharmacies';

export type Quote = {
  id: string;
  pharmacy_id: string;
  quantity: number;
  paise: number;
  generic_name: string | null;
  checked_at: string;
  role: 'ELDER' | 'CARETAKER';
  today: boolean;
  lowest: boolean;
};

// Interpret rupees as decimal text. Do not round a fractional paise or strip separators.
export function readPaise(value: string) {
  const match = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(numberText(value).trim());
  if (!match) return 0;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}
export function rupees(paise: number) {
  return '₹' + Math.floor(paise / 100) + '.' + String(paise % 100).padStart(2, '0');
}
export function unitPrice(q: Pick<Quote, 'paise' | 'quantity'>) {
  if (q.paise < q.quantity) return '< ₹0.01';
  return (q.paise % q.quantity ? '≈ ' : '') + rupees(Math.round(q.paise / q.quantity));
}
export function sameProduct(q: Quote, shop: string, name: string) {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  return q.pharmacy_id === shop && norm(q.generic_name ?? '') === norm(name);
}
