import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { dateKey, formatMoney, ledger, type Category, type Entry, type PersonBalance } from './ledger';
import { keyOf, merchantsFor, period, summarize, tagsOf } from './spending';
import { categoryIcon, Icon } from './icons';
import type { InsightColors, InsightStyles } from './theme';

interface Props {
  month: string;
  entries: Entry[];
  categories: Category[];
  people: PersonBalance[];
  styles: InsightStyles;
  colors: InsightColors;
  renderPayments: (entries: Entry[]) => ReactNode;
  openPerson: (name: string) => void;
}

const shortDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
function dayLabel(month: string, day: number) {
  return shortDate.format(new Date(month + '-' + String(day).padStart(2, '0') + 'T12:00:00Z'));
}
function changeLabel(delta: number) {
  if (delta === 0) return 'No change';
  return (delta > 0 ? '+' : '−') + formatMoney(Math.abs(delta));
}

function PaceChart({ current, previous, day, selectDay, colors }: {
  current: number[]; previous?: number[]; day: number; selectDay: (day: number) => void; colors: InsightColors;
}) {
  const [width, setWidth] = useState(300);
  const length = Math.max(current.length, previous?.length ?? 0);
  const ceiling = Math.max(1, ...current, ...(previous ?? []));
  const x = (i: number) => 6 + (width - 12) * i / Math.max(1, length - 1);
  const y = (sum: number) => 109 - 100 * sum / ceiling;
  const points = (values: number[]) => values.map((sum, i) => x(i) + ',' + y(sum)).join(' ');
  return <Pressable accessible={false} onLayout={event => setWidth(Math.max(16, event.nativeEvent.layout.width))}
    onPress={event => selectDay(Math.max(1, Math.min(length, 1 + Math.round((event.nativeEvent.locationX - 6) / (width - 12) * (length - 1)))))}>
    <View pointerEvents="none">
      <Svg width="100%" height={118} viewBox={`0 0 ${width} 118`}>
        {[9, 59, 109].map(h => <Line key={h} x1={6} x2={width - 6} y1={h} y2={h} stroke={colors.line} />)}
        {previous && <Polyline points={points(previous)} stroke={colors.muted} strokeDasharray="5 5" strokeWidth={2} fill="none" />}
        <Polyline points={points(current)} stroke={colors.accent} strokeWidth={3} fill="none" />
        {day <= current.length && <Circle cx={x(day - 1)} cy={y(current[day - 1])} r={5} fill={colors.accent} />}
        {previous && day <= previous.length && <Circle cx={x(day - 1)} cy={y(previous[day - 1])} r={3} stroke={colors.muted} fill={colors.surface} />}
      </Svg>
    </View>
  </Pressable>;
}

export default function Insights({ month, entries, categories, people, styles, colors, renderPayments, openPerson }: Props) {
  const { days, previous, previousDays } = period(month, dateKey(Date.now()));
  const [history, setHistory] = useState<Entry[]>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [tag, setTag] = useState('');
  const [sortChanges, setSortChanges] = useState(false);
  const [day, setDay] = useState(days);
  const [showDay, setShowDay] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [merchant, setMerchant] = useState<string | null>(null);
  const [allPayments, setAllPayments] = useState(false);
  const [other, setOther] = useState(false);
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
  const current = useMemo(() => summarize(entries, month, days, tag), [entries, month, days, tag]);
  const prior = useMemo(() => summarize(history ?? [], previous, previousDays, tag), [history, previous, previousDays, tag]);
  const compare = prior.count > 0;
  const names = new Map(categories.map(c => [c.id, c]));
  const categoryName = (id: number) => names.get(id)?.name ?? 'Uncategorized';
  const groups = [...new Set([...current.categories.keys(), ...prior.categories.keys()])].map(id => {
    const now = current.categories.get(id);
    const was = prior.categories.get(id);
    return { id, sum: now?.sum ?? 0, delta: (now?.sum ?? 0) - (was?.sum ?? 0), payments: now?.payments ?? [], before: was?.payments.length ?? 0 };
  });
  const byChange = [...groups].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || categoryName(a.id).localeCompare(categoryName(b.id)));
  const biggest = byChange[0];
  const ranked = compare && sortChanges ? byChange : groups.sort((a, b) => b.sum - a.sum || categoryName(a.id).localeCompare(categoryName(b.id)));
  const peopleByKey = new Map(people.map(p => [keyOf(p.name), p]));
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
  function selectCategory(id: number | null) {
    setExpanded(id); setMerchant(null); setAllPayments(false);
  }
  function filterBy(value: string) {
    setTag(value); selectCategory(null); setShowDay(false);
  }

  return <>
    {(tags.length > 0 || !!tag) && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRail}>
      {control('All tags', () => filterBy(''), !tag)}
      {tags.map(([key, name]) => <View key={key}>{control('#' + name, () => filterBy(key), tag === key)}</View>)}
    </ScrollView>}
    <View style={styles.panel}>
      <Text style={styles.rowTitle}>Your spending · 1–{dayLabel(month, days)}</Text>
      <Text style={styles.spendingAmount}>{formatMoney(current.total)}</Text>
      <Text style={styles.body}>{compare ? changeLabel(current.total - prior.total) + ' vs 1–' + dayLabel(previous, previousDays) :
        failed ? 'Comparison unavailable.' : history ? 'No recorded expenses in the comparison period.' : 'Loading comparison…'}</Text>
      {failed && control('Retry comparison', () => setRetry(n => n + 1))}
      {(current.count > 0 || compare) && <>
        <PaceChart current={current.cumulative} previous={compare ? prior.cumulative : undefined} day={selectedDay} selectDay={d => { setDay(d); setShowDay(false); }} colors={colors} />
        <Text style={styles.small}>Cumulative spending · solid for {dayLabel(month, days).split(' ').slice(1).join(' ')}{compare ? ', dashed for ' + dayLabel(previous, previousDays).split(' ').slice(1).join(' ') : ''}</Text>
        <View style={styles.split}>
          {control('‹', () => { setDay(selectedDay - 1); setShowDay(false); }, false, selectedDay <= 1, 'Previous day')}
          <Text style={styles.rowTitle}>{selectedDay <= days ? 'Through ' + dayLabel(month, selectedDay) + ' · ' + formatMoney(current.cumulative[selectedDay - 1]) : 'Comparison day ' + selectedDay}</Text>
          {control('›', () => { setDay(selectedDay + 1); setShowDay(false); }, false, selectedDay >= chartDays, 'Next day')}
        </View>
        {compare && selectedDay <= previousDays && <Text style={styles.small}>Through {dayLabel(previous, selectedDay)} · {formatMoney(prior.cumulative[selectedDay - 1])}</Text>}
        {selectedDay <= days && control(showDay ? 'Hide payments' : `View payments on ${dayLabel(month, selectedDay)} (${dayEntries.length})`, () => setShowDay(!showDay), showDay)}
        {selectedDay <= days && showDay && (dayEntries.length ? renderPayments(dayEntries) : <Text style={styles.small}>No recorded expenses on this day.</Text>)}
      </>}
    </View>

    <Text style={styles.heading}>What changed?</Text>
    <View style={styles.panel}>
      {compare && biggest && <Text style={styles.body}>{biggest.delta === 0 ? 'Category totals are unchanged.' :
        `${categoryName(biggest.id)} had the largest change, ${changeLabel(biggest.delta)}. ${biggest.payments.length} payments this period, ${biggest.before} previously.`}</Text>}
      <View style={styles.wrap}>
        {control('Highest spending', () => setSortChanges(false), !sortChanges || !compare)}
        {compare && control('Biggest changes', () => setSortChanges(true), sortChanges)}
      </View>
      {!ranked.length && <Text style={styles.small}>No recorded spending for this selection.</Text>}
      {ranked.map(group => {
        const open = expanded === group.id;
        const merchants = open ? merchantsFor(group.payments) : [];
        const selected = merchants.find(m => m.name === merchant);
        return <View key={group.id} style={{ gap: 8 }}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
            onPress={() => selectCategory(open ? null : group.id)} style={styles.optionRow}>
            <Icon name={categoryIcon(names.get(group.id)?.icon)} size={20} color={colors.accent} />
            <View style={styles.grow}><Text style={styles.rowTitle}>{categoryName(group.id)}</Text>
              <Text style={styles.small}>{group.payments.length} payments{compare ? ' · ' + changeLabel(group.delta) : ''}</Text></View>
            <Text style={styles.amount}>{formatMoney(group.sum)}</Text>
            <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
          </Pressable>
          {open && <View style={styles.shareCard}>
            {group.payments.length ? <>
              {metric('Average personal spend per payment', formatMoney(Math.round(group.sum / group.payments.length)))}
              <Text style={styles.rowTitle}>Merchants</Text>
              {merchants.map(m => <Pressable accessibilityRole="button" key={m.name} onPress={() => { setMerchant(m.name === merchant ? null : m.name); setAllPayments(false); }} style={styles.optionRow}>
                <View style={styles.grow}><Text style={styles.rowTitle}>{m.name}</Text><Text style={styles.small}>{m.entries.length} payments · avg {formatMoney(Math.round(m.sum / m.entries.length))}</Text></View>
                <Text style={styles.amount}>{formatMoney(m.sum)}</Text>
              </Pressable>)}
              {control(allPayments ? 'Hide category payments' : group.id === 0 ? 'Review uncategorized payments' : 'View category payments', () => { setAllPayments(!allPayments); setMerchant(null); }, allPayments)}
              {selected && renderPayments(selected.entries)}
              {allPayments && renderPayments(group.payments)}
            </> : <Text style={styles.small}>No payments in this category during the selected period.</Text>}
          </View>}
        </View>;
      })}
    </View>

    <Text style={styles.heading}>Shared spending</Text>
    <View style={styles.panel}>
      <Text style={styles.rowTitle}>Activity · 1–{dayLabel(month, days)}</Text>
      {metric('You paid on shared bills', formatMoney(current.paid))}
      {metric('Your share of those bills', formatMoney(current.paid - current.covered))}
      {metric('You covered for friends', formatMoney(current.covered))}
      {metric('Repayments received', formatMoney(current.received))}
      {metric('Repayments you made', formatMoney(current.repaid))}
      {!!tag && <Text style={styles.small}>Repayments appear here when the repayment entry has this tag.</Text>}
      {[...current.friends.entries()].sort((a,b) => b[1].covered - a[1].covered || a[1].name.localeCompare(b[1].name)).map(([key, friend]) => {
        const person = peopleByKey.get(key);
        return <Pressable key={key} accessibilityRole="button" disabled={!person} onPress={() => person && openPerson(person.name)} style={styles.optionRow}>
          <View style={styles.grow}><Text style={styles.rowTitle}>{friend.name}</Text>
            <Text style={styles.small}>{[friend.covered && 'Covered ' + formatMoney(friend.covered), friend.received && 'Received back ' + formatMoney(friend.received), friend.repaid && 'Paid back ' + formatMoney(friend.repaid)].filter(Boolean).join(' · ')}</Text>
          </View>{person && <Icon name="chevron-right" size={18} color={colors.accent} />}
        </Pressable>;
      })}
    </View>
    <View style={styles.panel}>
      <Text style={styles.rowTitle}>Outstanding today · all friends and tags</Text>
      {metric('To collect', formatMoney(people.reduce((sum, p) => sum + Math.max(0, p.receivable), 0)))}
      {metric('To pay', formatMoney(people.reduce((sum, p) => sum + Math.max(0, p.payable), 0)))}
      {!!activeBalances.length && control(balancesOpen ? 'Hide balances by person' : 'Balances by person', () => setBalancesOpen(!balancesOpen), balancesOpen)}
      {balancesOpen && activeBalances.map(p => <Pressable key={p.name} accessibilityRole="button" onPress={() => openPerson(p.name)} style={styles.optionRow}>
        <View style={styles.grow}><Text style={styles.rowTitle}>{p.name}</Text>
          <Text style={styles.small}>{[p.receivable > 0 && 'To collect ' + formatMoney(p.receivable), p.payable > 0 && 'To pay ' + formatMoney(p.payable)].filter(Boolean).join(' · ')}</Text>
        </View><Icon name="chevron-right" size={18} color={colors.accent} />
      </Pressable>)}
    </View>
    {control(other ? 'Hide other activity' : 'View other activity', () => setOther(!other), other)}
    {other && <View style={styles.panel}>
      {metric('Credits', formatMoney(current.credits))}
      {metric('Refunds', formatMoney(current.refunds))}
      {metric('Money lent, including shared bills', formatMoney(current.lent + current.covered))}
      {metric('Money owed entries', formatMoney(current.owed))}
    </View>}
  </>;
}
