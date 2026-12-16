import { Pressable, StyleSheet, Text, View } from 'react-native';
import { describePayment } from './accessibility';
import { paymentStatus, paymentType } from './activityFilters';
import { categoryIcon, Icon, type IconName } from './icons';
import type { Category, Classification, Entry, TransactionType } from './ledger';
import { personal } from './spending';
import { useTheme } from './theme';

const icons: Record<Classification, IconName> = {
  expense: 'arrow-top-right', income: 'arrow-bottom-left', lent: 'hand-coin-outline',
  owed: 'account-clock-outline', transfer: 'swap-horizontal',
};

export function TransactionRow({ item, category, types, when, first, last, onOpen }: {
  item: Entry; category?: Category; types: TransactionType[]; when: string;
  first: boolean; last: boolean; onOpen: (entry: Entry) => void;
}) {
  const { styles, colors, money } = useTheme();
  const status = paymentStatus(item);
  const completed = status === 'Completed';
  const credit = item.direction === 'credit';
  const label = paymentType(item, types);
  const covered = item.groupId && item.kind !== 'repayment' && item.personId;
  const meta = [item.groupId && item.purpose, covered && 'Paid by ' + item.groupPaidBy, category?.name, !category || item.classification !== 'expense' || item.kind !== 'payment' ||
    item.customTypeId ? label : '', when].filter(Boolean).join(' · ');
  const icon = item.splitPaise ? 'account-multiple-outline' : item.kind === 'repayment' ? 'cash-check' :
    category ? categoryIcon(category.icon) : icons[item.classification];
  return <Pressable accessibilityRole="button" accessibilityLabel={describePayment(item, meta, money)}
    accessibilityHint="Open transaction details" onPress={() => onOpen(item)}
    style={({ pressed }) => [styles.entryMain, { backgroundColor: colors.surface },
      first ? local.first : styles.recentDivider, last && local.last, pressed && styles.pressed]}>
    <View style={[styles.categoryBadge, { backgroundColor: category ? category.color + '28' : colors.soft }]}>
      <Icon name={icon} color={colors.accent} size={21} />
    </View>
    <View style={styles.grow}>
      <Text style={styles.rowTitle} numberOfLines={2}>{item.personName || item.merchant || item.purpose || 'UPI payment'}</Text>
      {!!meta && <Text style={styles.small} numberOfLines={2}>{meta}</Text>}
      {!completed && <Text style={[styles.small, { color: colors.warning }]}>{status}</Text>}
      {item.splitPaise > 0 && <Text style={[styles.small, styles.accent]}>Your share {money(personal(item))}</Text>}
    </View>
    <View style={local.value}>
      <Text style={[styles.amount, credit && completed && styles.accent, !completed && { color: colors.muted }]}
        numberOfLines={1} adjustsFontSizeToFit>
        {covered || item.kind === 'obligation' || !completed ? '' : credit ? '+' : '−'}{money(item.amountPaise)}
      </Text>
      {covered ? <Text style={styles.small}>Your share</Text> : item.splitPaise > 0 && <Text style={styles.small}>Split bill</Text>}
    </View>
  </Pressable>;
}

const local = StyleSheet.create({
  first: { borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  last: { borderBottomLeftRadius: 20, borderBottomRightRadius: 20 },
  value: { maxWidth: '42%', alignItems: 'flex-end', gap: 2 },
});
