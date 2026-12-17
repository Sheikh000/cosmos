import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { paymentTime, paymentStatus, paymentType } from './activityFilters';
import { categoryIcon, Icon } from './icons';
import { countsAsSpending, type Entry, type Snapshot } from './ledger';
import { personal } from './spending';
import { useTheme } from './theme';

const fullDate = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata',
});

export function TransactionSummary({ entry, data, edit, split, busy, children }: {
  children?: ReactNode;
  entry: Entry; data: Snapshot; edit: () => void; split: () => void; busy: boolean;
}) {
  const { colors, styles, money } = useTheme();
  const category = data.categories.find(item => item.id === entry.categoryId);
  const status = paymentStatus(entry);
  const label = entry.kind === 'obligation' ? 'Money taken' : status !== 'Completed' ? 'Payment amount' :
    entry.direction === 'credit' ? 'Received' : entry.splitPaise ? 'Total paid' : 'Paid';
  const info = [
    ['Payment name', entry.personName && entry.personName !== entry.merchant ? entry.merchant : null],
    ['Bank', entry.bank], ['Account', entry.account && '•• ' + entry.account], ['Reference', entry.reference],
    ['Purpose', entry.purpose], ['Tags', entry.tags], ['Notes', entry.notes],
  ].filter(([, value]) => value);
  return <>
    <View style={[styles.panel, local.summary]}>
      <View style={[styles.categoryBadge, { backgroundColor: category ? category.color + '28' : colors.soft }]}>
        <Icon name={categoryIcon(category?.icon)} color={colors.accent} size={23} />
      </View>
      <Text style={[styles.heading, local.center]}>{entry.personName || entry.merchant || entry.purpose || 'UPI payment'}</Text>
      <Text style={styles.small}>{label}</Text>
      <Text style={styles.heroAmount} numberOfLines={1} adjustsFontSizeToFit>{money(entry.amountPaise)}</Text>
      <Text style={[styles.buttonText, { color: status === 'Completed' ? colors.accent : colors.warning }]}>{status}</Text>
      <Text style={[styles.small, local.center]}>{[fullDate.format(entry.time), paymentTime(entry)].filter(Boolean).join(' · ')}</Text>
      <Text style={[styles.small, local.center]}>{paymentType(entry, data.types)} · {category?.name ?? 'Uncategorized'}</Text>
      {entry.review && <Text style={styles.body}>This reversal needs a matching payment reference before it changes your totals.</Text>}
    </View>
    {children}
    {entry.splitPaise > 0 && <View style={styles.panel}>
      <View style={styles.split}>
        <Text style={styles.rowTitle}>Your share</Text>
        <Text style={[styles.balanceAmount, styles.accent]}>{money(personal(entry))}</Text>
      </View>
      {entry.shares.map(share => <View key={share.friendId || share.name} style={styles.split}>
        <Text style={[styles.body, styles.grow]}>{share.name}</Text>
        <Text style={styles.amount}>{money(share.paise)}</Text>
      </View>)}
    </View>}
    <View style={[styles.split, local.actions]}>
      <Pressable accessibilityRole="button" disabled={busy} onPress={edit} style={[styles.button, styles.primary, local.control]}>
        <Icon name="pencil-outline" size={19} color={colors.accentText} />
        <Text style={[styles.buttonText, styles.primaryText, local.action]}>Edit details</Text>
      </Pressable>
      {countsAsSpending(entry) && <Pressable accessibilityRole="button" disabled={busy} onPress={split} style={[styles.button, local.control]}>
        <Icon name="account-multiple-outline" size={19} color={colors.accent} />
        <Text style={[styles.buttonText, local.action]}>{entry.splitPaise ? 'Edit split' : 'Split expense'}</Text>
      </Pressable>}
    </View>
    {info.length > 0 && <View style={styles.panel}>
      {info.map(([title, value]) => <View key={title}>
        <Text style={styles.small}>{title}</Text>
        <Text selectable style={styles.rowTitle}>{value}</Text>
      </View>)}
    </View>}
  </>;
}

const local = StyleSheet.create({
  summary: { alignItems: 'center', gap: 6, paddingVertical: 20 },
  center: { textAlign: 'center' },
  actions: { flexWrap: 'wrap' },
  control: { flexGrow: 1, flexBasis: 136 },
  action: { flexShrink: 1, textAlign: 'center' },
});
