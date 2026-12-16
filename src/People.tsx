import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SearchSheet } from './SearchSheet';
import { FriendManager } from './FriendManager';
import { Avatar, FriendProfile, reminderLabel } from './FriendProfile';
import { matchesFriend, ownsId } from './FriendPicker';
import { Icon } from './icons';
import { type Direction, type ExpenseGroup, type FriendChange, type Entry, type PersonBalance } from './ledger';
import { friendGroups } from './groupMath';
import { keyOf } from './spending';
import { useTheme } from './theme';

type RecordMoney = (type: 'lent' | 'owed', name?: string) => void;
const filters = ['All', 'Owe me', 'I owe', 'Settled', 'Archived'] as const;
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

export function People({ people, groups, receive, pay, open, add, record }: {
  groups: ExpenseGroup[];
  people: PersonBalance[]; receive: number; pay: number;
  open: (id: string) => void; add: () => void; record: RecordMoney;
}) {
  const { styles, colors, money } = useTheme();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<typeof filters[number]>('All');
  const [showSettled, setShowSettled] = useState(false);
  const [allFriends, setAllFriends] = useState(false);
  const [byAmount, setByAmount] = useState(true);
  const shared = new Map(people.map(p => [p.id, friendGroups(groups, p)]));
  const hasGroupDebt = (p: PersonBalance) => shared.get(p.id)?.some(row => row.receive || row.pay);
  const settled = people.filter(item => !item.archived && !hasGroupDebt(item) && item.entries.length && !item.receivable && !item.payable).length;
  const archivedCount = people.filter(item => item.archived).length;
  const visible = people.filter(item => {
    if (!matchesFriend(item, query)) return false;
    if (filter === 'Archived') return item.archived;
    if (item.archived) return false;
    if (filter === 'Owe me') return item.receivable > 0 || shared.get(item.id)?.some(row => row.receive);
    if (filter === 'I owe') return item.payable > 0 || shared.get(item.id)?.some(row => row.pay);
    if (filter === 'Settled') return !hasGroupDebt(item) && item.entries.length > 0 && !item.receivable && !item.payable;
    return showSettled || hasGroupDebt(item) || !!query || !item.entries.length || !!item.receivable || !!item.payable;
  }).sort((a, b) => byAmount ? b.receivable + b.payable - a.receivable - a.payable :
    (b.entries[0]?.time ?? 0) - (a.entries[0]?.time ?? 0));
  return <>
    <View style={styles.panel}>
      <View style={styles.split}>
        <Text style={styles.small}>Direct balances · All time</Text>
        <Pressable accessibilityRole="button" onPress={add} style={[styles.iconButton, styles.iconLabel]}>
          <Icon name="account-plus-outline" color={colors.accent} size={20} />
          <Text style={[styles.buttonText, styles.accent]}>Add friend</Text>
        </Pressable>
      </View>
      <Text style={[styles.balanceAmount, { color: receive < pay ? colors.warning : colors.accent }]}>
        {receive === pay ? 'Net balance ' + money(0) : (receive > pay ? 'You are owed ' : 'You owe ') + money(Math.abs(receive - pay))}
      </Text>
      <View style={styles.split}>
        <View style={styles.grow}>
          <Text style={styles.small}>To receive</Text>
          <Text style={[styles.balanceAmount, styles.accent]} numberOfLines={1} adjustsFontSizeToFit>{money(receive)}</Text>
        </View>
        <View style={[styles.grow, local.rightColumn, { borderColor: colors.line }]}>
          <Text style={styles.small}>To pay</Text>
          <Text style={styles.balanceAmount} numberOfLines={1} adjustsFontSizeToFit>{money(pay)}</Text>
        </View>
      </View>
    </View>
    {!!archivedCount && <Text style={styles.small}>Totals include archived friends ({archivedCount}).</Text>}
    <MoneyActions record={record} />
    {people.length === 0 ? <View style={styles.emptyState}>
      <Text style={styles.rowTitle}>No friends yet</Text>
      <Text style={styles.body}>Tap Add friend to start tracking a balance.</Text>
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
        {visible.slice(0, 20).map((person, index) => {
          const amounts = balances(person);
          return <Pressable key={person.id} accessibilityRole="button" onPress={() => open(person.id)}
            style={({ pressed }) => [styles.entryMain, index > 0 && styles.recentDivider, pressed && styles.pressed]}>
            <Avatar person={person} />
            <View style={styles.grow}>
              <Text style={styles.rowTitle}>{person.name}{person.nickname && person.name === person.fullName ? ' · ' + person.nickname : ''}</Text>
              {!!reminderLabel(person) && <Text style={[styles.small, { color: colors.warning }]}>{reminderLabel(person)}</Text>}
              {!!amounts.length && person.entries[0] && <Text numberOfLines={1} style={styles.small}>
                {person.entries[0].purpose || (person.entries[0].kind === 'repayment' ? 'Repayment' : person.entries[0].splitPaise ? 'Shared bill' : 'Loan')} · {day.format(person.entries[0].time)}
              </Text>}
              {shared.get(person.id)?.filter(row => row.receive || row.pay).map(row => <Text key={row.group.id} style={styles.small}>
                {[row.group.name, row.receive && 'Owes you ' + money(row.receive), row.pay && 'You owe ' + money(row.pay)].filter(Boolean).join(' · ')}
              </Text>)}
              {!amounts.length && !hasGroupDebt(person) && <Text style={styles.small}>{person.entries.length || shared.get(person.id)?.length ? 'Settled up' : 'No shared activity'}</Text>}
            </View>
            <View style={local.values}>
              {amounts.map(row => <View key={row.flow} style={local.value}>
                <Text style={styles.small}>{row.label}</Text>
                <Text style={[styles.amount, { color: row.flow === 'credit' ? colors.accent : colors.warning }]}>{money(Math.abs(row.value))}</Text>
              </View>)}
            </View>
            <Icon name="chevron-right" size={18} color={colors.muted} />
          </Pressable>;
        })}
        {visible.length > 20 && <Pressable accessibilityRole="button" style={styles.button} onPress={() => setAllFriends(true)}>
          <Text style={styles.accent}>View all ({visible.length})</Text>
        </Pressable>}
        {allFriends && <SearchSheet items={visible} title="Friends" matches={matchesFriend}
          detail={p => [p.receivable && 'Owes you ' + money(p.receivable), p.payable && 'You owe ' + money(p.payable),
            hasGroupDebt(p) && 'Group balances'].filter(Boolean).join(' · ') || p.nickname}
          close={() => setAllFriends(false)} select={p => { setAllFriends(false); open(p.id); }} />}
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

const historyFilters = ['All', 'Loans', 'Expenses', 'Repayments'] as const;

function timeline(person: PersonBalance) {
  // Native history is newest first, including the transaction ID tie-breaker.
  let running = person.receivable - person.payable;
  return person.entries.map(entry => {
    const share = entry.shares.reduce((sum, item) => sum + (ownsId(person, item.friendId) ? item.paise : 0), 0);
    const repayment = entry.kind === 'repayment';
    const type = share ? 'Expenses' : repayment ? 'Repayments' : 'Loans';
    const label = share ? entry.merchant || entry.purpose || 'Shared expense' :
      repayment ? (entry.direction === 'credit' ? 'Repayment received' : 'You paid back') :
        entry.classification === 'lent' ? 'You lent' : 'You owed';
    const positive = share > 0 || (repayment ? entry.direction === 'debit' : entry.classification === 'lent');
    const delta = (positive ? 1 : -1) * (share || entry.amountPaise);
    const balance = running;
    running -= delta;
    return { entry, type, label, delta, balance };
  });
}

export function PersonDetails({ person, people, groups, openGroup, manage, record, repay, open }: {
  groups: ExpenseGroup[]; openGroup: (id: string) => void;
  people: PersonBalance[]; manage: (change: FriendChange) => void;
  person: PersonBalance; record: RecordMoney; repay: (flow: Direction) => void; open: (entry: Entry) => void;
}) {
  const { styles, colors, money } = useTheme();
  const amounts = balances(person);
  const shared = friendGroups(groups, person);
  const [mode, setMode] = useState<'accounts' | 'select' | 'move' | null>(null);
  const [ids, setIds] = useState<number[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<typeof historyFilters[number]>('All');
  const rows = timeline(person).filter(({ entry, type, label, delta }) =>
    (filter === 'All' || filter === type) &&
    [label, entry.notes, entry.purpose, entry.merchant, entry.tags, entry.reference, day.format(entry.time),
      String(Math.abs(delta) / 100), money(Math.abs(delta))].some(value => value && keyOf(value).includes(keyOf(query))));
  if (mode === 'accounts' || mode === 'move') return <FriendManager person={person} people={people}
    ids={mode === 'move' ? ids : null} manage={manage} cancel={() => setMode(null)} />;
  return <>
    {!mode && <FriendProfile person={person} manage={manage} hasGroups={shared.length > 0} />}
    {!mode && shared.map(({ group, receive, pay }) => <Pressable accessibilityRole="button" key={group.id}
      style={styles.optionRow} onPress={() => openGroup(group.id)}>
      <View style={styles.grow}><Text style={styles.rowTitle}>{group.name}</Text>
        <Text style={styles.small}>{[receive && 'Owes you ' + money(receive), pay && 'You owe ' + money(pay)].filter(Boolean).join(' · ') || 'Settled with you'}</Text>
      </View><Icon name="chevron-right" size={20} color={colors.accent} />
    </Pressable>)}
    {!!shared.length && <Text style={styles.heading}>Direct balance</Text>}
    {!amounts.length && <Text style={styles.body}>{person.entries.length ? 'Settled up' : 'No outstanding balance'}</Text>}
    {amounts.map(row => <View key={row.flow} style={styles.panel}>
      <Text style={styles.body}>{row.value < 0 ? row.label : row.flow === 'credit' ? person.name + ' owes you' : 'You owe ' + person.name}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.spendingAmount, row.value > 0 && row.flow === 'credit' && styles.accent]}>
        {money(Math.abs(row.value))}
      </Text>
      {row.value > 0 && <Pressable accessibilityRole="button" style={[styles.button, styles.primary]} onPress={() => repay(row.flow)}>
        <Icon name={row.flow === 'credit' ? 'arrow-bottom-left' : 'arrow-top-right'} size={20} color={colors.accentText} />
        <Text style={[styles.buttonText, styles.primaryText, local.action]}>Settle up</Text>
      </Pressable>}
    </View>)}
    {!!person.grossReceive && !!person.grossPay && <Text style={styles.small}>
      Before offsetting · To receive {money(person.grossReceive)} · To pay {money(person.grossPay)}
    </Text>}
    {!person.archived && <MoneyActions record={record} name={person.name} />}
    <Pressable accessibilityRole="button" style={styles.button} onPress={() => setMode('accounts')}>
      <Text style={styles.buttonText}>Linked accounts ({person.aliases.length + person.paymentKeys.length}) · Merge friends</Text>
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
    {!!person.entries.length && <>
      <TextInput accessibilityLabel="Search history" placeholder="Search history" placeholderTextColor={colors.muted}
        style={styles.input} value={query} onChangeText={setQuery} />
      <View style={styles.wrap}>
        {historyFilters.map(label => <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: filter === label }}
          style={[styles.chip, filter === label && styles.chipSelected]} onPress={() => setFilter(label)}>
          <Text style={filter === label ? styles.accent : styles.small}>{label}</Text>
        </Pressable>)}
      </View>
    </>}
    <View style={styles.recentList}>
      {!rows.length && <Text style={[styles.body, local.empty]}>{person.entries.length ? 'No matching transactions' : 'No shared expenses or payments yet.'}</Text>}
      {rows.map(({ entry, type, label, balance, delta }, index) => {
        const selected = ids.includes(entry.id);
        return <Pressable key={entry.id} accessibilityRole={mode ? 'checkbox' : 'button'} accessibilityState={mode ? { checked: selected } : {}}
          onPress={() => mode ? setIds(selected ? ids.filter(id => id !== entry.id) : [...ids, entry.id]) : open(entry)}
          style={({ pressed }) => [styles.entryMain, index > 0 && styles.recentDivider, pressed && styles.pressed]}>
          <View style={styles.grow}>
            <Text style={styles.rowTitle}>{label}</Text>
            <Text style={styles.small}>{type === 'Expenses' ? 'Their share · ' : ''}{day.format(entry.time)}</Text>
            {!!entry.notes && <Text style={styles.small} numberOfLines={1}>{entry.notes}</Text>}
          </View>
          <View style={local.values}>
            <Text style={[styles.amount, { color: delta > 0 ? colors.accent : colors.warning }]}>
              {delta > 0 ? '+' : '−'}{money(Math.abs(delta))}
            </Text>
            <Text style={styles.small}>{balance === 0 ? 'Settled' :
              (balance > 0 ? 'Owes you ' : 'You owe ') + money(Math.abs(balance))}</Text>
          </View>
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
