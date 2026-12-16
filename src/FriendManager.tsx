import { useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { formatMoney, type FriendChange, type PersonBalance } from './ledger';
import { useTheme } from './theme';
import { matchesFriend } from './FriendPicker';

export function FriendManager({ person, people, ids, manage, cancel }: {
  person: PersonBalance; people: PersonBalance[]; ids: number[] | null;
  manage: (change: FriendChange) => void; cancel: () => void;
}) {
  const { styles, colors } = useTheme();
  const [query, setQuery] = useState('');
  const owner = person.id;
  const choices = people.filter(item => item !== person && !item.archived && matchesFriend(item, query));
  function confirm(title: string, message: string, change: FriendChange) {
    Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: 'Confirm', onPress: () => manage(change) }]);
  }
  return <View style={styles.panel}>
    <View style={styles.split}>
      <Text style={styles.rowTitle}>{ids ? 'Move to friend' : 'Linked accounts'}</Text>
      <Pressable accessibilityRole="button" onPress={cancel} style={styles.iconButton}><Text style={styles.accent}>Cancel</Text></Pressable>
    </View>
    {!ids && <>
      <Text style={styles.small}>Link a payment name or UPI ID. Matching loans and debts count toward {person.name}’s balance.</Text>
      {person.paymentKeys.map(identifier => <View key={identifier} style={styles.split}>
        <Text style={[styles.body, styles.grow]}>UPI suggestion · {identifier}</Text>
        <Pressable accessibilityRole="button" style={styles.iconButton}
          onPress={() => confirm('Forget payment match?', 'Existing payments will stay unchanged.',
            { owner, action: 'forget', name: identifier })}><Text style={styles.accent}>Forget</Text></Pressable>
      </View>)}
      {person.aliases.map(alias => <View key={alias.id} style={styles.split}>
        <Text style={[styles.body, styles.grow]}>{alias.name}</Text>
        {alias.direct && <Pressable accessibilityRole="button" style={styles.iconButton}
          onPress={() => confirm('Unlink ' + alias.name + '?', 'This restores a separate profile with its original history and linked accounts. Check any repayments recorded after merging.',
            { owner, action: 'unlink', target: alias.id })}><Text style={styles.accent}>Unlink</Text></Pressable>}
      </View>)}
    </>}
    <TextInput style={styles.input} placeholderTextColor={colors.muted} maxLength={100} value={query}
      accessibilityLabel="Search friends or payment names" placeholder={ids ? 'Search friends' : 'Payment name or UPI ID'} onChangeText={setQuery} />
    {!ids && !!query.trim() && <Pressable accessibilityRole="button" style={styles.button}
      onPress={() => manage({ owner, action: 'link', name: query.trim() })}>
      <Text style={styles.buttonText}>Link account</Text>
    </Pressable>}
    {!ids && <Text style={styles.rowTitle}>Merge another friend into {person.name}</Text>}
    {!choices.length && <Text style={styles.small}>No other matching friends</Text>}
    {choices.map(item => {
      const net = person.receivable - person.payable + item.receivable - item.payable;
      return <Pressable accessibilityRole="button" key={item.id} style={styles.optionRow}
        onPress={() => ids ? confirm('Move to ' + item.name + '?', 'Move ' + ids.length + ' selected transactions or shares from ' + person.name + '. Original payment amounts stay the same.',
          { action: 'move', owner, target: item.id, ids }) :
          confirm('Merge ' + item.name + ' into ' + person.name + '?',
            item.entries.length + ' transactions will be linked. ' + (net > 0 ? 'They will owe you ' : net < 0 ? 'You will owe ' : 'Settled · ') +
            formatMoney(Math.abs(net)) + '. You can undo this in Linked accounts.',
            { action: 'merge', owner, target: item.id })}>
        <Text style={[styles.body, styles.grow]}>{item.name}</Text>
        <Text style={styles.accent}>{ids ? 'Move' : 'Merge'}</Text>
      </Pressable>;
    })}
  </View>;
}
