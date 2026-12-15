import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon, categoryIcon } from './icons';
import { formatMoney, type Category, type Entry } from './ledger';
import { merchantsFor, type summarize } from './spending';
import { useTheme } from './theme';

type Summary = ReturnType<typeof summarize>;
type Payments = (entries: Entry[]) => ReactNode;

function percent(amount: number, total: number) {
  if (!total) return '0%';
  const value = amount / total * 100;
  if (value > 0 && value < 1) return '<1%';
  if (value > 99 && value < 100) return '>99%';
  return Math.round(value) + '%';
}

function paymentCount(count: number) {
  return count + (count === 1 ? ' payment' : ' payments');
}

function MerchantList({ payments, renderPayments }: { payments: Entry[]; renderPayments: Payments }) {
  const { styles, colors } = useTheme();
  const [selected, setSelected] = useState('');
  const [all, setAll] = useState(false);
  const merchants = useMemo(() => merchantsFor(payments), [payments]);
  return <>
    {(all ? merchants : merchants.slice(0, 5)).map(item => {
      const open = selected === item.name;
      return <View key={item.name} style={local.stack}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.optionRow}
          onPress={() => setSelected(open ? '' : item.name)}>
          <View style={styles.grow}>
            <Text style={styles.rowTitle}>{item.name}</Text>
            <Text style={styles.small}>{paymentCount(item.entries.length)} · Avg {formatMoney(Math.round(item.sum / item.entries.length))}</Text>
          </View>
          <Text style={styles.amount}>{formatMoney(item.sum)}</Text>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} color={colors.muted} size={18} />
        </Pressable>
        {open && renderPayments(item.entries)}
      </View>;
    })}
    {merchants.length > 5 && <Pressable accessibilityRole="button" style={styles.iconButton}
      onPress={() => { setAll(!all); setSelected(''); }}>
      <Text style={[styles.buttonText, styles.accent]}>{all ? 'Show top five' : 'All merchants (' + merchants.length + ')'}</Text>
    </Pressable>}
  </>;
}

export function Disclosure({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  const { styles, colors } = useTheme();
  const [open, setOpen] = useState(false);
  return <View style={styles.panel}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} style={[styles.split, local.toggle]}
      onPress={() => setOpen(!open)}>
      <View style={styles.grow}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.small}>{subtitle}</Text>
      </View>
      <Icon name={open ? 'chevron-up' : 'chevron-down'} size={22} color={colors.accent} />
    </Pressable>
    {open && children}
  </View>;
}

export function SpendingBreakdown({ current, prior, categories, baseline, renderPayments }: {
  current: Summary; prior: Summary; categories: Category[]; baseline: string; renderPayments: Payments;
}) {
  const { styles, colors } = useTheme();
  const [changes, setChanges] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [expanded, setExpanded] = useState<number>();
  const [showPayments, setShowPayments] = useState(false);
  const compare = prior.count > 0;
  const payments = useMemo(() => [...current.paymentsByDay.values()].flat(), [current]);
  const lookup = new Map(categories.map(item => [item.id, item]));
  const ids = new Set([...current.categories.keys(), ...prior.categories.keys()]);
  const groups = [...ids].map(id => {
    const category = lookup.get(id);
    const now = current.categories.get(id);
    const sum = now?.sum ?? 0;
    const before = prior.categories.get(id)?.sum ?? 0;
    return { id, category, name: category?.name ?? 'Uncategorized', sum, before, delta: sum - before, entries: now?.payments ?? [] };
  });
  const top = groups.filter(group => group.entries.length).sort((a, b) => b.sum - a.sum || a.name.localeCompare(b.name));
  const moves = groups.filter(group => group.delta !== 0).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.name.localeCompare(b.name));
  const byChange = compare && changes && moves.length > 0;
  const ranked = byChange ? moves : top;
  const biggest = moves[0];
  const observation = compare && biggest ?
    'You spent ' + formatMoney(Math.abs(biggest.delta)) + (biggest.delta > 0 ? ' more on ' : ' less on ') +
      biggest.name + ' compared with ' + baseline + '.' :
    compare ? 'Spending stayed the same in every category.' :
    top.length ? top[0].name + ' accounted for ' + percent(top[0].sum, current.total) + ' of your spending.' : '';
  function select(id?: number) {
    setExpanded(id);
    setShowPayments(false);
  }

  return <>
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.heading}>Where your money went</Text>
      {!!observation && <View style={[local.note, { backgroundColor: colors.soft }]}>
        <Icon name="lightbulb-outline" color={colors.accent} size={20} />
        <Text style={[styles.body, styles.grow, { color: colors.text }]}>{observation}</Text>
      </View>}
      {compare && moves.length > 0 && <View style={styles.wrap}>
        {[false, true].map(value => <Pressable key={String(value)} accessibilityRole="button"
          accessibilityState={{ selected: value === byChange }} style={[styles.chip, value === byChange && styles.chipSelected]}
          onPress={() => { setChanges(value); setShowAll(false); select(); }}>
          <Text style={[styles.small, value === byChange && styles.accent]}>{value ? 'Biggest changes' : 'Top spending'}</Text>
        </Pressable>)}
      </View>}
      {!ranked.length && <Text style={styles.body}>No expenses for this selection.</Text>}
      {(showAll ? ranked : ranked.slice(0, 5)).map(group => {
        const open = group.id === expanded;
        const amount = byChange ? Math.abs(group.delta) : group.sum;
        const fraction = amount / Math.max(1, byChange ? Math.abs(biggest.delta) : current.total);
        const color = group.category?.color ?? colors.accent;
        return <View key={group.id} style={local.stack}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} style={local.category}
            onPress={() => select(open ? undefined : group.id)}>
            <View style={styles.split}>
              <View style={[styles.categoryBadge, { backgroundColor: color + '24' }]}>
                <Icon name={categoryIcon(group.category?.icon)} color={colors.accent} size={21} />
              </View>
              <View style={styles.grow}>
                <Text style={styles.rowTitle}>{group.name}</Text>
                <Text style={styles.small}>{byChange ? formatMoney(group.before) + ' → ' + formatMoney(group.sum) : paymentCount(group.entries.length)}</Text>
              </View>
              <View style={local.numbers}>
                <Text style={styles.amount}>{byChange ? (group.delta > 0 ? '+' : '−') : ''}{formatMoney(amount)}</Text>
                {!byChange && <Text style={styles.small}>{percent(amount, current.total)}</Text>}
              </View>
              <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
            </View>
            <View style={[styles.bar, { backgroundColor: colors.line }]}>
              <View style={[styles.barFill, { backgroundColor: color, width: `${fraction * 100}%`, minWidth: 2 }]} />
            </View>
          </Pressable>
          {open && <View style={styles.shareCard}>
            {compare && <Text style={styles.small}>{baseline} · {formatMoney(group.before)}</Text>}
            {group.entries.length ? <>
              <Text style={styles.body}>Average per payment · {formatMoney(Math.round(group.sum / group.entries.length))}</Text>
              <Text style={styles.rowTitle}>Merchants</Text>
              <MerchantList payments={group.entries} renderPayments={renderPayments} />
              <Pressable accessibilityRole="button" style={styles.button} accessibilityState={{ expanded: showPayments }}
                onPress={() => setShowPayments(!showPayments)}>
                <Text style={styles.buttonText}>{showPayments ? 'Hide payments' : 'View category payments'}</Text>
              </Pressable>
              {showPayments && renderPayments(group.entries)}
            </> : <Text style={styles.small}>No payments this period.</Text>}
          </View>}
        </View>;
      })}
      {ranked.length > 5 && <Pressable accessibilityRole="button" style={styles.iconButton}
        onPress={() => { setShowAll(!showAll); select(); }}>
        <Text style={[styles.buttonText, styles.accent]}>{showAll ? 'Show top five' :
          (byChange ? 'All changes' : 'All categories') + ' (' + ranked.length + ')'}</Text>
      </Pressable>}
    </View>
    {current.count > 0 && <Disclosure title="Top merchants" subtitle={paymentCount(current.count) + ' · Your share only'}>
      <MerchantList payments={payments} renderPayments={renderPayments} />
    </Disclosure>}
  </>;
}

const local = StyleSheet.create({
  toggle: { minHeight: 48 },
  stack: { gap: 8 },
  category: { paddingVertical: 4, gap: 8 },
  numbers: { alignItems: 'flex-end', maxWidth: '38%' },
  note: { flexDirection: 'row', gap: 10, borderRadius: 14, padding: 12 },
});
