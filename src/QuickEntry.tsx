import { useRef, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { categoryIcon, Icon } from './icons';
import { classifications, dateKey, ledger, moveMonth, type Category, type Classification, type Entry, type EntryDetails } from './ledger';
import { keyOf } from './spending';
import { useTheme } from './theme';

interface Props {
  month: string;
  entries: Entry[];
  categories: Category[];
  friends: string[];
  amount: string;
  merchant: string;
  details: EntryDetails;
  customLabel?: string;
  onAmount: (amount: string) => void;
  onMerchant: (merchant: string) => void;
  onCategory: (id: number | null) => void;
  onType: (type: Classification) => void;
  onPicker: (target: 'category' | 'type') => void;
  onFocus: () => void;
  typeOptions: ReactNode;
}

const labels = {
  expense: 'Paid to', income: 'Received from', lent: 'Lent to', owed: 'Who do you owe?', transfer: 'Account or name',
};

export function QuickEntry({ month, entries, categories, friends, amount, merchant, details, customLabel,
  onAmount, onMerchant, onCategory, onType, onPicker, onFocus, typeOptions }: Props) {
  const { styles, colors, screenReader } = useTheme();
  const payeeInput = useRef<TextInput>(null);
  const [history, setHistory] = useState<Entry[]>([]);
  const current = dateKey(Date.now()).slice(0, 7);
  const { classification: type, categoryId } = details;
  useEffect(() => {
    let active = true;
    const keys = [current, moveMonth(current, -1)].filter(key => key !== month);
    void Promise.all(keys.map(key => ledger.monthEntries(key).catch(() => []))).then(results => {
      if (active) setHistory(results.flat());
    });
    return () => { active = false; };
  }, [current, month]);

  const { names, ranked, matches } = useMemo(() => {
    const counts = new Map<number, number>();
    const names = new Map<string, string>();
    const matches = new Map<string, number>();
    const payments = [...entries, ...history].filter(row => row.classification === type && row.status === 'posted'
      && !row.reversed && !row.review && (row.kind === 'payment' || row.kind === 'obligation')).sort((a, b) => b.time - a.time);
    for (const row of payments) {
      const name = row.merchant?.trim();
      if (name && !names.has(keyOf(name))) names.set(keyOf(name), name);
      if (row.categoryId === null) continue;
      counts.set(row.categoryId, (counts.get(row.categoryId) ?? 0) + 1);
      if (name && !matches.has(keyOf(name))) matches.set(keyOf(name), row.categoryId);
    }
    const ranked = [...categories].sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0));
    return { names: [...names.values()], ranked, matches };
  }, [categories, entries, history, type]);

  const query = keyOf(merchant);
  const people = type === 'lent' || type === 'owed';
  const suggestions = [...new Set(people ? [...names, ...friends] : names)]
    .filter(name => keyOf(name).includes(query) && keyOf(name) !== query).slice(0, 5);
  const suggested = matches.get(query);
  const first = ranked.find(item => item.id === (categoryId ?? suggested));
  const quick = first ? [first, ...ranked.filter(item => item !== first)] : ranked;
  const more = Boolean(customLabel) || (type !== 'expense' && type !== 'income');
  return <>
    <View style={[local.types, { backgroundColor: colors.soft }]}>
      {(['expense', 'income', 'more'] as const).map(item => {
        const selected = item === 'more' ? more : !more && item === type;
        const label = item === 'more' ? (more ? customLabel ?? classifications[type] : 'More') : classifications[item];
        return <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected }}
          onPress={() => item === 'more' ? onPicker('type') : onType(item)}
          style={[local.segment, selected && { backgroundColor: colors.surface }]}>
          <Text style={[styles.buttonText, local.label, selected && styles.accent]}>{label}</Text>
          {item === 'more' && <Icon name="chevron-down" color={colors.muted} size={16} />}
        </Pressable>;
      })}
    </View>
    <View>
      <Text style={[styles.small, local.label]}>Amount (₹)</Text>
      <TextInput autoFocus={!screenReader && !amount} accessibilityLabel="Amount in rupees" keyboardType="decimal-pad" value={amount}
      onChangeText={onAmount} returnKeyType="next" onSubmitEditing={() => payeeInput.current?.focus()} selectTextOnFocus placeholder="0" placeholderTextColor={colors.muted}
      style={[styles.spendingAmount, local.amount]} selectionColor={colors.accent} onFocus={onFocus} />
    </View>
    {typeOptions}
    <View style={styles.field}>
      <Text style={styles.buttonText}>{labels[type]}</Text>
      <TextInput ref={payeeInput} accessibilityLabel={labels[type]} returnKeyType="done" value={merchant} onChangeText={onMerchant} onFocus={onFocus}
        placeholder={people ? 'Person or business' : type === 'expense' ? 'e.g. Corner Café' : 'Name'}
        placeholderTextColor={colors.muted} style={styles.input} />
      {suggestions.length > 0 && <ScrollView horizontal keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRail}>
        {suggestions.map(name => <Pressable key={name} accessibilityRole="button" onPress={() => onMerchant(name)}
          style={[styles.iconLabel, local.name]}>
          <Icon name="history" size={17} color={colors.muted} /><Text style={styles.body}>{name}</Text>
        </Pressable>)}
      </ScrollView>}
    </View>
    <View>
      <View style={styles.split}>
        <Text style={styles.buttonText}>Category</Text>
        <Pressable accessibilityRole="button" style={styles.iconButton} onPress={() => onPicker('category')}>
          <Text style={[styles.small, styles.accent]}>All categories</Text>
        </Pressable>
      </View>
      {first && !categoryId && suggested === first.id &&
        <Text style={styles.small}>Previously used for this payee · {first.name}</Text>}
      <View style={styles.wrap}>
        {quick.slice(0, 3).map(item => <Pressable key={item.id} accessibilityRole="button"
          accessibilityState={{ selected: item.id === categoryId }} onPress={() => onCategory(item.id === categoryId ? null : item.id)}
          style={[styles.chip, local.category, item.id === categoryId && styles.chipSelected]}>
          <Icon name={item.id === categoryId ? 'check' : categoryIcon(item.icon)} size={18} color={colors.accent} />
          <Text style={[styles.small, item.id === categoryId && styles.accent]}>{item.name}</Text>
        </Pressable>)}
        {!quick.length && <Text style={styles.small}>Uncategorized</Text>}
      </View>
    </View>
  </>;
}

const local = StyleSheet.create({
  types: { flexDirection: 'row', borderRadius: 16, padding: 4 },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48, flexDirection: 'row', borderRadius: 12 },
  label: { textAlign: 'center', flexShrink: 1 },
  amount: { textAlign: 'center', minHeight: 60 },
  name: { minHeight: 48, paddingHorizontal: 6 },
  category: { paddingHorizontal: 10, maxWidth: '100%' },
});
