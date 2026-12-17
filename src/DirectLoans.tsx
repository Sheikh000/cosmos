import { useRef, useState } from 'react';
import { Alert, FlatList, Keyboard, Modal, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { SearchSheet } from './SearchSheet';
import { useTheme } from './theme';
import { parseLoan, projectedBalance, type Direct, type LoanTarget } from './directLedger';

function Button({ title, press, disabled = false, primary = false }: {
  title: string; press: () => void; disabled?: boolean; primary?: boolean;
}) {
  const { styles } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={title} disabled={disabled}
    accessibilityState={{ disabled }} onPress={press}
    style={({ pressed }) => [styles.button, primary && styles.primary, disabled && styles.disabled, pressed && styles.pressed]}>
    <Text style={[styles.buttonText, primary && styles.primaryText]}>{title}</Text>
  </Pressable>;
}

const date = (time: number) => new Date(time).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
const label = (balance: number, money: (n: number) => string) =>
  balance === 0 ? 'Even' : (balance > 0 ? 'To receive ' : 'To pay ') + money(Math.abs(balance));

export function DirectLoanForm({ direct, direction, amount, setAmount, local, saved }: {
  direct: Direct; direction: 'lent' | 'owed'; amount: string; setAmount: (v: string) => void;
  local: () => void; saved: () => void;
}) {
  const { styles, colors, money, hidden } = useTheme();
  const [selected, setSelected] = useState<LoanTarget>();
  const [picker, setPicker] = useState(false);
  const submitting = useRef(false);
  const paise = parseLoan(amount);
  const choices = direct.targets.filter(t => !t.unavailable);
  const target = choices.find(t => t.id === selected?.id && t.kind === selected.kind);
  const lending = direction === 'lent';
  async function save() {
    if (submitting.current || !paise || !target || hidden) return;
    submitting.current = true;
    Keyboard.dismiss();
    const queued = await direct.execute('queue', { targetId: target.id, kind: target.kind, direction, amountPaise: String(paise) });
    if (queued) {
      saved();
      void direct.refresh();
    } else submitting.current = false;
  }
  return <>
    <Text style={styles.heading}>{lending ? 'Who did you lend to?' : 'Who did you borrow from?'}</Text>
    <Button title="Record on this phone only" press={local} disabled={direct.busy && !!target} />
    <Text style={styles.rowTitle}>Cosmos account</Text>
    {!!direct.error && <Text accessibilityRole="alert" style={styles.error}>{direct.error}</Text>}
    {direct.busy && <Text accessibilityLiveRegion="polite" style={styles.body}>Updating balances…</Text>}
    {choices.length ? <Button title={target ? target.name + ' · ' + target.id.slice(-6) : 'Choose a member or guest'}
      press={() => setPicker(true)} disabled={direct.busy} /> :
      !direct.busy && <Text style={styles.body}>Save a member or guest in Friends → Add friend first.</Text>}
    {!direct.busy && (!choices.length || !!direct.error) && <Button title="Refresh" press={() => void direct.refresh()} />}
    {picker && <SearchSheet title="Cosmos friends" items={choices} select={item => { setSelected(item); setPicker(false); }}
      detail={item => (item.kind === 'member' ? 'Member' : 'Private guest') + ' · ' + item.id.slice(-6)}
      close={() => setPicker(false)} />}
    {target && hidden && <Text style={styles.body}>Show amounts to enter a Cosmos loan.</Text>}
    {target && !hidden && <>
      <Text style={styles.rowTitle}>Amount (₹)</Text>
      <TextInput accessibilityLabel="Loan amount in rupees" value={amount} onChangeText={setAmount}
        keyboardType="decimal-pad" placeholder="0" placeholderTextColor={colors.muted} maxLength={22}
        style={[styles.input, styles.balanceAmount]} />
      <View style={styles.shareCard}>
        <Text style={styles.rowTitle}>{target.kind === 'member' ? 'Visible to you and ' + target.name : 'Only you · Private guest'}</Text>
        <Text style={styles.body}>{paise ? (lending ? 'You’ll receive ' : 'You’ll pay ') + money(paise) + '. ' : ''}
          Recorded now. This does not move money or change spending.</Text>
      </View>
      {!!amount && !paise && <Text style={styles.error}>Enter a positive amount with up to two decimal places.</Text>}
      <Button primary title={target.kind === 'member' ? 'Save shared loan' : 'Save private guest loan'}
        disabled={direct.busy || !paise || hidden} press={() => void save()} />
    </>}
  </>;
}

export function DirectBalances({ direct }: { direct: Direct }) {
  const { styles, money } = useTheme();
  const [open, setOpen] = useState('');
  const space = direct.spaces.find(s => s.spaceId === open);
  const target = direct.targets.find(t => t.id === space?.targetId);
  async function control(action: string, eventId?: string) {
    if (!target) return;
    const ok = action === 'block' ? await direct.execute('block', { accountId: target.id })
      : await direct.execute('safety', { target: target.id, action, ...(eventId && { eventId }) });
    if (ok) {
      if (action === 'report') Alert.alert('Report received', 'The activity ID was recorded for review.');
      await direct.refresh();
    }
  }
  const rows = direct.spaces.filter(s => s.events.length);
  if (!rows.length && !direct.pending.length && !direct.error) return null;
  return <View style={styles.panel}>
    <Text accessibilityRole="header" style={styles.heading}>Cosmos balances</Text>
    {!!direct.error && <Text accessibilityRole="alert" style={styles.error}>{direct.error}</Text>}
    {direct.pending.map(p => <View key={p.operationId} style={styles.shareCard}>
      <Text style={styles.rowTitle}>{p.rejected ? 'Not accepted' : 'Pending sync'} · {direct.targets.find(t => t.id === p.targetId)?.name ?? p.targetId.slice(-6)}</Text>
      <Text style={styles.small}>{p.direction === 'lent' ? 'Given ' : 'Taken '}{money(p.amountPaise)} · {date(p.time)}</Text>
      {p.rejected && <Button title="Dismiss rejected entry" disabled={direct.busy}
        press={() => void direct.execute('dismiss', { operationId: p.operationId })} />}
    </View>)}
    {rows.map(s => <Pressable accessibilityRole="button" key={s.spaceId} style={styles.optionRow} onPress={() => setOpen(s.spaceId)}>
      <View style={styles.grow}>
        <Text style={styles.rowTitle}>{s.name} · {s.targetId.slice(-6)}</Text>
        <Text style={styles.small}>{s.kind === 'guest' ? 'Private guest history' : 'Shared history'}</Text>
      </View>
      <Text style={styles.accent}>{label(s.balance, money)}</Text>
    </Pressable>)}
    <Button title={direct.busy ? 'Updating…' : direct.pending.length ? 'Retry sync' : 'Refresh balances'}
      disabled={direct.busy} press={() => void direct.refresh()} />
    {space && <Modal visible onRequestClose={() => setOpen('')}>
      <SafeAreaProvider><SafeAreaView style={styles.root}>
        <View style={styles.sheetHeader}>
          <Text style={[styles.heading, styles.grow]}>{space.name}</Text>
          <Button title="Close" press={() => setOpen('')} />
        </View>
        <FlatList data={space.events} keyExtractor={event => event.eventId} contentContainerStyle={styles.page}
          ListHeaderComponent={<View style={styles.panel}>
            <Text style={styles.heading}>{label(space.balance, money)}</Text>
            <Text style={styles.small}>{space.kind === 'guest' ? 'Visible only to you' : 'Shared with ' + space.name}</Text>
            {!!direct.error && <Text style={styles.error}>{direct.error}</Text>}
            {target?.kind === 'member' && <View style={styles.wrap}>
              <Button title={target.muted ? 'Unmute' : 'Mute alerts'} disabled={direct.busy}
                press={() => void control(target.muted ? 'unmute' : 'mute')} />
              {!target.unavailable && <Button title="Block" disabled={direct.busy} press={() =>
                Alert.alert('Block this member?', 'New shared loans stop. Existing history stays visible.', [
                  { text: 'Cancel' }, { text: 'Block', onPress: () => void control('block') },
                ])} />}
            </View>}
          </View>}
          renderItem={({ item }) => <View style={styles.panel}>
            <Text style={styles.rowTitle}>{item.direction === 'lent' ? 'You gave ' : 'You took '}{money(item.amountPaise)}</Text>
            <Text style={styles.small}>{date(item.time)} · Recorded by {item.mine ? 'you' : space.name}</Text>
            {!item.mine && <Button title="Report this entry" disabled={direct.busy} press={() => Alert.alert('Report this entry?',
              'Send the entry ID for review. Your balance stays unchanged.', [
                { text: 'Cancel' }, { text: 'Report', onPress: () => void control('report', item.eventId) },
              ])} />}
          </View>} />
      </SafeAreaView></SafeAreaProvider>
    </Modal>}
  </View>;
}

export function HistoryReview({ direct, guestId, accountId, name, submit, busy }: {
  direct: Direct; guestId: string; accountId: string; name: string; busy: boolean;
  submit: (fields: Record<string, string>) => void;
}) {
  const { styles, money, hidden } = useTheme();
  const [ids, setIds] = useState<string[]>([]);
  const source = direct.spaces.find(s => s.targetId === guestId);
  const current = direct.spaces.find(s => s.targetId === accountId);
  const events = source?.events ?? [];
  const selected = events.filter(e => ids.includes(e.eventId));
  const balance = projectedBalance(current, selected);
  const pending = direct.pending.some(p => [guestId, accountId].includes(p.targetId) && !p.rejected);
  const disabled = busy || direct.busy || pending || !!direct.error;
  function send(share: boolean) {
    submit({ revision: String(source?.revision ?? 0), sharedRevision: String(current?.revision ?? 0), eventIds: JSON.stringify(share ? selected.map(e => e.eventId) : []) });
  }
  return <>
    {pending && <Text style={styles.error}>Sync pending loans before reviewing history.</Text>}
    {!!events.length && <>
      <Text style={styles.body}>Choose earlier loans to share with {name}. Unselected loans stay private.</Text>
      {events.map(event => <Pressable key={event.eventId} accessibilityRole="checkbox" disabled={disabled || hidden}
        accessibilityState={{ checked: ids.includes(event.eventId), disabled: disabled || hidden }} style={styles.optionRow}
        onPress={() => setIds(ids.includes(event.eventId) ? ids.filter(id => id !== event.eventId) : [...ids, event.eventId])}>
        <View style={styles.grow}>
          <Text style={styles.rowTitle}>{event.direction === 'lent' ? 'Given ' : 'Taken '}{money(event.amountPaise)}</Text>
          <Text style={styles.small}>{date(event.time)}</Text>
        </View>
        <Text style={styles.accent}>{ids.includes(event.eventId) ? 'Selected' : 'Select'}</Text>
      </Pressable>)}
      <Text style={styles.body}>{hidden ? 'Show amounts to select loans.' : balance === null ? 'Balance exceeds the supported range.' :
        'Shared balance after linking · ' + label(balance, money)}</Text>
      <Button title={'Share selected (' + selected.length + ')'} primary disabled={disabled || hidden || !selected.length || balance === null}
        press={() => send(true)} />
    </>}
    <Button title={events.length ? 'Skip history and link' : 'Link identity only'} disabled={disabled} press={() => send(false)} />
  </>;
}
