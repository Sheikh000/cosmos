import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { FriendManager } from './FriendManager';
import { namesOf, ownsName } from './FriendPicker';
import { Icon } from './icons';
import { formatMoney, type Direction, type FriendChange, type Entry, type PersonBalance } from './ledger';
import { keyOf } from './spending';
import { useTheme } from './theme';

type RecordMoney = (type: 'lent' | 'owed', name?: string) => void;
const filters = ['All', 'Owe me', 'I owe', 'Settled'] as const;
const day = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });

function MoneyActions({ record, name }: { record: RecordMoney; name?: string }) {
  const { styles, colors } = useTheme();
  return <View style={styles.split}>
    {(['lent', 'owed'] as const).map(type => <Pressable key={type} accessibilityRole="button"
      onPress={() => record(type, name)} style={({ pressed }) => [styles.button, styles.grow, pressed && styles.pressed]}>
      <Icon name="plus" size={18} color={colors.accent} />
      <Text style={[styles.buttonText, local.action]}>{type === 'lent' ? 'I lent money' : 'I owe money'}</Text>
    </Pressable>)}
  </View>;
}

function balances(person: PersonBalance) {
  return [
    { flow: 'credit' as const, value: person.receivable, label: person.receivable < 0 ? 'They overpaid' : 'Owes you' },
    { flow: 'debit' as const, value: person.payable, label: person.payable < 0 ? 'You overpaid' : 'You owe' },
  ].filter(row => row.value !== 0);
}

export function People({ people, receive, pay, open, add, record }: {
  people: PersonBalance[]; receive: number; pay: number;
  open: (name: string) => void; add: () => void; record: RecordMoney;
}) {
  const { styles, colors } = useTheme();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<typeof filters[number]>('All');
  const [showSettled, setShowSettled] = useState(false);
  const [byAmount, setByAmount] = useState(true);
  const settled = people.filter(item => item.entries.length && !item.receivable && !item.payable).length;
  const visible = people.filter(item => {
    if (!namesOf(item).some(name => keyOf(name).includes(keyOf(query)))) return false;
    if (filter === 'Owe me') return item.receivable > 0;
    if (filter === 'I owe') return item.payable > 0;
    if (filter === 'Settled') return item.entries.length > 0 && !item.receivable && !item.payable;
    return showSettled || !!query || !item.entries.length || !!item.receivable || !!item.payable;
  }).sort((a, b) => byAmount ? b.receivable + b.payable - a.receivable - a.payable :
    (b.entries[0]?.time ?? 0) - (a.entries[0]?.time ?? 0));
  return <>
    <View style={styles.panel}>
      <View style={styles.split}>
        <Text style={styles.small}>Outstanding · All time</Text>
        <Pressable accessibilityRole="button" onPress={add} style={[styles.iconButton, styles.iconLabel]}>
          <Icon name="account-plus-outline" color={colors.accent} size={20} />
          <Text style={[styles.buttonText, styles.accent]}>Add friend</Text>
        </Pressable>
      </View>
      <Text style={[styles.balanceAmount, { color: receive < pay ? colors.warning : colors.accent }]}>
        {receive === pay ? 'Net balance ₹0' : (receive > pay ? 'You are owed ' : 'You owe ') + formatMoney(Math.abs(receive - pay))}
      </Text>
      <View style={styles.split}>
        <View style={styles.grow}>
          <Text style={styles.small}>To receive</Text>
          <Text style={[styles.balanceAmount, styles.accent]} numberOfLines={1} adjustsFontSizeToFit>{formatMoney(receive)}</Text>
        </View>
        <View style={[styles.grow, local.rightColumn, { borderColor: colors.line }]}>
          <Text style={styles.small}>To pay</Text>
          <Text style={styles.balanceAmount} numberOfLines={1} adjustsFontSizeToFit>{formatMoney(pay)}</Text>
        </View>
      </View>
    </View>
    <MoneyActions record={record} />
    {people.length === 0 ? <View style={styles.emptyState}>
      <Text style={styles.rowTitle}>No friends yet</Text>
      <Text style={styles.body}>Add a friend above or split a payment to start tracking shared expenses.</Text>
    </View> : <>
      <View style={[local.search, { backgroundColor: colors.surface }]}>
        <Icon name="magnify" size={21} color={colors.muted} />
        <TextInput placeholder="Search people" accessibilityLabel="Search people" placeholderTextColor={colors.muted}
          value={query} onChangeText={setQuery} style={[styles.grow, styles.body, local.input, { color: colors.text }]} />
        {!!query && <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setQuery('')}
          style={styles.iconButton}><Icon name="close" size={20} color={colors.muted} /></Pressable>}
      </View>
      <View style={local.filters}>
        {filters.map(label => <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: filter === label }}
          onPress={() => setFilter(label)} style={[local.filter, styles.iconButton, filter === label && styles.navActive]}>
          <Text style={[styles.small, filter === label && styles.accent]}>{label}</Text>
        </Pressable>)}
      </View>
      <View style={styles.split}>
        <Pressable accessibilityRole="button" style={styles.iconButton} onPress={() => setByAmount(!byAmount)}>
          <Text style={styles.accent}>{byAmount ? 'Largest balance ▾' : 'Most recent ▾'}</Text>
        </Pressable>
        {filter === 'All' && !query && settled > 0 && <Pressable accessibilityRole="button" style={styles.iconButton} onPress={() => setShowSettled(!showSettled)}>
          <Text style={styles.accent}>{showSettled ? 'Hide' : 'Show'} settled ({settled})</Text>
        </Pressable>}
      </View>
      <View style={styles.recentList}>
        {visible.map((person, index) => {
          const amounts = balances(person);
          return <Pressable key={person.id} accessibilityRole="button" onPress={() => open(person.name)}
            style={({ pressed }) => [styles.entryMain, index > 0 && styles.recentDivider, pressed && styles.pressed]}>
            <View style={[styles.categoryBadge, { backgroundColor: colors.soft }]}>
              <Text style={styles.accent}>{person.name.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase()}</Text>
            </View>
            <View style={styles.grow}>
              <Text style={styles.rowTitle}>{person.name}</Text>
              {!!amounts.length && person.entries[0] && <Text numberOfLines={1} style={styles.small}>
                {person.entries[0].purpose || (person.entries[0].kind === 'repayment' ? 'Repayment' : person.entries[0].splitPaise ? 'Shared bill' : 'Loan')} · {day.format(person.entries[0].time)}
              </Text>}
              {!amounts.length && <Text style={styles.small}>{person.entries.length ? 'Settled up' : 'No shared activity'}</Text>}
            </View>
            <View style={local.values}>
              {amounts.map(row => <View key={row.flow} style={local.value}>
                <Text style={styles.small}>{row.label}</Text>
                <Text style={[styles.amount, { color: row.flow === 'credit' ? colors.accent : colors.warning }]}>{formatMoney(Math.abs(row.value))}</Text>
              </View>)}
            </View>
            <Icon name="chevron-right" size={18} color={colors.muted} />
          </Pressable>;
        })}
        {!visible.length && filter === 'All' && !query && settled > 0 ? <Text style={styles.body}>All settled up</Text> : !visible.length && <View style={styles.panel}>
          <Text style={styles.body}>No matches for these filters.</Text>
          <Pressable accessibilityRole="button" style={styles.button} onPress={() => { setFilter('All'); setQuery(''); }}>
            <Text style={styles.buttonText}>Clear filters</Text>
          </Pressable>
        </View>}
      </View>
    </>}
  </>;
}

export function PersonDetails({ person, people, manage, record, repay, open }: {
  people: PersonBalance[]; manage: (change: FriendChange) => void;
  person: PersonBalance; record: RecordMoney; repay: (flow: Direction) => void; open: (entry: Entry) => void;
}) {
  const { styles, colors } = useTheme();
  const amounts = balances(person);
  const [mode, setMode] = useState<'accounts' | 'select' | 'move' | null>(null);
  const [ids, setIds] = useState<number[]>([]);
  if (mode === 'accounts' || mode === 'move') return <FriendManager person={person} people={people}
    ids={mode === 'move' ? ids : null} manage={manage} cancel={() => setMode(null)} />;
  return <>
    {!amounts.length && <Text style={styles.body}>{person.entries.length ? 'Settled up' : 'No outstanding balance'}</Text>}
    {amounts.map(row => <View key={row.flow} style={styles.panel}>
      <Text style={styles.body}>{row.value < 0 ? row.label : row.flow === 'credit' ? person.name + ' owes you' : 'You owe ' + person.name}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.spendingAmount, row.value > 0 && row.flow === 'credit' && styles.accent]}>
        {formatMoney(Math.abs(row.value))}
      </Text>
      {row.value > 0 && <Pressable accessibilityRole="button" style={[styles.button, styles.primary]} onPress={() => repay(row.flow)}>
        <Icon name={row.flow === 'credit' ? 'arrow-bottom-left' : 'arrow-top-right'} size={20} color={colors.accentText} />
        <Text style={[styles.buttonText, styles.primaryText, local.action]}>Settle up</Text>
      </Pressable>}
    </View>)}
    {!!person.grossReceive && !!person.grossPay && <Text style={styles.small}>
      Before offsetting · To receive {formatMoney(person.grossReceive)} · To pay {formatMoney(person.grossPay)}
    </Text>}
    <MoneyActions record={record} name={person.name} />
    <Pressable accessibilityRole="button" style={styles.button} onPress={() => setMode('accounts')}>
      <Text style={styles.buttonText}>Linked accounts ({person.aliases.length}) · Merge friends</Text>
    </Pressable>
    {!!person.entries.length && <View style={styles.split}>
      <Pressable accessibilityRole="button" style={styles.iconButton} onPress={() => { setIds([]); setMode(mode ? null : 'select'); }}>
        <Text style={styles.accent}>{mode ? 'Cancel' : 'Move transactions'}</Text>
      </Pressable>
      {mode === 'select' && !!ids.length && <Pressable accessibilityRole="button" style={styles.button} onPress={() => setMode('move')}>
        <Text style={styles.buttonText}>Move ({ids.length})</Text>
      </Pressable>}
    </View>}
    <Text accessibilityRole="header" style={styles.heading}>History</Text>
    <View style={styles.recentList}>
      {!person.entries.length && <Text style={[styles.body, local.empty]}>No shared expenses or payments yet.</Text>}
      {person.entries.map((entry, index) => {
        const share = entry.shares.reduce((sum, item) => sum + (ownsName(person, item.name) ? item.paise : 0), 0);
        const selected = ids.includes(entry.id);
        const repayment = entry.kind === 'repayment';
        const label = share ? entry.merchant || entry.purpose || 'Shared expense' :
          repayment ? (entry.direction === 'credit' ? 'Repayment received' : 'You paid back') :
            entry.classification === 'lent' ? 'You lent' : 'You owed';
        return <Pressable key={entry.id} accessibilityRole={mode ? 'checkbox' : 'button'} accessibilityState={mode ? { checked: selected } : {}}
          onPress={() => mode ? setIds(selected ? ids.filter(id => id !== entry.id) : [...ids, entry.id]) : open(entry)}
          style={({ pressed }) => [styles.entryMain, index > 0 && styles.recentDivider, pressed && styles.pressed]}>
          <View style={styles.grow}>
            <Text style={styles.rowTitle}>{label}</Text>
            <Text style={styles.small}>{share ? 'Their share · ' : ''}{day.format(entry.time)}</Text>
            {!!entry.notes && <Text style={styles.small} numberOfLines={1}>{entry.notes}</Text>}
          </View>
          <Text style={styles.amount}>{formatMoney(share || entry.amountPaise)}</Text>
          <Icon name={mode ? selected ? 'check-circle' : 'circle-outline' : 'chevron-right'} size={18} color={selected ? colors.accent : colors.muted} />
        </Pressable>;
      })}
    </View>
  </>;
}

const local = StyleSheet.create({
  action: { flexShrink: 1, textAlign: 'center' },
  rightColumn: { borderLeftWidth: StyleSheet.hairlineWidth, paddingLeft: 16 },
  search: { flexDirection: 'row', alignItems: 'center', paddingLeft: 14, gap: 10, borderRadius: 14 },
  input: { minHeight: 50 },
  filter: { flexGrow: 1, paddingHorizontal: 6 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  values: { maxWidth: '43%', gap: 6 },
  value: { alignItems: 'flex-end' },
  empty: { padding: 16 },
});
