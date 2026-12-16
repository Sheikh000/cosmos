import { classifications, countsAsSpending, dateKey, type Classification, type Entry, type Snapshot } from './ledger';
import { keyOf, personal } from './spending';

export interface Filters {
  query: string;
  scope: 'month' | 'all' | 'range';
  type: 'all' | 'spent' | 'received' | 'review' | 'uncategorized' | Classification;
  category: number | null;
  person: string;
  friendId?: string;
  minimum: string;
  maximum: string;
  from: string;
  to: string;
}

export const defaults: Filters = {
  scope: 'month', query: '', type: 'all', category: null, person: '', minimum: '', maximum: '', from: '', to: '',
};

export const typeLabels = {
  all: 'All', spent: 'Spent', received: 'Received', review: 'Needs review', uncategorized: 'Uncategorized UPI', ...classifications,
};

export function paymentType(entry: Entry, types: Snapshot['types']) {
  if (entry.kind === 'repayment') return entry.direction === 'credit' ? 'They paid me' : 'I paid them';
  if (entry.kind === 'refund') return 'Refund';
  if (entry.kind === 'reversal') return 'Reversal';
  return types.find(type => type.id === entry.customTypeId)?.name ?? classifications[entry.classification];
}

export function paymentStatus(entry: Entry) {
  if (entry.review) return 'Needs review';
  if (entry.reversed) return 'Reversed';
  return { posted: 'Completed', failed: 'Failed', pending: 'Pending' }[entry.status];
}

export function validRange(filters: Filters) {
  const { minimum, maximum, scope, from, to } = filters;
  if (scope === 'range' && (!from || !to || from > to)) return 'Choose a start date on or before the end date.';
  if ([minimum, maximum].some(value => value && (!/^\d+(\.\d{1,2})?$/.test(value) ||
    !Number.isSafeInteger(Math.round(Number(value) * 100))))) return 'Use positive amounts or zero with up to two decimal places.';
  if (maximum && Number(minimum) > Number(maximum)) return 'The maximum must be at least the minimum.';
}

export function uncategorizedUpi(entry: Entry) {
  return entry.upi && entry.categoryId == null && entry.kind === 'payment' &&
    entry.status === 'posted' && !entry.review && !entry.reversed &&
    (entry.classification === 'expense' || entry.classification === 'income');
}

function matchesType(entry: Entry, type: Filters['type']) {
  switch (type) {
    case 'all': return true;
    case 'spent': return countsAsSpending(entry);
    case 'received': return entry.direction === 'credit' && entry.kind !== 'obligation' &&
      entry.status === 'posted' && !entry.review && !entry.reversed;
    case 'uncategorized': return uncategorizedUpi(entry);
    case 'review': return entry.review;
    default: return entry.classification === type;
  }
}

export function groupActivity(entries: Entry[], filters: Filters, categories: Map<number, string>, types: Snapshot['types'], people: Snapshot['people']) {
  const profile = filters.friendId && people.find(p => p.id === filters.friendId || p.aliases.some(a => a.id === filters.friendId));
  const ids = profile ? new Set([profile.id, ...profile.aliases.map(alias => alias.id)]) : undefined;
  const query = keyOf(filters.query);
  const amountQuery = query.replace(/[₹,\s]/g, '');
  const exactAmount = /^\d+(\.\d{1,2})?$/.test(amountQuery) ? Math.round(Number(amountQuery) * 100) : null;
  const person = keyOf(filters.person);
  const min = Math.round(Number(filters.minimum) * 100);
  const max = filters.maximum ? Math.round(Number(filters.maximum) * 100) : Infinity;
  const sections: { key: string; data: Entry[]; spent: number }[] = [];
  for (const entry of entries) {
    if (!matchesType(entry, filters.type) || entry.amountPaise < min || entry.amountPaise > max) continue;
    if (filters.category !== null && (entry.categoryId ?? 0) !== filters.category) continue;
    if (filters.friendId && !(entry.personId && ids?.has(entry.personId)) &&
        !entry.shares.some(share => ids?.has(share.friendId))) continue;
    if (person || query) {
      const names = [entry.merchant, entry.personName, ...entry.shares.map(share => share.name)];
      if (person && !names.some(name => name && keyOf(name).includes(person))) continue;
      if (query && exactAmount !== entry.amountPaise && ![...names, entry.purpose, entry.tags, entry.notes, entry.bank, entry.reference,
        categories.get(entry.categoryId ?? 0), paymentType(entry, types)]
        .some(value => value && keyOf(value).includes(query))) continue;
    }
    const key = dateKey(entry.time);
    if (filters.scope === 'range' && (key < filters.from || key > filters.to)) continue;
    // Both ledger queries return newest first, using the edited date when present.
    let section = sections[sections.length - 1];
    if (section?.key !== key) {
      section = { key, spent: 0, data: [] };
      sections.push(section);
    }
    section.data.push(entry);
    if (countsAsSpending(entry)) section.spent += personal(entry);
  }
  return sections;
}

const timeFormat = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });

export function paymentTime(entry: Entry) {
  if (entry.timeBasis === 'date') return '';
  return (entry.timeBasis === 'received' ? 'Alert at ' : '') + timeFormat.format(entry.time);
}
