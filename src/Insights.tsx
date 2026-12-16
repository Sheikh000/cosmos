import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { dateKey, formatMoney, ledger, type Category, type Entry, type PersonBalance } from './ledger';
import { keyOf, period, summarize, tagsOf } from './spending';
import { SpendingBreakdown, Disclosure } from './SpendingBreakdown';
import { Icon } from './icons';
import { useTheme } from './theme';
import type { InsightColors, InsightStyles } from './theme';

interface Props {
  month: string;
  entries: Entry[];
  categories: Category[];
  people: PersonBalance[];
  groupTotals: { receive: number; pay: number };
  styles: InsightStyles;
  colors: InsightColors;
  renderPayments: (entries: Entry[]) => ReactNode;
  openPerson: (id: string) => void;
}

const shortDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
function dayLabel(month: string, day: number) {
  return shortDate.format(new Date(month + '-' + String(day).padStart(2, '0') + 'T12:00:00Z'));
}
function rangeLabel(month: string, days: number) {
  return (days > 1 ? '1–' : '') + dayLabel(month, days);
}

function difference(money: typeof formatMoney, current: number, prior: number, baseline: string) {
  const delta = current - prior;
  if (!delta) return 'Same spending as ' + baseline;
  return money(Math.abs(delta)) + (delta > 0 ? ' more than ' : ' less than ') + baseline;
}

function PaceChart({ current, previous, day, selectDay, colors }: {
  current: number[]; previous?: number[]; day?: number; selectDay: (day: number) => void; colors: InsightColors;
}) {
  const [width, setWidth] = useState(300);
  const length = Math.max(current.length, previous?.length ?? 0);
  const ceiling = Math.max(1, ...current, ...(previous ?? []));
  const x = (i: number) => 6 + (width - 12) * i / Math.max(1, length - 1);
  const y = (sum: number) => 109 - 100 * sum / ceiling;
  const currentDay = day ?? current.length;
  const priorDay = day ?? previous?.length ?? 0;
  const points = (values: number[]) => values.map((sum, i) => x(i) + ',' + y(sum)).join(' ');
  return <Pressable accessible={false} onLayout={event => setWidth(Math.max(16, event.nativeEvent.layout.width))}
    onPress={event => selectDay(Math.max(1, Math.min(length, 1 + Math.round((event.nativeEvent.locationX - 6) / (width - 12) * (length - 1)))))}>
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height={118} viewBox={`0 0 ${width} 118`}>
        {[9, 59, 109].map(h => <Line key={h} x1={6} x2={width - 6} y1={h} y2={h} stroke={colors.line} />)}
        {previous && <Polyline points={points(previous)} stroke={colors.muted} strokeDasharray="5 5" strokeWidth={2} fill="none" />}
        <Polyline points={points(current)} stroke={colors.accent} strokeWidth={3} fill="none" />
        {currentDay <= current.length && <Circle cx={x(currentDay - 1)} cy={y(current[currentDay - 1])} r={5} fill={colors.accent} />}
        {previous && priorDay <= previous.length && <Circle cx={x(priorDay - 1)} cy={y(previous[priorDay - 1])} r={3} stroke={colors.muted} fill={colors.surface} />}
      </Svg>
    </View>
  </Pressable>;
}

export default function Insights({ month, entries, categories, people, groupTotals, styles, colors, renderPayments, openPerson }: Props) {
  const { money } = useTheme();
  const { days, previous, previousDays } = period(month, dateKey(Date.now()));
  const [history, setHistory] = useState<Entry[]>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [tag, setTag] = useState('');
  const [explore, setExplore] = useState(false);
  const [day, setDay] = useState(days);
  const [showDay, setShowDay] = useState(false);
  const [balancesOpen, setBalancesOpen] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    ledger.monthEntries(previous).then(rows => { if (active) setHistory(rows); })
      .catch(() => { if (active) { setFailed(true); setHistory(undefined); } });
    return () => { active = false; };
  }, [previous, entries, retry]);

  const tags = useMemo(() => {
    const names = new Map<string, string>();
    for (const entry of [...entries, ...(history ?? [])]) {
      for (const value of tagsOf(entry)) names.set(keyOf(value), value);
    }
    return [...names].sort((a, b) => a[1].localeCompare(b[1]));
  }, [entries, history]);
  const current = useMemo(() => summarize(entries, month, days, tag, people), [entries, month, days, tag, people]);
  const prior = useMemo(() => summarize(history ?? [], previous, previousDays, tag), [history, previous, previousDays, tag]);
  const compare = prior.count > 0;
  const baseline = rangeLabel(previous, previousDays);
  const range = rangeLabel(month, days);
  const peopleByKey = new Map(people.map(p => [p.id, p]));
  const activeBalances = people.filter(p => p.receivable > 0 || p.payable > 0);
  const chartDays = Math.max(days, compare ? previousDays : 0);
  const selectedDay = Math.min(day, chartDays);
  const dayEntries = current.paymentsByDay.get(selectedDay) ?? [];

  function metric(label: string, value: string) {
    return <View style={styles.split}><Text style={[styles.body, styles.grow]}>{label}</Text><Text style={styles.amount}>{value}</Text></View>;
  }
  function control(label: string, action: () => void, selected = false, disabled = false, accessibilityLabel = label) {
    return <Pressable accessibilityLabel={accessibilityLabel} key={label} accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled}
      style={[styles.chip, selected && styles.chipSelected, disabled && styles.disabled]} onPress={action}>
      <Text style={[styles.small, selected && styles.accent]}>{label}</Text>
    </Pressable>;
  }
  function selectDay(value: number) {
    setDay(value);
    setExplore(true);
    setShowDay(false);
  }
  function filterBy(value: string) {
    setTag(value);
    setExplore(false);
    setShowDay(false);
    setBalancesOpen(false);
    setDay(days);
  }

  return <>
    {(tags.length > 0 || !!tag) && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRail}>
      {control('All tags', () => filterBy(''), !tag)}
      {tags.map(([key, name]) => <View key={key}>{control('#' + name, () => filterBy(key), tag === key)}</View>)}
    </ScrollView>}
    <View style={styles.panel}>
      <Text style={styles.body}>Your spending · {range}</Text>
      <Text style={styles.spendingAmount} numberOfLines={1} adjustsFontSizeToFit>{money(current.total)}</Text>
      {!current.count && !compare && history && !failed ? <Text style={styles.body}>
        {tag ? 'No expenses with this tag. Choose All tags to see everything.' : 'No expenses this month. Tap + to record one.'}
      </Text> : <Text style={[styles.body, compare && current.total < prior.total && styles.accent]}>
        {compare ? difference(money, current.total, prior.total, baseline) : failed ? 'Comparison unavailable.' :
          history ? 'No recorded expenses for ' + baseline + '.' : 'Loading comparison…'}
      </Text>}
      {failed && control('Retry comparison', () => setRetry(n => n + 1))}
      {(current.count > 0 || compare) && <>
        <View style={local.legend}>
          <View style={styles.iconLabel}>
            <View style={[local.line, { backgroundColor: colors.accent }]} />
            <Text style={styles.small}>{range}</Text>
          </View>
          {compare && <View style={styles.iconLabel}>
            <View style={[local.dash, { borderColor: colors.muted }]} />
            <Text style={styles.small}>{baseline} · {money(prior.total)}</Text>
          </View>}
        </View>
        <PaceChart current={current.cumulative} previous={compare ? prior.cumulative : undefined}
          day={explore ? selectedDay : undefined} selectDay={selectDay} colors={colors} />
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: explore }}
          accessibilityLabel="Daily spending and cumulative totals" accessibilityHint="Show or hide day-by-day payments"
          style={[styles.split, local.toggle]} onPress={() => { setExplore(!explore); setShowDay(false); }}>
          <Text style={styles.small}>Cumulative spending</Text>
          <View style={styles.iconLabel}>
            <Text style={[styles.small, styles.accent]}>{explore ? 'Hide days' : 'Explore days'}</Text>
            <Icon name={explore ? 'chevron-up' : 'chevron-down'} size={18} color={colors.accent} />
          </View>
        </Pressable>
        {explore && <>
          <View style={styles.split}>
            {control('‹', () => selectDay(selectedDay - 1), false, selectedDay <= 1, 'Previous day')}
            <Text style={styles.rowTitle}>{selectedDay <= days ? dayLabel(month, selectedDay) : dayLabel(previous, selectedDay)}</Text>
            {control('›', () => selectDay(selectedDay + 1), false, selectedDay >= chartDays, 'Next day')}
          </View>
          {selectedDay <= days && <>
            {metric('Spent that day', money(current.cumulative[selectedDay - 1] - (current.cumulative[selectedDay - 2] ?? 0)))}
            {metric('Through ' + dayLabel(month, selectedDay), money(current.cumulative[selectedDay - 1]))}
          </>}
          {compare && selectedDay <= previousDays && metric('Through ' + dayLabel(previous, selectedDay), money(prior.cumulative[selectedDay - 1]))}
          {selectedDay <= days && (dayEntries.length > 0 ?
            control(showDay ? 'Hide payments' : 'View payments (' + dayEntries.length + ')', () => setShowDay(!showDay), showDay) :
            <Text style={styles.small}>No recorded expenses on this day.</Text>)}
          {showDay && selectedDay <= days && renderPayments(dayEntries)}
        </>}
      </>}
    </View>

    <SpendingBreakdown key={'categories-' + tag} current={current} prior={prior} categories={categories}
      baseline={baseline} renderPayments={renderPayments} />

    <Disclosure key={'shared-' + tag} title="Shared spending"
      subtitle={current.paid || current.paidByOthers ? 'Your share ' + money(current.paid - current.covered + current.paidByOthers) + ' · ' + range :
        current.received || current.repaid ? 'Repayments · ' + range : 'No shared bills · ' + range}>
      {metric('You paid on shared bills', money(current.paid))}
      {metric('Your share of those bills', money(current.paid - current.covered))}
      {!!current.paidByOthers && metric('Your share paid by group members', money(current.paidByOthers))}
      {metric('You covered for friends', money(current.covered))}
      {metric('Repayments received', money(current.received))}
      {metric('Repayments you made', money(current.repaid))}
      {!!tag && <Text style={styles.small}>Repayments appear here when the repayment entry has this tag.</Text>}
      {[...current.friends.entries()].sort((a,b) => b[1].covered - a[1].covered || a[1].name.localeCompare(b[1].name)).map(([key, friend]) => {
        const person = peopleByKey.get(key);
        return <Pressable key={key} accessibilityRole="button" disabled={!person} onPress={() => person && openPerson(person.id)} style={styles.optionRow}>
          <View style={styles.grow}><Text style={styles.rowTitle}>{friend.name}</Text>
            <Text style={styles.small}>{[friend.covered && 'Covered ' + money(friend.covered), friend.received && 'Received back ' + money(friend.received), friend.repaid && 'Paid back ' + money(friend.repaid)].filter(Boolean).join(' · ')}</Text>
          </View>{person && <Icon name="chevron-right" size={18} color={colors.accent} />}
        </Pressable>;
      })}
      <View style={styles.recentDivider} />
      <Text style={styles.rowTitle}>Outstanding today · All months and tags</Text>
      {metric('To receive', money(groupTotals.receive + people.reduce((sum, p) => sum + Math.max(0, p.receivable), 0)))}
      {metric('To pay', money(groupTotals.pay + people.reduce((sum, p) => sum + Math.max(0, p.payable), 0)))}
      {!!(groupTotals.receive || groupTotals.pay) && <Text style={styles.small}>Includes group balances. View them in Friends → Groups.</Text>}
      {!!activeBalances.length && control(balancesOpen ? 'Hide balances by person' : 'Balances by person', () => setBalancesOpen(!balancesOpen), balancesOpen)}
      {balancesOpen && activeBalances.map(p => <Pressable key={p.name} accessibilityRole="button" onPress={() => openPerson(p.id)} style={styles.optionRow}>
        <View style={styles.grow}><Text style={styles.rowTitle}>{p.name}</Text>
          <Text style={styles.small}>{[p.receivable > 0 && 'To receive ' + money(p.receivable), p.payable > 0 && 'To pay ' + money(p.payable)].filter(Boolean).join(' · ')}</Text>
        </View><Icon name="chevron-right" size={18} color={colors.accent} />
      </Pressable>)}
    </Disclosure>
    <Disclosure key={'other-' + tag} title="Other activity" subtitle="Income, refunds, loans and debts">
      {metric('Credits', money(current.credits))}
      {metric('Refunds', money(current.refunds))}
      {metric('Money lent, including shared bills', money(current.lent + current.covered))}
      {metric('Money owed entries', money(current.owed))}
    </Disclosure>
  </>;
}

const local = StyleSheet.create({
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 8 },
  line: { width: 18, height: 3, borderRadius: 2 },
  dash: { width: 18, borderWidth: 1, borderStyle: 'dashed', height: 2 },
  toggle: { minHeight: 48 },
});
