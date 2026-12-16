import { useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { hasFullName, matchesFriend, namesOf, ownsName, selectedId } from './FriendPicker';
import { Icon } from './icons';
import type { PersonBalance } from './ledger';
import { keyOf } from './spending';
import { useTheme } from './theme';

export interface Participant { friendId?: string; name: string; amount: string }

export function ChoosePeople({ people, participants, onChange, onFocus }: {
  people: PersonBalance[]; participants: Participant[]; onChange: (list: Participant[]) => void; onFocus: () => void;
}) {
  const { styles, colors } = useTheme();
  const [query, setQuery] = useState('');
  const name = query.trim().replace(/\s+/g, ' ');
  const selected = new Set(participants.flatMap(item => {
    const friend = people.find(person => ownsName(person, item.name));
    return friend ? namesOf(friend).map(keyOf) : [keyOf(item.name)];
  }));
  const choices = people.filter(item => !selected.has(keyOf(item.name)) && !item.archived && matchesFriend(item, name));
  const existing = people.find(item => ownsName(item, name));
  const ambiguous = !existing && people.some(item => hasFullName(item, name));
  function add(value: string) {
    if (!value || selected.has(keyOf(value))) return;
    onChange([...participants, { friendId: selectedId(people, value), name: value, amount: '' }]);
    setQuery('');
    Keyboard.dismiss();
  }
  return <>
    <View style={styles.panel}>
      <View style={styles.split}>
        <Text style={styles.rowTitle}>You</Text><Text style={styles.small}>Included</Text>
      </View>
      {participants.map(person => <Pressable key={person.name} accessibilityRole="button"
        accessibilityLabel={'Remove ' + person.name} style={[styles.optionRow, styles.recentDivider]}
        onPress={() => onChange(participants.filter(row => row !== person))}>
        <Icon name="check-circle" color={colors.accent} size={22} />
        <Text style={[styles.rowTitle, styles.grow]}>{person.name}</Text>
        <Icon name="close" color={colors.muted} size={20} />
      </Pressable>)}
    </View>
    <TextInput accessibilityLabel="Search or add a friend" placeholder="Search or add a friend" maxLength={100}
      style={styles.input} placeholderTextColor={colors.muted} value={query} onChangeText={setQuery}
      onFocus={onFocus} onSubmitEditing={() => !ambiguous && !existing?.archived && add(existing?.name ?? name)} />
    {existing?.archived && <Text style={styles.small}>Restore this friend before adding them.</Text>}
    {!!name && selected.has(keyOf(name)) && <Text style={styles.small}>Already included</Text>}
    {ambiguous && <Text style={styles.small}>Choose a profile below.</Text>}
    {!!name && !ambiguous && !existing && !selected.has(keyOf(name)) &&
      <Pressable accessibilityRole="button" style={styles.button} onPress={() => add(name)}>
        <Icon name="plus" size={20} color={colors.accent} />
        <Text style={[styles.rowTitle, styles.accent]}>Create and include {name}</Text>
      </Pressable>}
    {choices.length > 0 && <View style={styles.recentList}>
      {choices.map((person, index) => <Pressable key={person.name} accessibilityRole="button"
        accessibilityLabel={'Include ' + person.name} style={[styles.entryMain, index > 0 && styles.recentDivider]}
        onPress={() => add(person.name)}>
        <Icon name="plus-circle-outline" size={21} color={colors.accent} />
        <Text style={styles.rowTitle}>{person.name}</Text>
      </Pressable>)}
    </View>}
  </>;
}

export function ReviewShares({ equal, setEqual, shares, changeAmount, total, mine, valid, onFocus }: {
  equal: boolean; setEqual: (equal: boolean) => void; shares: Participant[];
  changeAmount: (index: number, value: string) => void; total: number; mine: number; valid: boolean; onFocus: () => void;
}) {
  const { styles, colors, money } = useTheme();
  return <>
    <View style={styles.split}>
      {[true, false].map(mode => <Pressable key={String(mode)} accessibilityRole="button"
        accessibilityState={{ selected: equal === mode }} onPress={() => { Keyboard.dismiss(); setEqual(mode); }}
        style={[styles.chip, styles.grow, equal === mode && styles.chipSelected]}>
        <Text style={[styles.buttonText, equal === mode && styles.accent]}>{mode ? 'Equally' : 'Custom'}</Text>
      </Pressable>)}
    </View>
    <View style={styles.panel}>
      <View style={styles.split}><Text style={styles.rowTitle}>You</Text>
        <Text style={styles.amount}>{valid ? money(mine) : '—'}</Text>
      </View>
      {shares.map((share, index) => <View key={share.name} style={[styles.split, styles.recentDivider, local.share]}>
        <Text style={[styles.body, styles.grow]}>{share.name}</Text>
        {equal ? <Text style={styles.amount}>{money(Math.round(Number(share.amount) * 100))}</Text> :
          <TextInput accessibilityLabel={'Share for ' + share.name + ' in rupees'} value={share.amount} keyboardType="decimal-pad"
            style={[styles.input, local.amount]} placeholder="₹0" placeholderTextColor={colors.muted}
            onFocus={onFocus} selectTextOnFocus onChangeText={value => changeAmount(index, value)} />}
      </View>)}
    </View>
    {!equal && <Text style={styles.small}>Enter each friend’s share. The remaining amount is yours.</Text>}
    <View style={styles.panel} accessibilityLiveRegion="polite">
      <View style={styles.split}><Text style={styles.body}>Total paid</Text><Text style={styles.amount}>{money(total)}</Text></View>
      <View style={styles.split}><Text style={styles.body}>Your expense</Text><Text style={styles.amount}>{valid ? money(mine) : '—'}</Text></View>
      <View style={styles.split}><Text style={styles.rowTitle}>You’ll receive</Text>
        <Text style={[styles.balanceAmount, styles.accent]}>{valid ? money(total - mine) : '—'}</Text>
      </View>
    </View>
  </>;
}

const local = StyleSheet.create({
  share: { paddingTop: 12 },
  amount: { width: '46%', textAlign: 'right' },
});
