import { useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { hasFullName, matchesFriend, ownsName } from './FriendPicker';
import { type Entry, type FriendChange, type PersonBalance } from './ledger';
import { keyOf } from './spending';
import { useTheme } from './theme';

export type PaymentAction = 'loan' | 'repayment' | 'split';

function matchPayment(entry: Entry, people: PersonBalance[]) {
  const identifier = entry.paymentKey;
  const saved = identifier && people.find(person => person.paymentKeys.includes(identifier));
  if (saved) return { person: saved, reason: 'Remembered payment match' };
  const byId = identifier?.includes('@') && !identifier.includes(':') && people.find(person => ownsName(person, identifier));
  if (byId) return { person: byId, reason: 'Linked UPI ID' };
  const merchant = entry.merchant;
  if (!merchant) return;
  if (people.filter(person => hasFullName(person, merchant)).length > 1) return;
  const byName = people.find(person => ownsName(person, merchant));
  if (byName) return { person: byName, reason: 'Matching payment name' };
  const previous = people.filter(person => person.entries.some(row =>
    row.shares.length === 1 && row.merchant && keyOf(row.merchant) === keyOf(merchant)));
  if (previous.length === 1 && entry.direction === 'debit') return { person: previous[0], reason: 'Previously shared here' };
}

export function PaymentSuggestions({ entry, people, review, remember, busy }: {
  entry: Entry; people: PersonBalance[]; busy: boolean;
  review: (action: PaymentAction, friend: PersonBalance) => void;
  remember: (change: FriendChange) => void;
}) {
  const { styles, colors, money } = useTheme();
  const [chosen, setChosen] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [query, setQuery] = useState('');
  if (!entry.upi || entry.kind !== 'payment' || entry.review || entry.reversed || entry.status !== 'posted' ||
      entry.splitPaise || !['expense', 'income'].includes(entry.classification)) return null;
  const active = people.filter(item => !item.archived);
  if (!active.length) return null;
  const match = matchPayment(entry, people);
  const friend = chosen ? active.find(item => item.id === chosen) : match?.person.archived ? undefined : match?.person;
  const identifier = entry.paymentKey;
  const saved = identifier && people.find(item => item.paymentKeys.includes(identifier));
  const outgoing = entry.direction === 'debit';
  const outstanding = friend ? (outgoing ? friend.payable : friend.receivable) : 0;
  const canRepay = outstanding >= entry.amountPaise;
  const sharedBefore = !!entry.merchant && friend?.entries.some(row =>
    row.splitPaise && row.merchant && keyOf(row.merchant) === keyOf(entry.merchant ?? ''));
  const actions: PaymentAction[] = [];
  if (canRepay) actions.push('repayment');
  if (outgoing) {
    if (sharedBefore && entry.amountPaise > 1) actions.push('split');
    actions.push('loan');
    if (!sharedBefore && entry.amountPaise > 1) actions.push('split');
  }
  const labels = { loan: 'I lent money', split: 'Split expense', repayment: outgoing ? 'I paid back' : 'Repayment received' };
  function option(label: string, press: () => void, primary = false) {
    return <Pressable key={label} accessibilityRole="button" disabled={busy} onPress={press}
      style={[styles.chip, primary && styles.chipSelected]}>
      <Text style={primary ? styles.buttonText : styles.accent}>{label}</Text>
    </Pressable>;
  }
  if (choosing) return <View style={styles.panel}>
    <TextInput accessibilityLabel="Search friends" placeholder="Search friends" value={query} onChangeText={setQuery}
      style={styles.input} placeholderTextColor={colors.muted} />
    <View style={styles.wrap}>
      {active.filter(item => matchesFriend(item, query)).slice(0, 8).map(item =>
        option(item.name, () => { setChosen(item.id); setChoosing(false); }))}
      {option('Cancel', () => setChoosing(false))}
    </View>
  </View>;
  if (!friend) return <View style={styles.wrap}>{option('Match a friend', () => setChoosing(true))}</View>;
  return <View style={styles.panel}>
    <View style={styles.split}>
      <View style={styles.grow}>
        <Text style={styles.small}>{saved === friend ? 'Remembered payment match' : chosen ? 'Selected friend' : match?.reason}</Text>
        <Text style={styles.rowTitle}>{friend.name}</Text>
      </View>
      {option('Change', () => setChoosing(true))}
    </View>
    {canRepay && <Text style={styles.small}>{outgoing ? 'You owe ' : 'They owe you '}{money(outstanding)}</Text>}
    <Text style={styles.small}>{actions.length ? 'Suggested · ' + labels[actions[0]] + '. Review before saving.' :
      'No outstanding balance covers this repayment.'}</Text>
    <View style={styles.wrap}>
      {actions.map((action, index) => option(labels[action], () => review(action, friend), index === 0))}
      {!!identifier && saved !== friend && option('Remember match', () => Alert.alert('Remember this payment match?',
        'Suggest ' + friend.name + ' for ' + identifier + ' in future.' + (saved ? ' This replaces ' + saved.name + '.' : '') +
        ' Balances will stay unchanged.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Remember', onPress: () => remember({ action: 'remember', owner: friend.id, name: identifier, ids: [entry.id] }) },
        ]))}
    </View>
  </View>;
}
