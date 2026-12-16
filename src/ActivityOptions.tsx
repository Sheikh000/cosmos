import { useState } from 'react';
import { Keyboard, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { defaults, typeLabels, validRange, type Filters } from './activityFilters';
import { dateKey, monthLabel, type Category, type PersonBalance } from './ledger';
import { matchesFriend, ownsId } from './FriendPicker';
import { Icon } from './icons';
import { useTheme } from './theme';

export function ActivityOptions({ filters, people, categories, month, close, apply }: {
  filters: Filters; people: PersonBalance[]; categories: Category[]; month: string; close: () => void; apply: (filters: Filters) => void;
}) {
  const { colors, styles, reduceMotion, hidden } = useTheme();
  const [draft, setDraft] = useState(filters);
  const error = validRange(draft);
  const selected = draft.friendId && people.find(p => ownsId(p, draft.friendId ?? null));
  const matches = draft.person.trim() ? people.filter(p => matchesFriend(p, draft.person)) : [];
  function change(values: Partial<Filters>) {
    setDraft(old => ({ ...old, ...values }));
  }
  function chip(label: string, active: boolean, select: () => void, key = label) {
    return <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: active }}
      style={[styles.chip, active && styles.chipSelected]} onPress={select}>
      <Text style={[styles.small, active && styles.accent]}>{label}</Text>
    </Pressable>;
  }
  function dateButton(field: 'from' | 'to') {
    const label = field === 'from' ? 'From' : 'To';
    return <Pressable accessibilityRole="button" style={[styles.input, styles.grow]} onPress={() => {
      Keyboard.dismiss();
      DateTimePickerAndroid.open({ mode: 'date', value: new Date(draft[field] + 'T12:00:00'),
        onValueChange: (_, date) => change({ [field]: [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
          String(date.getDate()).padStart(2, '0')].join('-') }) });
    }}>
      <Text style={styles.small}>{label}</Text><Text style={styles.buttonText}>{draft[field]}</Text>
    </Pressable>;
  }
  function input(field: 'person' | 'minimum' | 'maximum', label: string) {
    return <TextInput style={[styles.input, field !== 'person' && styles.grow]} value={draft[field]} secureTextEntry={hidden && field !== 'person'}
      accessibilityLabel={label} placeholder={label} placeholderTextColor={colors.muted}
      keyboardType={field === 'person' ? 'default' : 'decimal-pad'} onChangeText={value => change({ [field]: value })} />;
  }
  return <Modal animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={close}>
    <SafeAreaProvider><SafeAreaView style={styles.root}>
      <View style={styles.sheetHeader}>
        <Text accessibilityRole="header" style={styles.heading}>Filter activity</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Cancel filters" onPress={close} style={styles.iconButton}>
          <Icon name="close" size={24} color={colors.text} />
        </Pressable>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetContent}>
        <Text style={styles.rowTitle}>When</Text>
        <View style={styles.wrap}>
          {chip(monthLabel(month), draft.scope === 'month', () => change({ scope: 'month' }))}
          {chip('All months', draft.scope === 'all', () => change({ scope: 'all' }))}
          {chip('Date range', draft.scope === 'range', () => change({
            scope: 'range', from: draft.from || month + '-01', to: draft.to || dateKey(Date.now()),
          }))}
        </View>
        {draft.scope === 'range' && <View style={styles.split}>{dateButton('from')}{dateButton('to')}</View>}
        <Text style={styles.rowTitle}>Transaction type</Text>
        <View style={styles.wrap}>
          {(Object.keys(typeLabels) as Filters['type'][]).map(type =>
            chip(typeLabels[type], draft.type === type, () => change({ type })))}
        </View>
        <Text style={styles.rowTitle}>Full payment amount (₹)</Text>
        <View style={styles.split}>{input('minimum', 'Minimum')}{input('maximum', 'Maximum')}</View>
        <Text style={styles.rowTitle}>Person</Text>
        {draft.friendId ? <Pressable accessibilityRole="button" style={styles.button}
          accessibilityLabel={'Remove friend filter for ' + (selected ? selected.name : 'unavailable friend')} onPress={() => change({ friendId: undefined })}>
          <Text style={styles.buttonText}>{selected ? selected.name : 'Unavailable friend'}</Text>
          <Icon name="close" size={18} color={colors.muted} />
        </Pressable> : <>
          {input('person', 'Payee, sender or split participant')}
          {matches.length > 0 && <>
            <Text style={styles.small}>Choose a friend for an exact match, or keep typing to search by name.</Text>
            <View style={styles.wrap}>{matches.slice(0, 8).map(p => chip(p.name, false, () => {
              Keyboard.dismiss();
              change({ friendId: p.id, person: '' });
            }, p.id))}</View>
          </>}
        </>}
        <Text style={styles.rowTitle}>Category</Text>
        <View style={styles.wrap}>
          {chip('Any category', draft.category === null, () => change({ category: null }))}
          {chip('Uncategorized', draft.category === 0, () => change({ category: 0 }))}
          {categories.map(item => chip(item.name, draft.category === item.id, () => change({ category: item.id }), String(item.id)))}
        </View>
      </ScrollView>
      <View style={styles.formActions}>
        {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
        <View style={styles.split}>
          <Pressable accessibilityRole="button" style={styles.button} onPress={() => setDraft({ ...defaults, query: draft.query })}>
            <Text style={styles.buttonText}>Reset</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={!!error} style={[styles.button, styles.primary, styles.grow, !!error && styles.disabled]}
            onPress={() => apply(draft)}>
            <Text style={[styles.buttonText, styles.primaryText]}>Apply filters</Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView></SafeAreaProvider>
  </Modal>;
}
