import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';
import { TransactionRow } from './TransactionRow';
import { ActivityOptions } from './ActivityOptions';
import { defaults, groupActivity, paymentTime, typeLabels, type Filters } from './activityFilters';
import { dateKey, ledger, monthLabel, type Entry, type Snapshot } from './ledger';
import { Icon } from './icons';
import { MonthPicker } from './MonthPicker';
import { useTheme } from './theme';

const dayFormat = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
interface Props {
  data: Snapshot;
  month: string;
  onMonth: (key: string) => void;
  filters: Filters;
  onChange: (filters: Filters) => void;
  onOpen: (entry: Entry) => void;
  loading: boolean;
  error: string;
  retry: () => void;
}

export function Activity({ data, month, onMonth, filters, onChange, onOpen, loading, error, retry }: Props) {
  const { colors, styles, money, hidden } = useTheme();
  const [options, setOptions] = useState(false);
  const [history, setHistory] = useState<Entry[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const wide = filters.scope !== 'month';
  useEffect(() => {
    if (!wide) { setHistory(undefined); setFailed(false); return; }
    let active = true;
    setFailed(false);
    setHistory(undefined);
    async function load() {
      try {
        const rows = await ledger.allEntries();
        if (active) setHistory(rows);
      } catch {
        if (active) setFailed(true);
      }
    }
    void load();
    return () => { active = false; };
  }, [wide, data, attempt]);

  const categories = useMemo(() => new Map(data.categories.map(item => [item.id, item])), [data.categories]);
  const names = useMemo(() => new Map([[0, 'Uncategorized'] as const,
    ...data.categories.map(item => [item.id, item.name] as const)]), [data.categories]);
  const source = wide ? history : data.entries;
  const sections = useMemo(() => groupActivity(source ?? [], filters, names, data.types, data.people),
    [source, filters, names, data.types, data.people]);
  const count = sections.reduce((sum, section) => sum + section.data.length, 0);
  const quick = ['all', 'spent', 'received'] as const;
  const details = [
    quick.some(key => key === filters.type) ? null : typeLabels[filters.type],
    filters.category === null ? null : names.get(filters.category) ?? 'Unknown category',
    filters.friendId ? data.people.find(p => p.id === filters.friendId || p.aliases.some(a => a.id === filters.friendId))?.name ?? 'Unavailable friend' : filters.person.trim(),
    filters.minimum && (hidden ? 'Minimum set' : 'From ₹' + filters.minimum),
    filters.maximum && (hidden ? 'Maximum set' : 'Up to ₹' + filters.maximum),
  ].filter(Boolean);
  const filtered = wide || !!filters.query || details.length > 0 || filters.type !== 'all';
  const today = dateKey(Date.now());
  const yesterday = dateKey(Date.now() - 86400000);
  const issue = error || (wide && failed ? 'Could not load all months.' : '');
  const pending = loading || (wide && !history);
  const openOptions = () => { Keyboard.dismiss(); setOptions(true); };
  const header = <View style={local.header}>
    {wide ? <View style={styles.split}>
      <Text style={styles.month}>{filters.scope === 'all' ? 'All months' : filters.from + ' – ' + filters.to}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={'Show only ' + monthLabel(month)}
        style={[styles.iconButton, styles.iconLabel]} onPress={() => onChange({ ...filters, scope: 'month' })}>
        <Text style={[styles.small, styles.accent]}>{monthLabel(month)}</Text>
      </Pressable>
    </View> : <MonthPicker month={month} onChange={onMonth} />}
    <View style={[local.search, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      <Icon name="magnify" size={22} color={colors.muted} />
      <TextInput accessibilityLabel="Search activity" placeholder="Payee, tag, amount or reference" placeholderTextColor={colors.muted}
        value={filters.query} onChangeText={query => onChange({ ...filters, query })}
        returnKeyType="search" style={[styles.body, styles.grow, local.input, { color: colors.text }]} />
      {!!filters.query && <Pressable accessibilityRole="button" accessibilityLabel="Clear search" style={styles.iconButton}
        onPress={() => onChange({ ...filters, query: '' })}><Icon name="close" color={colors.muted} size={20} /></Pressable>}
    </View>
    <View style={local.controls}>
      {quick.map(type => <Pressable key={type} accessibilityRole="button" accessibilityState={{ selected: type === filters.type }}
        style={[styles.iconButton, local.quick, type === filters.type && styles.navActive]} onPress={() => onChange({ ...filters, type })}>
        <Text style={[styles.small, type === filters.type && styles.accent]}>{typeLabels[type]}</Text>
      </Pressable>)}
      <Pressable accessibilityRole="button" accessibilityLabel="More filters" onPress={openOptions}
        style={[styles.iconButton, local.quick, styles.iconLabel, !!details.length && styles.navActive]}>
        <Icon name="tune-variant" size={19} color={colors.accent} /><Text style={[styles.small, styles.accent]}>More</Text>
      </Pressable>
    </View>
    {!!filtered && <View style={styles.split}>
      <Text accessibilityLiveRegion="polite" style={[styles.small, styles.grow]}>{[...details, !pending && !issue &&
        count + (count === 1 ? ' result' : ' results')].filter(Boolean).join(' · ')}</Text>
      <Pressable accessibilityRole="button" style={styles.iconButton} onPress={() => onChange(defaults)}>
        <Text style={[styles.small, styles.accent]}>Clear all</Text>
      </Pressable>
    </View>}
    {!wide && !!filters.query && <Pressable accessibilityRole="button" style={styles.button}
      onPress={() => onChange({ ...filters, scope: 'all' })}>
      <Text style={[styles.buttonText, styles.accent]}>Search all months</Text>
    </Pressable>}
  </View>;

  return <View style={styles.grow}>
    <SectionList sections={pending || issue ? [] : sections} keyExtractor={item => String(item.id)}
      stickySectionHeadersEnabled={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      contentContainerStyle={local.list} ListHeaderComponent={header}
      ListEmptyComponent={issue ? <Pressable accessibilityRole="button" style={styles.button}
        onPress={() => error ? retry() : setAttempt(value => value + 1)}>
        <Text style={styles.error}>{issue} Retry</Text>
      </Pressable> : pending ? <ActivityIndicator color={colors.accent} accessibilityLabel="Loading activity" /> :
        <View style={styles.emptyState}>
          <Text style={styles.rowTitle}>{filtered ? 'No matching transactions' : 'No activity this month'}</Text>
          <Text style={styles.small}>{filtered ? 'Try another search or clear the filters.' : 'Choose another month or tap + to record a payment.'}</Text>
        </View>}
      renderSectionHeader={({ section }) => <View style={[styles.split, local.day]}>
        <Text accessibilityRole="header" style={[styles.dayLabel, styles.grow]}>{section.key === today ? 'Today' : section.key === yesterday ?
          'Yesterday' : dayFormat.format(section.data[0].time)}</Text>
        <Text style={[styles.dayLabel, local.amount]}>Spent {money(section.spent)}</Text>
      </View>}
      renderItem={({ item, index, section }) => <TransactionRow item={item} category={categories.get(item.categoryId ?? 0)}
        types={data.types} when={paymentTime(item)} first={!index} last={index === section.data.length - 1} onOpen={onOpen} />} />
    {options && <ActivityOptions people={data.people} filters={filters} month={month} categories={data.categories}
      close={() => setOptions(false)} apply={values => { setOptions(false); onChange(values); }} />}
  </View>;
}

const local = StyleSheet.create({
  list: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 28 },
  header: { gap: 6, paddingBottom: 8 },
  search: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, borderWidth: 1, paddingLeft: 12, gap: 8 },
  input: { minHeight: 50, paddingRight: 8 },
  controls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  quick: { flexGrow: 1, paddingHorizontal: 5, borderRadius: 14, gap: 3 },
  day: { paddingTop: 8, paddingHorizontal: 4 },
  amount: { maxWidth: '42%', textAlign: 'right' },
});
