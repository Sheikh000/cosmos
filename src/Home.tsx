import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { uncategorizedUpi } from './activityFilters';
import { reminderLabel } from './FriendProfile';
import { Icon } from './icons';
import { dateKey, ledger, monthLabel, moveMonth, type Entry, type PersonBalance } from './ledger';
import { Transition } from './Transition';
import { MonthlyBudget } from './MonthlyBudget';
import { MonthPicker } from './MonthPicker';
import { period, summarize } from './spending';
import { useTheme } from './theme';

interface Props {
  month: string;
  entries: Entry[];
  people: PersonBalance[];
  receive: number;
  pay: number;
  reviews: number;
  onMonth: (month: string) => void;
  onPeople: () => void;
  onActivity: (type: 'review' | 'all' | 'uncategorized') => void;
  onInsights: () => void;
  children: ReactNode;
  dueReminder?: ReactNode;
}

export function Home({ month, entries, people, receive, pay, reviews, onMonth, onPeople, onActivity, onInsights, dueReminder, children }: Props) {
  const { styles, colors, money, night, screenReader } = useTheme();
  const nextReminder = people.filter(person => !person.archived && person.reminder && (person.receivable || person.payable))
    .sort((a, b) => a.reminder.localeCompare(b.reminder))[0];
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

  const swipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, { dx, dy }) => !screenReader && Math.abs(dx) > 18 && Math.abs(dx) > 2 * Math.abs(dy),
    onPanResponderRelease: (_, { dx }) => {
      if (dx > 60 && month > '1000-01') onMonth(moveMonth(month, -1));
      if (dx < -60 && month < today.slice(0, 7)) onMonth(moveMonth(month, 1));
    },
  }), [month, onMonth, screenReader, today]);
  const daily = cumulative.map((sum, i) => sum - (cumulative[i - 1] ?? 0));
  const peak = Math.max(1, ...daily);
  const baseline = (today.startsWith(month) ? (previousDays === 1 ? '1 ' : '1–' + previousDays + ' ') : '') + monthLabel(previous);
  const comparison = prior === undefined ? null : total === prior ? 'Same as ' + baseline :
    money(Math.abs(total - prior)) + (total > prior ? ' more than ' : ' less than ') + baseline;
  return <>
    <MonthPicker month={month} onChange={onMonth} />
    <View {...swipe.panHandlers} style={[styles.spendingCard, local.card, { backgroundColor: night ? '#103F36' : '#085344' }]}>
      <Pressable accessibilityRole="button" accessibilityHint="Open spending insights"
        accessibilityLabel={['Your spending ' + money(total), comparison,
          count + (count === 1 ? ' expense' : ' expenses'),
          count && days > 1 ? 'Highest daily spend ' + money(peak) + ' on day ' + (daily.indexOf(peak) + 1) : '']
          .filter(Boolean).join(', ')} onPress={onInsights}>
        <View style={styles.split}>
          <Text style={[styles.buttonText, local.light]}>Your spending · {count} {count === 1 ? 'expense' : 'expenses'}</Text>
          <Icon name="chart-line" size={22} color="#A2F4D0" />
        </View>
        <Transition key={total}>
          <Text style={[styles.spendingAmount, local.total]} numberOfLines={1} adjustsFontSizeToFit>{money(total)}</Text>
        </Transition>
        <Text style={[styles.small, local.light]}>{comparison ?? monthLabel(month)}</Text>
        {count > 0 && days > 1 && <>
          <View style={local.bars} accessible={false}>
            {daily.map((value, i) => <View key={i} style={[local.bar, {
              height: value ? Math.max(4, 48 * value / peak) : 2,
              backgroundColor: value ? (value === peak ? '#F5D28E' : '#85E3BC') : '#FFFFFF40',
            }]} />)}
          </View>
          <View style={styles.split}>
            <Text style={[styles.small, local.light]}>Day 1</Text><Text style={[styles.small, local.light]}>Daily spending</Text>
            <Text style={[styles.small, local.light]}>{today.startsWith(month) ? 'Today' : 'Day ' + days}</Text>
          </View>
        </>}
      </Pressable>
      <MonthlyBudget key={month} month={month} spent={total} />
    </View>
    {(receive > 0 || pay > 0) && <Pressable accessibilityRole="button" accessibilityHint="Open friends"
      style={[styles.panel, local.balances]} onPress={onPeople}>
      <View style={styles.split}>
        <Text style={styles.small}>Friends · All time</Text><Icon name="chevron-right" color={colors.muted} size={20} />
      </View>
      <View style={styles.split}>
        <View style={styles.grow}>
          <Text style={styles.small}>To receive</Text>
          <Text adjustsFontSizeToFit numberOfLines={1} style={[styles.balanceAmount, styles.accent]}>{money(receive)}</Text>
        </View>
        <View style={styles.grow}>
          <Text style={styles.small}>To pay</Text>
          <Text adjustsFontSizeToFit numberOfLines={1} style={[styles.balanceAmount, { color: colors.warning }]}>{money(pay)}</Text>
        </View>
      </View>
      {nextReminder && <View style={[styles.iconLabel, local.reminder, { borderColor: colors.line }]}>
        <Icon name="calendar-clock" size={18} color={colors.warning} />
        <Text style={styles.small}>{nextReminder.name} · {reminderLabel(nextReminder)}</Text>
      </View>}
    </Pressable>}
    {uncategorized > 0 && <Pressable accessibilityRole="button" onPress={() => onActivity('uncategorized')}
      style={[styles.split, local.review, { backgroundColor: colors.soft }]}>
      <Icon name="tag-outline" size={21} color={colors.accent} />
      <Text style={[styles.buttonText, styles.grow]}>Categorize {uncategorized} UPI {uncategorized === 1 ? 'payment' : 'payments'}</Text>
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
    {dueReminder}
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
  balances: { gap: 8 },
  reminder: { paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  card: { borderRadius: 24, paddingTop: 20, paddingHorizontal: 20, paddingBottom: 12, gap: 10 },
  light: { color: '#D6F6E9' },
  total: { color: '#FFFFFF', fontSize: 44, letterSpacing: -1.5, marginVertical: 4 },
  review: { minHeight: 52, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14 },
});
