import { useState } from 'react';
import { Alert, FlatList, Pressable, Text, View } from 'react-native';
import { Icon } from './icons';
import { dateKey, ledger, monthLabel, type Scan, type Snapshot } from './ledger';
import { useTheme } from './theme';

const day = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const clock = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
type Actions = { busy: boolean; run: (work: () => Promise<void>) => Promise<void>; refresh: () => Promise<void> };

function Action({ label, press, busy, danger, primary }: {
  label: string; press: () => void; busy: boolean; danger?: boolean; primary?: boolean;
}) {
  const { styles, colors } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={press}
    style={({ pressed }) => [styles.button, primary && styles.primary, pressed && styles.pressed, busy && styles.disabled]}>
    <Text style={[styles.buttonText, primary && styles.primaryText, danger && { color: colors.danger }]}>{label}</Text>
  </Pressable>;
}

export function SmsReview({ scan, busy, apply }: { scan: Scan; busy: boolean; apply: (indices: number[]) => void }) {
  const { styles, colors, money } = useTheme();
  const [excluded, setExcluded] = useState(new Set<number>());
  const count = scan.rows.length - excluded.size;
  const indices = () => scan.rows.map((_, i) => i);
  return <>
    <FlatList data={scan.rows} extraData={excluded} contentContainerStyle={styles.sheetContent}
      ListHeaderComponent={<View style={styles.field}>
        <Text style={styles.rowTitle}>{monthLabel(scan.month)} · {scan.checked} SMS checked</Text>
        <Text style={styles.body}>{scan.duplicates} duplicate alerts skipped or combined</Text>
        {!!scan.unparsed && <Text style={styles.small}>{scan.unparsed} possible alerts unreadable. Paste them individually to review.</Text>}
        {!!scan.rows.length && <Action label={count ? 'Deselect all' : 'Select all'} busy={busy}
          press={() => setExcluded(new Set(count ? indices() : []))} />}
      </View>}
      ListEmptyComponent={<Text style={styles.body}>No new payments or updates found.</Text>}
      renderItem={({ item, index }) => {
        const checked = !excluded.has(index);
        return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked, disabled: busy }} disabled={busy}
          style={styles.optionRow} onPress={() => {
            const next = new Set(excluded);
            if (checked) next.add(index); else next.delete(index);
            setExcluded(next);
          }}>
          <Icon name={checked ? 'checkbox-marked' : 'checkbox-blank-outline'} color={checked ? colors.accent : colors.muted} size={24} />
          <View style={styles.grow}>
            <Text style={styles.rowTitle}>{item.merchant || item.bank || 'UPI payment'}</Text>
            <Text style={styles.body}>{item.direction === 'credit' ? 'Credit' : 'Debit'} · {money(item.amountPaise)}</Text>
            <Text style={styles.small}>{[day.format(item.time), item.timeBasis !== 'date' && clock.format(item.time),
              item.kind !== 'payment' && item.kind, item.status !== 'posted' && item.status, item.update && 'Update existing'].filter(Boolean).join(' · ')}</Text>
          </View>
        </Pressable>;
      }} />
    <View style={styles.formActions}>
      <Action primary busy={busy || (!!scan.rows.length && !count)} label={busy ? 'Saving…' : scan.rows.length ? 'Import selected (' + count + ')' : 'Finish sync'}
        press={() => apply(indices().filter(i => !excluded.has(i)))} />
    </View>
  </>;
}

export function DeletedList({ rows, busy, run, refresh }: Actions & { rows: Snapshot['recovery'] }) {
  const { styles, money } = useTheme();
  return <FlatList data={rows} keyExtractor={item => String(item.id)} contentContainerStyle={styles.sheetContent}
    ListHeaderComponent={<Text style={styles.body}>Restore for 30 days. Cosmos keeps deleted records for duplicate protection.</Text>}
    ListEmptyComponent={<Text style={styles.small}>No recently deleted transactions.</Text>}
    renderItem={({ item }) => {
      const name = item.personName || item.merchant || item.purpose || 'Payment';
      const change = (restore: boolean) => { void run(async () => {
        await ledger.resolveDeletion(item.id, restore);
        await refresh();
      }); };
      return <View style={styles.panel}>
        <Text style={styles.rowTitle}>{name} · {money(item.amountPaise)}</Text>
        <Text style={styles.small}>{day.format(item.time)} · {item.classification} · {item.direction}</Text>
        <Text style={styles.small}>Recover until {day.format(item.expires)}, {clock.format(item.expires)}</Text>
        <View style={styles.wrap}>
          <Action label="Restore" busy={busy} press={() => change(true)} />
          <Action danger label="Delete permanently" busy={busy} press={() =>
            Alert.alert('End recovery for ' + name + '?', 'You cannot restore this transaction here again. Its duplicate protection record remains.', [
              { text: 'Cancel', style: 'cancel' }, { text: 'Delete permanently', style: 'destructive', onPress: () => change(false) },
            ])} />
        </View>
      </View>;
    }} />;
}

export function MonthlyList({ rows, busy, run, refresh }: Actions & { rows: Snapshot['monthly'] }) {
  const { styles, money, colors } = useTheme();
  const [open, setOpen] = useState<number>();
  return <FlatList data={rows} keyExtractor={item => String(item.seed)} contentContainerStyle={styles.sheetContent}
    ListHeaderComponent={<Text style={styles.body}>{rows.length
      ? 'Choose a reminder to match a payment, record an expense or skip a month.'
      : 'Open a completed, unshared expense with a payee. Tap the three dots and choose “Remind me monthly”.'}</Text>}
    ListEmptyComponent={<Text style={styles.small}>No reminders yet. Nothing is recorded automatically.</Text>}
    renderItem={({ item }) => {
      const expanded = open === item.seed;
      const due = day.format(new Date(item.due));
      const title = item.name + ' · ' + money(item.paise);
      function decide(action: 'stop' | 'skip' | 'link' | 'paid', message: string, id = 0) {
        const label = { stop: 'Stop reminder', skip: 'Skip month', link: 'Use payment', paid: 'Record expense' }[action];
        Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: label, onPress: () => { void run(async () => {
          try {
            await ledger.decideMonthly(item.seed, item.due, action, action === 'link' ? [id] : item.matches.map(row => row.id));
            setOpen(undefined);
          } finally { await refresh(); }
        }); } }]);
      }
      return <View style={styles.panel}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }} style={styles.optionRow}
          onPress={() => setOpen(expanded ? undefined : item.seed)}>
          <View style={styles.grow}>
            <Text style={styles.rowTitle}>{title}</Text>
            <Text style={[styles.small, item.due <= dateKey(Date.now()) && styles.accent]}>Due {due}{item.matches.length ? ' · Possible payment found' : ''}</Text>
          </View>
          <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={22} color={colors.accent} />
        </Pressable>
        {expanded && <>
          {!!item.matches.length && <Text style={styles.body}>Payments for the same amount today or within a week of the due date. Select one to avoid adding it twice.</Text>}
          {item.matches.map(match => <Action key={match.id} busy={busy} label={(match.merchant || 'Payment') + ' · ' + day.format(match.time)}
            press={() => decide('link', 'Use ' + (match.merchant || 'this payment') + ' from ' + day.format(match.time) + ' for ' + due + '? No expense will be added.', match.id)} />)}
          <Action primary={!item.matches.length} busy={busy} label={item.matches.length ? 'Record a separate payment' : 'Mark paid today'}
            press={() => decide('paid', 'Add a new expense dated today for the payment due ' + due + '?')} />
          <View style={styles.wrap}>
            <Action busy={busy} label="Skip month" press={() => decide('skip', 'Skip ' + due + ' without recording a payment?')} />
            <Action busy={busy} label="Stop reminder" press={() => decide('stop', 'Remove this reminder? All payments stay in the ledger.')} />
          </View>
        </>}
      </View>;
    }} />;
}
