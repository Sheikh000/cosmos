import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { friendGroups, groupBalance, groupShares, parseGroupAmount } from '../src/groupMath.ts';

// The ledger module initializes Expo on import. Keep the real date and spending logic.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'expo') return {
      shortCircuit: true, url: 'data:text/javascript,export function requireNativeModule() {}',
    };
    return next(specifier === './ledger' ? './ledger.ts' : specifier, context);
  },
});
const { summarize, balanceBeforeRepayment } = await import('../src/spending.ts');
hooks.deregister();

test('equal splits conserve every paisa, with the user first', () => {
  const ids = ['me', 'a', 'b'];
  assert.deepEqual(groupShares(90000, ids).map(s => s.paise), [30000, 30000, 30000]);
  assert.deepEqual(groupShares(10000, ids).map(s => s.paise), [3334, 3333, 3333]);
  for (let count = 2; count <= 30; count++) {
    for (let remainder = 0; remainder < count; remainder++) {
      const total = 100 * count + remainder;
      const parts = groupShares(total, Array.from({ length: count }, (_, i) => String(i)));
      assert.equal(parts.reduce((sum, part) => sum + part.paise, 0), total);
      assert.ok(parts.every((part, i) => part.paise === (i < remainder ? 101 : 100)));
    }
  }
});

test('custom shares use integer paise and reject invalid amounts', () => {
  const parts = groupShares(10000, ['a', 'b'], { a: '0.01', b: '99.99' });
  assert.deepEqual(parts.map(s => s.paise), [1, 9999]);
  for (const input of ['1.001', '-2', '1e3', 'NaN', '90000000000.01']) assert.equal(parseGroupAmount(input), 0);
});

test('group balances preserve direction and ignore third-party debts and direct loans', () => {
  const debts = [{ from: 'a', to: 'me', paise: 300 }, { from: 'me', to: 'b', paise: 100 },
    { from: 'b', to: 'a', paise: 999 }];
  assert.deepEqual(groupBalance(debts), { receive: 300, pay: 100, net: 200 });
  const group = { members: [{ id: 'a' }, { id: 'b' }], debts };
  const result = friendGroups([group], { id: 'c', aliases: [{ id: 'a' }], receivable: 900 });
  assert.deepEqual(result, [{ group, receive: 300, pay: 0, net: 300 }]);
});

test('spending includes only personal shares and keeps same-name friends separate', () => {
  const bill = { time: Date.parse('2026-12-01T12:00:00+05:30'), kind: 'payment', classification: 'expense',
    direction: 'debit', status: 'posted', amountPaise: 90000, splitPaise: 60000,
    shares: ['a', 'b'].map(friendId => ({ friendId, name: 'Sam', paise: 30000 })) };
  const paidByFriend = { ...bill, amountPaise: 1500, splitPaise: 0, groupId: 'trip', personId: 'a' };
  const rows = [bill, paidByFriend, { ...bill, reversed: true }, { ...bill, review: true },
    { ...bill, status: 'pending' }, { ...bill, splitPaise: 0, kind: 'repayment', classification: 'owed' }];
  const result = summarize(rows, '2026-12', 31, '');
  assert.equal(result.total, 31500);
  assert.equal(result.count, 2);
  assert.equal(result.paidByOthers, 1500);
  assert.equal(result.paid, 90000);
  assert.equal(result.covered, 60000);
  assert.equal(result.friends.size, 2);
  assert.equal(result.friends.get('a').covered, 30000);
});

test('editing a repayment reverses only the matching entry in the correct direction', () => {
  const person = { receivable: 800, payable: 300, entries: [{ id: 1 }] };
  const entry = { id: 1, kind: 'repayment', direction: 'credit', amountPaise: 200 };
  assert.equal(balanceBeforeRepayment(person, entry), 700);
  assert.equal(balanceBeforeRepayment(person, { ...entry, direction: 'debit' }), 300);
  assert.equal(balanceBeforeRepayment(person, { ...entry, id: 2 }), 500);
});
