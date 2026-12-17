import type { ExpenseGroup, GroupDebt, PersonBalance } from './ledger';

export function groupBalance(debts: GroupDebt[], id = 'me') {
  let receive = 0, pay = 0;
  for (const debt of debts) {
    if (debt.to === id) receive += debt.paise;
    if (debt.from === id) pay += debt.paise;
  }
  return { receive, pay, net: receive - pay };
}

export function groupName(group: ExpenseGroup, id: string) {
  return group.members.find(member => member.id === id)?.name ?? 'Unknown member';
}

export function parseGroupAmount(text: string) {
  const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return 0;
  const amount = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return amount <= 9_000_000_000_000 ? amount : 0;
}

// Participant order determines who receives each spare paisa.
export function equalShare(total: number, count: number, index: number) {
  return Math.floor(total / count) + (index < total % count ? 1 : 0);
}

export function groupShares(total: number, ids: string[], custom?: Record<string, string>) {
  return ids.map((id, index) => ({
    id, paise: custom ? parseGroupAmount(custom[id] ?? '') :
      equalShare(total, ids.length, index),
  }));
}

// Keep each group's settlement independent from direct loans and repayments.
export function friendGroups(groups: ExpenseGroup[], person: PersonBalance) {
  const ids = new Set([person.id, ...person.aliases.map(alias => alias.id)]);
  return groups.filter(group => group.members.some(member => ids.has(member.id))).map(group => ({
    group, ...groupBalance(group.debts.filter(d => ids.has(d.from) || ids.has(d.to))),
  }));
}
