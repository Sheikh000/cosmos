import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import BottomSheet, { BottomSheetBackdrop, BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { matchesFriend } from './FriendPicker';
import { SearchSheet } from './SearchSheet';
import { Icon, type IconName } from './icons';
import { classifications, type Classification, type ExpenseGroup, type PersonBalance } from './ledger';
import { useTheme } from './theme';

export type AddAction = Classification | 'split' | 'paste';
const options: [AddAction | 'settle', string, IconName][] = [
  ['expense', 'Expense', 'arrow-top-right'], ['income', 'Income', 'arrow-bottom-left'],
  ['lent', classifications.lent, 'hand-coin-outline'], ['owed', classifications.owed, 'account-clock-outline'],
  ['split', 'Split bill', 'account-multiple-outline'], ['settle', 'Settle up', 'cash-check'],
  ['transfer', 'Transfer', 'swap-horizontal'], ['paste', 'Paste SMS', 'clipboard-text-outline'],
];

export function AddMenu({ close, choose, people, repay, groups, openGroup }: {
  groups: ExpenseGroup[]; openGroup: (id: string) => void;
  close: () => void; choose: (action: AddAction) => void; people: PersonBalance[]; repay: (person: PersonBalance) => void;
}) {
  const { styles, colors, money, reduceMotion, screenReader } = useTheme();
  const [settle, setSettle] = useState(false);
  const insets = useSafeAreaInsets();
  if (settle) {
    const choices = [
      ...groups.filter(g => g.debts.length).map(g => ({ id: 'group-' + g.id, name: g.name, detail: 'Group balances',
        matches: (query: string) => g.name.toLowerCase().includes(query.toLowerCase()), choose: () => openGroup(g.id) })),
      ...people.filter(p => p.payable || p.receivable).map(p => ({ id: p.id, name: p.name,
        detail: (p.receivable ? 'To receive ' : 'To pay ') + money(p.receivable || p.payable),
        matches: (query: string) => matchesFriend(p, query), choose: () => repay(p) })),
    ];
    return <SearchSheet title="Settle up with" items={choices} empty="All settled up" close={() => setSettle(false)}
      matches={(row, query) => row.matches(query)} detail={row => row.detail} select={row => row.choose()} />;
  }
  return <Modal transparent visible animationType="none" onRequestClose={close}>
    <GestureHandlerRootView style={styles.grow}>
      <BottomSheet index={0} snapPoints={['63%', '92%']} enableDynamicSizing={false} enablePanDownToClose
        animateOnMount={!reduceMotion && !screenReader} onClose={close}
        backgroundStyle={{ backgroundColor: colors.surface }} handleIndicatorStyle={{ backgroundColor: colors.muted }}
        backdropComponent={props => <BottomSheetBackdrop {...props} appearsOnIndex={0} disappearsOnIndex={-1} />}>
        <BottomSheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.sheetContent, { paddingBottom: insets.bottom + 24 }]}>
          <View style={styles.split}>
            <Text style={styles.heading} accessibilityRole="header">Add transaction</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" style={styles.iconButton} onPress={close}>
              <Icon name="close" size={22} color={colors.text} />
            </Pressable>
          </View>
          <View style={local.grid}>
            {options.map(([action, label, icon]) => <Pressable key={action} accessibilityRole="button"
              onPress={() => action === 'settle' ? setSettle(true) : choose(action)}
              style={({ pressed }) => [local.tile, { backgroundColor: action === 'expense' ? colors.accent : colors.bg }, pressed && styles.pressed]}>
              <Icon name={icon} size={24} color={action === 'expense' ? colors.accentText : colors.accent} />
              <Text style={[styles.buttonText, action === 'expense' && styles.primaryText]}>{label}</Text>
            </Pressable>)}
          </View>
        </BottomSheetScrollView>
      </BottomSheet>
    </GestureHandlerRootView>
  </Modal>;
}

const local = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexBasis: '46%', flexGrow: 1, padding: 14, borderRadius: 18, gap: 7 },
});
