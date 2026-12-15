import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Icon } from './icons';
import { formatMoney, type Direction, type Entry, type PersonBalance } from './ledger';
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
  const visible = people.filter(item => {
    if (!keyOf(item.name).includes(keyOf(query))) return false;
    if (filter === 'Owe me') return item.receivable > 0;
    if (filter === 'I owe') return item.payable > 0;
    if (filter === 'Settled') return item.entries.length > 0 && !item.receivable && !item.payable;
    return true;
  });
  return <>
    <View style={styles.panel}>
      <View style={styles.split}>
        <Text style={styles.small}>Outstanding · All time</Text>
        <Pressable accessibilityRole="button" onPress={add} style={[styles.iconButton, styles.iconLabel]}>
          <Icon name="account-plus-outline" color={colors.accent} size={20} />
          <Text style={[styles.buttonText, styles.accent]}>Add friend</Text>
        </Pressable>
      </View>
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
      <View style={styles.recentList}>
        {visible.map((person, index) => {
          const amounts = balances(person);
          return <Pressable key={person.name} accessibilityRole="button" onPress={() => open(person.name)}
            style={({ pressed }) => [styles.entryMain, index > 0 && styles.recentDivider, pressed && styles.pressed]}>
            <View style={[styles.categoryBadge, { backgroundColor: colors.soft }]}>
              <Text style={styles.accent}>{person.name.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase()}</Text>
            </View>
            <View style={styles.grow}>
              <Text style={styles.rowTitle}>{person.name}</Text>
              {!amounts.length && <Text style={styles.small}>{person.entries.length ? 'Settled up' : 'No shared activity'}</Text>}
            </View>
            <View style={local.values}>
              {amounts.map(row => <View key={row.flow} style={local.value}>
                <Text style={styles.small}>{row.label}</Text>
                <Text style={[styles.amount, row.flow === 'credit' && row.value > 0 && styles.accent]}>{formatMoney(Math.abs(row.value))}</Text>
              </View>)}
            </View>
            <Icon name="chevron-right" size={18} color={colors.muted} />
          </Pressable>;
        })}
        {!visible.length && <View style={styles.panel}>
          <Text style={styles.body}>No matches for these filters.</Text>
          <Pressable accessibilityRole="button" style={styles.button} onPress={() => { setFilter('All'); setQuery(''); }}>
            <Text style={styles.buttonText}>Clear filters</Text>
          </Pressable>
        </View>}
      </View>
    </>}
  </>;
}

export function PersonDetails({ person, record, repay, open }: {
  person: PersonBalance; record: RecordMoney; repay: (flow: Direction) => void; open: (entry: Entry) => void;
}) {
  const { styles, colors } = useTheme();
  const amounts = balances(person);
  return <>
    {!amounts.length && <Text style={styles.body}>{person.entries.length ? 'Settled up' : 'No outstanding balance'}</Text>}
    {amounts.map(row => <View key={row.flow} style={styles.panel}>
      <Text style={styles.body}>{row.value < 0 ? row.label : row.flow === 'credit' ? person.name + ' owes you' : 'You owe ' + person.name}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.spendingAmount, row.value > 0 && row.flow === 'credit' && styles.accent]}>
        {formatMoney(Math.abs(row.value))}
      </Text>
      {row.value > 0 && <Pressable accessibilityRole="button" style={[styles.button, styles.primary]} onPress={() => repay(row.flow)}>
        <Icon name={row.flow === 'credit' ? 'arrow-bottom-left' : 'arrow-top-right'} size={20} color={colors.accentText} />
        <Text style={[styles.buttonText, styles.primaryText, local.action]}>{row.flow === 'credit' ? 'Record repayment received' : 'Record what I paid back'}</Text>
      </Pressable>}
    </View>)}
    <MoneyActions record={record} name={person.name} />
    <Text accessibilityRole="header" style={styles.heading}>History</Text>
    <View style={styles.recentList}>
      {!person.entries.length && <Text style={[styles.body, local.empty]}>No shared expenses or payments yet.</Text>}
      {person.entries.map((entry, index) => {
        const share = entry.shares.find(item => keyOf(item.name) === keyOf(person.name));
        const repayment = entry.kind === 'repayment';
        const label = share ? entry.merchant || entry.purpose || 'Shared expense' :
          repayment ? (entry.direction === 'credit' ? 'Repayment received' : 'You paid back') :
            entry.classification === 'lent' ? 'You lent' : 'You owed';
        return <Pressable key={entry.id} accessibilityRole="button" onPress={() => open(entry)}
          style={({ pressed }) => [styles.entryMain, index > 0 && styles.recentDivider, pressed && styles.pressed]}>
          <View style={styles.grow}>
            <Text style={styles.rowTitle}>{label}</Text>
            <Text style={styles.small}>{share ? 'Their share · ' : ''}{day.format(entry.time)}</Text>
            {!!entry.notes && <Text style={styles.small} numberOfLines={1}>{entry.notes}</Text>}
          </View>
          <Text style={styles.amount}>{formatMoney(share?.paise ?? entry.amountPaise)}</Text>
          <Icon name="chevron-right" size={18} color={colors.muted} />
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
