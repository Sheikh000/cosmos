import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import BottomSheet, { BottomSheetBackdrop, BottomSheetScrollView, BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { matchesFriend } from './FriendPicker';
import { Avatar } from './FriendProfile';
import { Icon, type IconName } from './icons';
import type { Classification, ExpenseGroup, PersonBalance } from './ledger';
import { useTheme } from './theme';

export type AddAction = Classification | 'split' | 'paste';
const options: [AddAction | 'settle', string, IconName][] = [
  ['expense', 'Expense', 'arrow-top-right'], ['income', 'Income', 'arrow-bottom-left'],
  ['lent', 'I lent money', 'hand-coin-outline'], ['owed', 'I owe money', 'account-clock-outline'],
  ['split', 'Split bill', 'account-multiple-outline'], ['settle', 'Settle up', 'cash-check'],
  ['transfer', 'Transfer', 'swap-horizontal'], ['paste', 'Paste SMS', 'clipboard-text-outline'],
];

export function AddMenu({ close, choose, people, repay, groups, openGroup }: {
  groups: ExpenseGroup[]; openGroup: (id: string) => void;
  close: () => void; choose: (action: AddAction) => void; people: PersonBalance[]; repay: (person: PersonBalance) => void;
}) {
  const { styles, colors, money, reduceMotion, screenReader } = useTheme();
  const [settle, setSettle] = useState(false);
  const [query, setQuery] = useState('');
  const insets = useSafeAreaInsets();
  const owing = groups.filter(g => g.debts.length && g.name.toLowerCase().includes(query.trim().toLowerCase()));
  const balances = people.filter(person => (person.payable || person.receivable) && matchesFriend(person, query));
  const back = () => settle ? setSettle(false) : close();
  return <Modal transparent visible animationType="none" onRequestClose={back}>
    <GestureHandlerRootView style={styles.grow}>
      <BottomSheet index={0} snapPoints={['63%', '92%']} enableDynamicSizing={false} enablePanDownToClose
        animateOnMount={!reduceMotion && !screenReader} onClose={close}
        backgroundStyle={{ backgroundColor: colors.surface }} handleIndicatorStyle={{ backgroundColor: colors.muted }}
        backdropComponent={props => <BottomSheetBackdrop {...props} appearsOnIndex={0} disappearsOnIndex={-1} />}>
        <BottomSheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.sheetContent, { paddingBottom: insets.bottom + 24 }]}>
          <View style={styles.split}>
            <Text style={styles.heading} accessibilityRole="header">{settle ? 'Settle up with' : 'Add transaction'}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={settle ? 'Back' : 'Close'} style={styles.iconButton} onPress={back}>
              <Icon name={settle ? 'arrow-left' : 'close'} size={22} color={colors.text} />
            </Pressable>
          </View>
          {settle ? <>
            <BottomSheetTextInput style={styles.input} accessibilityLabel="Search friends or groups" placeholder="Search friends or groups"
              placeholderTextColor={colors.muted} value={query} onChangeText={setQuery} />
            {owing.map(g => <Pressable key={g.id} accessibilityRole="button" style={styles.optionRow} onPress={() => openGroup(g.id)}>
              <Icon name="account-group-outline" color={colors.accent} size={22} />
              <Text style={[styles.rowTitle, styles.grow]}>{g.name}</Text><Text style={styles.accent}>Group balances</Text>
            </Pressable>)}
            {!owing.length && !balances.length && <Text style={styles.body}>{query ? 'No matches. Try another name.' : 'All settled up'}</Text>}
            {balances.map(person => <Pressable key={person.id} accessibilityRole="button" style={({ pressed }) => [styles.optionRow, pressed && styles.pressed]} onPress={() => repay(person)}>
              <Avatar person={person} />
              <Text style={[styles.rowTitle, styles.grow]}>{person.name}</Text>
              <View><Text style={styles.small}>{person.receivable ? 'Owes you' : 'You owe'}</Text>
                <Text style={styles.amount}>{money(person.receivable || person.payable)}</Text></View>
            </Pressable>)}
          </> : <View style={local.grid}>
            {options.map(([action, label, icon]) => <Pressable key={action} accessibilityRole="button"
              onPress={() => action === 'settle' ? setSettle(true) : choose(action)}
              style={({ pressed }) => [local.tile, { backgroundColor: action === 'expense' ? colors.accent : colors.bg }, pressed && styles.pressed]}>
              <Icon name={icon} size={24} color={action === 'expense' ? colors.accentText : colors.accent} />
              <Text style={[styles.buttonText, action === 'expense' && styles.primaryText]}>{label}</Text>
            </Pressable>)}
          </View>}
        </BottomSheetScrollView>
      </BottomSheet>
    </GestureHandlerRootView>
  </Modal>;
}

const local = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexBasis: '46%', flexGrow: 1, padding: 14, borderRadius: 18, gap: 7 },
});
