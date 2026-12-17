import { useCallback, useEffect, useRef, useState } from 'react';
import { requireNativeModule } from 'expo';
import type { Account } from './Account';

export type LoanTarget = { id: string; name: string; kind: 'member' | 'guest'; muted?: boolean; unavailable?: boolean };
export type LoanEvent = { eventId: string; direction: 'lent' | 'owed'; amountPaise: number; time: number; mine: boolean };
export type Space = { spaceId: string; targetId: string; name: string; kind: LoanTarget['kind'];
  revision: number; balance: number; events: LoanEvent[] };
type Pending = Pick<LoanEvent, 'direction' | 'amountPaise' | 'time'> & {
  operationId: string; targetId: string; kind: LoanTarget['kind']; rejected: boolean;
};
type Snapshot = { spaces?: Space[]; targets?: LoanTarget[]; pending: Pending[] };
type Command = 'cache' | 'queue' | 'sync' | 'dismiss' | 'safety' | 'block';
const native = requireNativeModule<{
  pilotAccount(action: 'friends', fields: Record<string, string>): Promise<{ state: string; payload?: string }>;
}>('UpiCapture');

export function parseLoan(value: string) {
  const match = /^(\d+|\d{1,3}(?:,\d{2})*,\d{3})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return 0;
  const paise = Number(match[1].replaceAll(',', '') + (match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(paise) ? paise : 0;
}

export function projectedBalance(space: Space | undefined, events: LoanEvent[]) {
  const sum = events.reduce((n, event) => n + BigInt(event.direction === 'lent' ? event.amountPaise : -event.amountPaise),
    BigInt(space?.balance ?? 0));
  return Number.isSafeInteger(Number(sum)) ? Number(sum) : null;
}

export type Direct = ReturnType<typeof useDirect>;
export function useDirect(account: Account) {
  const status = account.result;
  const owner = status.state === 'active' || status.state === 'offline' ? status.accountId ?? '' : '';
  const [data, setData] = useState<{ owner: string; snapshot: Snapshot }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  const snapshot = data?.owner === owner ? data.snapshot : undefined;
  const invalidate = useCallback(() => { sequence.current++; }, []);

  const execute = useCallback(async (operation: Command, fields: Record<string, string> = {}) => {
    if (!owner) return false;
    const seq = ++sequence.current;
    setBusy(true);
    setError('');
    async function call(command: Command, params: Record<string, string> = {}) {
      const response = await native.pilotAccount('friends', { ...params, operation: command, ownerId: owner });
      if (response.state !== 'ok' || !response.payload) throw new Error(response.state);
      if (seq === sequence.current && command !== 'safety' && command !== 'block') {
        setData({ owner, snapshot: JSON.parse(response.payload) as Snapshot });
      }
    }
    try {
      await call(operation, fields);
      return true;
    } catch (e) {
      if (seq === sequence.current) {
        setError(e instanceof Error && e.message === 'expired' ? 'Session ended. Sign in again.'
          : operation === 'queue' ? 'Could not queue this loan. Refresh your friends and try again.'
          : 'Could not update Cosmos. Retry sync to check the latest balances.');
      }
      return false;
    } finally {
      if (seq === sequence.current) setBusy(false);
    }
  }, [owner]);

  const refresh = useCallback(() => execute('sync'), [execute]);
  useEffect(() => {
    if (!owner) return;
    let live = true;
    void execute('cache').then(() => {
      if (live && status.state === 'active') void refresh();
    });
    return () => { live = false; invalidate(); };
  }, [execute, owner, refresh, status, invalidate]);

  return { owner, busy, error, execute, refresh, targets: snapshot?.targets ?? [],
    spaces: snapshot?.spaces ?? [], pending: snapshot?.pending ?? [] };
}
