import { countsAsSpending, dateKey, moveMonth, type Entry, type PersonBalance } from './ledger';

export function period(month: string, today: string) {
  const lastDay = (key: string) => Number(new Date(Date.parse(moveMonth(key, 1) + '-01T00:00:00Z') - 1).getUTCDate());
  const previous = moveMonth(month, -1);
  const current = today.startsWith(month + '-');
  const days = current ? Number(today.slice(-2)) : lastDay(month);
  return { previous, days, previousDays: current ? Math.min(days, lastDay(previous)) : lastDay(previous) };
}

export const personal = (entry: Entry) => entry.amountPaise - entry.splitPaise;
export const keyOf = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
export const tagsOf = (entry: Entry) => entry.tags.split(',').map(tag => tag.trim()).filter(Boolean);

// Positive means the friend owes you. Reverse the old entry before previewing an edit.
export function balanceBeforeRepayment(person: PersonBalance, entry?: Entry) {
  const net = person.receivable - person.payable;
  if (!entry || !person.entries.some(row => row.id === entry.id)) return net;
  if (entry.kind === 'repayment') return net + (entry.direction === 'credit' ? entry.amountPaise : -entry.amountPaise);
  return net + (entry.classification === 'lent' ? -entry.amountPaise : entry.amountPaise);
}

export function summarize(entries: Entry[], month: string, days: number, tag: string, people: PersonBalance[] = []) {
  const daily = Array<number>(days).fill(0);
  const categories = new Map<number, { sum: number; payments: Entry[] }>();
  const paymentsByDay = new Map<number, Entry[]>();
  const friends = new Map<string, { name: string; covered: number; received: number; repaid: number }>();
  let paid = 0, paidByOthers = 0, covered = 0, received = 0, repaid = 0, credits = 0, refunds = 0, lent = 0, owed = 0;
  let count = 0;
  const owners = new Map<string, PersonBalance>();
  for (const person of people) {
    owners.set(person.id, person);
    for (const alias of person.aliases) owners.set(alias.id, person);
  }
  function friend(id: string, label: string) {
    const owner = owners.get(id);
    const key = owner?.id ?? id;
    const name = owner?.name ?? label;
    const row = friends.get(key) ?? { name, covered: 0, received: 0, repaid: 0 };
    friends.set(key, row);
    return row;
  }
  for (const entry of entries) {
    const date = dateKey(entry.time);
    const day = Number(date.slice(-2));
    if (!date.startsWith(month + '-') || day > days || entry.status !== 'posted' || entry.review || entry.reversed) continue;
    if (tag && !tagsOf(entry).some(value => keyOf(value) === tag)) continue;
    if (countsAsSpending(entry)) {
      count++;
      const amount = personal(entry);
      daily[day - 1] += amount;
      const dayEntries = paymentsByDay.get(day) ?? [];
      dayEntries.push(entry);
      paymentsByDay.set(day, dayEntries);
      const id = entry.categoryId ?? 0;
      const category = categories.get(id) ?? { sum: 0, payments: [] };
      category.sum += amount;
      category.payments.push(entry);
      categories.set(id, category);
      if (entry.groupId && entry.personId) paidByOthers += amount;
    }
    if (entry.splitPaise > 0 && entry.kind === 'payment' && entry.classification === 'expense' && entry.direction === 'debit') {
      paid += entry.amountPaise;
      covered += entry.splitPaise;
      for (const share of entry.shares) friend(share.friendId, share.name).covered += share.paise;
    }
    if (entry.kind === 'repayment') {
      const name = entry.personName ?? entry.merchant;
      if (entry.direction === 'credit') {
        received += entry.amountPaise;
        if (name && entry.personId) friend(entry.personId, name).received += entry.amountPaise;
      } else {
        repaid += entry.amountPaise;
        if (name && entry.personId) friend(entry.personId, name).repaid += entry.amountPaise;
      }
    }
    if (entry.kind === 'refund') refunds += entry.amountPaise;
    if (entry.kind === 'payment' && entry.direction === 'credit' && entry.classification === 'income') credits += entry.amountPaise;
    if (entry.kind === 'payment' && entry.classification === 'lent') lent += entry.amountPaise;
    if (entry.kind !== 'repayment' && entry.classification === 'owed') owed += entry.amountPaise;
  }
  let total = 0;
  const cumulative = daily.map(value => (total += value));
  return { total, count, cumulative, categories, paymentsByDay, paid, paidByOthers, covered, friends, received, repaid, credits, refunds, lent, owed };
}

export function merchantsFor(entries: Entry[]) {
  const groups = new Map<string, { name: string; sum: number; entries: Entry[] }>();
  for (const entry of entries) {
    const name = entry.merchant?.trim() || 'Unknown payee';
    const key = keyOf(name);
    const group = groups.get(key) ?? { name, sum: 0, entries: [] };
    group.sum += personal(entry);
    group.entries.push(entry);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.sum - a.sum || a.name.localeCompare(b.name));
}
