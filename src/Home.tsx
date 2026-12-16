import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { uncategorizedUpi } from './activityFilters';
import { Icon } from './icons';
import { dateKey, formatMoney, ledger, monthLabel, type Entry } from './ledger';
import { Transition } from './Transition';
import { MonthPicker } from './MonthPicker';
import { period, summarize } from './spending';
import { useTheme } from './theme';

interface Props {
  month: string;
  entries: Entry[];
  receive: number;
  pay: number;
  reviews: number;
  onMonth: (month: string) => void;
  onPeople: () => void;
  onActivity: (type: 'review' | 'all' | 'uncategorized') => void;
  onInsights: () => void;
  children: ReactNode;
}

export function Home({ month, entries, receive, pay, reviews, onMonth, onPeople, onActivity, onInsights, children }: Props) {
  const { styles, colors } = useTheme();
  const uncategorized = entries.filter(uncategorizedUpi).length;
  const today = dateKey(Date.now());
  const { previous, previousDays, days } = period(month, today);
  const [prior, setPrior] = useState<number>();
  const { total, count, cumulative } = useMemo(() => summarize(entries, month, days, ''), [entries, month, days]);
  useEffect(() => {
    let active = true;
    ledger.monthEntries(previous).then(rows => {
      if (!active) return;
      const summary = summarize(rows, previous, previousDays, '');
      setPrior(summary.count ? summary.total : undefined);
    }).catch(() => { if (active) setPrior(undefined); });
    return () => { active = false; };
  }, [previous, previousDays, entries]);

  const daily = cumulative.map((sum, i) => sum - (cumulative[i - 1] ?? 0));
  const peak = Math.max(1, ...daily);
  const baseline = (today.startsWith(month) ? (previousDays === 1 ? '1 ' : '1–' + previousDays + ' ') : '') + monthLabel(previous);
  const comparison = prior === undefined ? null : total === prior ? 'Same as ' + baseline :
    formatMoney(Math.abs(total - prior)) + (total > prior ? ' more than ' : ' less than ') + baseline;
  return <>
    <View style={styles.spendingCard}>
      <MonthPicker month={month} onChange={onMonth} />
      <Pressable accessibilityRole="button" accessibilityHint="Open spending insights"
        accessibilityLabel={['Total spent ' + formatMoney(total), comparison,
          count + (count === 1 ? ' expense' : ' expenses'),
          count && days > 1 ? 'Highest daily spend ' + formatMoney(peak) + ' on day ' + (daily.indexOf(peak) + 1) : '']
          .filter(Boolean).join(', ')} onPress={onInsights}>
        <View style={styles.split}>
          <Text style={styles.body}>Total spent</Text>
          <Icon name="chart-line" size={20} color={colors.accent} />
        </View>
        <Transition key={total}>
          <Text style={styles.spendingAmount} numberOfLines={1} adjustsFontSizeToFit>{formatMoney(total)}</Text>
        </Transition>
        <Text style={styles.small}>{comparison ?? (count === 1 ? '1 expense' : count + ' expenses')}</Text>
        {count > 0 && days > 1 && <>
          <View style={local.bars} accessible={false}>
            {daily.map((value, i) => <View key={i} style={[local.bar, {
              height: value ? Math.max(4, 48 * value / peak) : 2,
              backgroundColor: value ? colors.accent : colors.line,
            }]} />)}
          </View>
          <View style={styles.split}>
            <Text style={styles.small}>Day 1</Text><Text style={styles.small}>Daily spending</Text>
            <Text style={styles.small}>{today.startsWith(month) ? 'Today' : 'Day ' + days}</Text>
          </View>
        </>}
      </Pressable>
      {(receive > 0 || pay > 0) && <Pressable accessibilityRole="button" accessibilityHint="Open people"
        style={[local.balances, { borderColor: colors.line }]} onPress={onPeople}>
        <View style={styles.split}>
          <Text style={styles.small}>Friends · All time</Text><Icon name="chevron-right" color={colors.muted} size={20} />
        </View>
        <View style={styles.split}>
          <View style={styles.grow}>
            <Text style={styles.small}>To receive</Text>
            <Text adjustsFontSizeToFit numberOfLines={1} style={[styles.balanceAmount, styles.accent]}>{formatMoney(receive)}</Text>
          </View>
          <View style={styles.grow}>
            <Text style={styles.small}>To pay</Text>
            <Text adjustsFontSizeToFit numberOfLines={1} style={styles.balanceAmount}>{formatMoney(pay)}</Text>
          </View>
        </View>
      </Pressable>}
    </View>
    {uncategorized > 0 && <Pressable accessibilityRole="button" onPress={() => onActivity('uncategorized')}
      style={[styles.split, local.review, { backgroundColor: colors.soft }]}>
      <Icon name="tag-outline" size={21} color={colors.accent} />
      <Text style={[styles.buttonText, styles.grow]}>Uncategorized UPI · {uncategorized}</Text>
      <Icon name="chevron-right" color={colors.accent} size={20} />
    </Pressable>}
    {reviews > 0 && <Pressable accessibilityRole="button" onPress={() => onActivity('review')}
      style={[styles.split, local.review, { backgroundColor: colors.warning + '12' }]}>
      <Icon name="alert-circle-outline" size={21} color={colors.warning} />
      <Text style={[styles.buttonText, styles.grow, { color: colors.warning }]}>
        {reviews} {reviews === 1 ? 'payment needs' : 'payments need'} review
      </Text>
      <Icon name="chevron-right" color={colors.warning} size={20} />
    </Pressable>}
    <View style={styles.split}>
      <Text accessibilityRole="header" style={styles.heading}>Recent activity</Text>
      {entries.length > 0 && <Pressable accessibilityRole="button" accessibilityLabel="See all transactions" style={styles.iconButton} onPress={() => onActivity('all')}>
        <Text style={[styles.buttonText, styles.accent]}>See all</Text>
      </Pressable>}
    </View>
    {children}
  </>;
}

const local = StyleSheet.create({
  bars: { height: 48, marginTop: 16, marginBottom: 4, flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  bar: { flex: 1, borderRadius: 4 },
  balances: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 8, paddingTop: 12, gap: 4 },
  review: { minHeight: 52, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14 },
});
