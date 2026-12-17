import { useState } from 'react';
import { Alert, Linking, Pressable, Share, Text, TextInput, View } from 'react-native';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { formatMoney, ledger, type FriendChange, type PersonBalance } from './ledger';
import { ContactControls } from './ContactActions';
import { useTheme } from './theme';

const palette = ['#28675A', '#785185', '#395E92', '#9C4C36', '#796024', '#355D72'];

export function Avatar({ person }: { person: PersonBalance }) {
  const { styles } = useTheme();
  const initials = person.name.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();
  const backgroundColor = palette[parseInt(person.id.slice(0, 4), 16) % palette.length];
  return <View style={[styles.categoryBadge, { backgroundColor, borderRadius: 50 }]}>
    <Text style={[styles.buttonText, { color: '#FFFFFF' }]}>{initials}</Text>
  </View>;
}

function deviceDate(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

export function reminderLabel(person: PersonBalance) {
  if (!person.reminder || !(person.receivable || person.payable)) return '';
  const today = deviceDate(new Date());
  if (today === person.reminder) return 'Repayment due today';
  const date = new Date(person.reminder + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  return (today > person.reminder ? 'Overdue · ' : 'Due ') + date;
}

export function FriendProfile({ person, manage, hasGroups }: { hasGroups: boolean; person: PersonBalance; manage: (change: FriendChange) => void }) {
  const { styles, colors, hidden } = useTheme();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(person.fullName);
  const [nickname, setNickname] = useState(person.nickname);
  const owner = person.id;
  const amount = person.receivable || person.payable;
  const due = reminderLabel(person);
  const message = 'Hi ' + (person.nickname || person.fullName) + '! ' +
    (amount ? (person.receivable ? 'You still need to pay me ' : 'I still need to pay you ') + formatMoney(amount) + '.' : 'We’re settled up.') +
    (due ? ' Repayment date ' + person.reminder + '.' : '') + (hasGroups ? ' This excludes group balances.' : '');
  function share() {
    Alert.alert('Share balance', message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'More apps', onPress: () => { void Share.share({ message }).catch(() => Alert.alert('Could not open sharing')); } },
      { text: 'WhatsApp', onPress: () => {
        void Linking.openURL('whatsapp://send?text=' + encodeURIComponent(message))
          .catch(() => Alert.alert('WhatsApp unavailable', 'Try More apps to choose another app.'));
      } },
    ]);
  }
  function setDate() {
    const today = new Date();
    DateTimePickerAndroid.open({
      mode: 'date', minimumDate: today,
      value: person.reminder > deviceDate(today) ? new Date(person.reminder + 'T12:00:00') : today,
      onValueChange: (_event, date) => {
        if (date) manage({ action: 'reminder', owner, reminder: deviceDate(date) });
      },
    });
  }
  function action(label: string, onPress: () => void) {
    return <Pressable accessibilityRole="button" style={styles.chip} onPress={onPress}>
      <Text style={styles.accent}>{label}</Text>
    </Pressable>;
  }
  if (editing) return <View style={styles.panel}>
    <Text style={styles.rowTitle}>Friend’s name</Text>
    <TextInput editable={!person.contactNumber} accessibilityLabel="Friend’s name" style={styles.input} value={name} maxLength={100} onChangeText={setName} />
    <Text style={styles.small}>{person.contactNumber ? 'Unlink the contact to rename this friend manually.' : 'A nickname helps distinguish friends with the same name.'}</Text>
    <Text style={styles.rowTitle}>Nickname</Text>
    <TextInput accessibilityLabel="Nickname" style={styles.input} value={nickname} maxLength={50} onChangeText={setNickname} />
    <View style={styles.wrap}>
      {action('Cancel', () => { setEditing(false); setName(person.fullName); setNickname(person.nickname); })}
      {action('Save profile', () => manage({ action: 'profile', owner, name, nickname }))}
      {action(person.archived ? 'Restore friend' : 'Archive friend', () =>
        Alert.alert(person.archived ? 'Restore friend?' : 'Archive friend?',
          'History and balances will be kept. Archived friends are listed under Archived.',
          [{ text: 'Cancel', style: 'cancel' }, { text: 'Confirm', onPress: () => manage({ action: person.archived ? 'restore' : 'archive', owner }) }]))}
    </View>
  </View>;
  return <>
    <View style={styles.split}>
      <Avatar person={person} />
      <Text style={[styles.rowTitle, styles.grow]}>{person.name}{person.nickname && person.name === person.fullName ? ' · ' + person.nickname : ''}{person.archived ? ' · Archived' : ''}</Text>
      {action('Edit profile', () => { setName(person.fullName); setNickname(person.nickname); setEditing(true); })}
    </View>
    <ContactControls person={person} />
    {!!due && <Text style={[styles.buttonText, { color: colors.warning }]}>{due}</Text>}
    <View style={styles.wrap}>
      {!hidden && action('Share balance', share)}
      {!!amount && action(due ? 'Change reminder' : 'Set reminder', setDate)}
      {!!person.reminder && action('Clear reminder', () => manage({ action: 'reminder', owner, reminder: '' }))}
      {!!due && action('Add to calendar', () => {
        void ledger.calendarReminder(person.reminder, 'Check repayment with ' + person.name)
          .catch(() => Alert.alert('No calendar available', 'Your reminder is still saved in Cosmos.'));
      })}
    </View>
  </>;
}
