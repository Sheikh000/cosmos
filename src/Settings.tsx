import { AccountPanel, type Account } from './Account';
import { useState, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { version } from '../package.json';
import { Icon, type IconName } from './icons';
import { monthLabel, type Coverage, type PayeeRule, type Snapshot, type ThemeChoice } from './ledger';
import { Transition } from './Transition';
import { MonthPicker } from './MonthPicker';
import { keyOf } from './spending';
import { useTheme } from './theme';

interface Props {
  account: Account;
  onAccountSubmit: () => void;
  coverage: Coverage;
  data: Snapshot;
  busy: boolean;
  month: string;
  onMonth: (key: string) => void;
  onCapture: (enabled: boolean) => void;
  onSmsPermissions: () => void;
  onScan: () => void;
  onPattern: (anchor: string, enabled: boolean) => void;
  onRule: (rule: PayeeRule, categoryId: number | null) => void;
  onCategories: () => void;
  onMonthly: () => void;
  onDeleted: () => void;
  onTypes: () => void;
  onBackup: (restore: boolean) => void;
  onExport: () => void;
  onImport: () => void;
}

const themes: Record<ThemeChoice, string> = { system: 'System', light: 'Light', dark: 'Dark' };

function RuleList({ data, busy, onRule }: Pick<Props, 'data' | 'busy' | 'onRule'>) {
  const { styles, colors } = useTheme();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState('');
  const rules = data.rules ?? [];
  const filtered = rules.filter(rule => keyOf(rule.key).includes(keyOf(query)));
  if (!rules.length) return <Text style={styles.body}>Choose a category on a payment, then turn on “Remember payee category” under Notes and more.</Text>;
  return <>
    <Text style={styles.small}>Changes apply to future matching payments. Existing transactions keep their categories.</Text>
    <TextInput style={styles.input} placeholder="Search payees" accessibilityLabel="Search payee rules"
      placeholderTextColor={colors.muted} value={query} onChangeText={setQuery} />
    {!filtered.length && <Text style={styles.small}>No matching payees.</Text>}
    {filtered.map(rule => {
      const id = rule.direction + ':' + rule.key;
      const name = rule.key.replace(/^payee:|^:/, '');
      const direction = rule.direction === 'credit' ? 'Received' : 'Paid';
      const category = data.categories.find(item => item.id === rule.categoryId);
      const open = editing === id;
      return <View key={id} style={styles.field}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.optionRow}
          onPress={() => setEditing(open ? '' : id)}>
          <View style={styles.grow}>
            <Text style={styles.rowTitle}>{name}</Text>
            <Text style={styles.small}>{direction} · {category?.name ?? 'Uncategorized'}</Text>
          </View>
          <Icon name={open ? 'chevron-up' : 'pencil-outline'} color={colors.accent} size={19} />
        </Pressable>
        {open && <>
          <View style={styles.wrap}>
            {data.categories.map(item => <Pressable key={item.id} accessibilityRole="button" disabled={busy}
              accessibilityState={{ selected: item.id === rule.categoryId, disabled: busy }}
              style={[styles.chip, item.id === rule.categoryId && styles.chipSelected]}
              onPress={() => { if (item.id !== rule.categoryId) onRule(rule, item.id); setEditing(''); }}>
              <Text style={[styles.small, item.id === rule.categoryId && styles.accent]}>{item.name}</Text>
            </Pressable>)}
          </View>
          <Pressable accessibilityRole="button" style={styles.button} disabled={busy} onPress={() =>
            Alert.alert('Remove payee rule?', direction + ' · ' + name + ' will no longer use this rule.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Remove', style: 'destructive', onPress: () => onRule(rule, null) },
            ])}>
            <Text style={[styles.buttonText, { color: colors.danger }]}>Remove rule</Text>
          </Pressable>
        </>}
      </View>;
    })}
  </>;
}

export function Settings({ account, onAccountSubmit, coverage, data, busy, month, onMonth, onCapture, onSmsPermissions, onScan, onPattern, onRule,
  onCategories, onMonthly, onDeleted, onTypes, onBackup, onExport, onImport }: Props) {
  const { styles, colors, choice, selectTheme } = useTheme();
  const [expanded, setExpanded] = useState('');
  const { lastSync } = coverage;
  const syncedAt = lastSync && new Date(lastSync.time).toLocaleString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
  });
  function group(title: string, children: ReactNode) {
    return <View style={local.group}>
      <Text style={[styles.small, styles.accent]} accessibilityRole="header">{title}</Text>
      <View style={styles.recentList}>{children}</View>
    </View>;
  }
  function row(icon: IconName, label: string, value: string, action: (() => void) | ReactNode) {
    const open = expanded === label;
    const direct = typeof action === 'function';
    return <View>
      <Pressable accessibilityRole="button" disabled={busy} accessibilityLabel={[label, value].filter(Boolean).join(', ')}
        accessibilityState={{ disabled: busy, expanded: direct ? undefined : open }}
        onPress={direct ? action : () => setExpanded(open ? '' : label)}
        style={({ pressed }) => [styles.entryMain, pressed && styles.pressed]}>
        <Icon name={icon} size={22} color={colors.accent} />
        <View style={[styles.grow, local.description]}>
          <Text style={styles.rowTitle}>{label}</Text>
          {!!value && <Text style={styles.small}>{value}</Text>}
        </View>
        <Icon name={direct ? 'chevron-right' : open ? 'chevron-up' : 'chevron-down'} size={20} color={colors.muted} />
      </Pressable>
      {!direct && open && <Transition><View style={local.detail}>{action}</View></Transition>}
    </View>;
  }
  function action(label: string, press: () => void) {
    return <Pressable accessibilityRole="button" disabled={busy} onPress={press}
      style={[styles.button, styles.primary, busy && styles.disabled]}>
      <Text style={[styles.buttonText, styles.primaryText]}>{label}</Text>
    </Pressable>;
  }

  return <>
    {__DEV__ && group('Pilot', row('account-circle-outline', 'Cosmos account', account.label, <AccountPanel account={account} onSubmit={onAccountSubmit} />))}
    {group('Appearance', row('theme-light-dark', 'Theme', themes[choice],
      <View accessibilityRole="radiogroup" style={styles.wrap}>
        {(Object.keys(themes) as ThemeChoice[]).map(mode => <Pressable key={mode} accessibilityRole="radio"
          accessibilityState={{ checked: mode === choice }} onPress={() => selectTheme(mode)}
          style={[styles.chip, mode === choice && styles.chipSelected]}>
          {mode === choice && <Icon name="check" size={16} color={colors.accent} />}
          <Text style={[styles.small, mode === choice && styles.accent]}>{themes[mode]}</Text>
        </Pressable>)}
      </View>))}
    {(coverage.smsBuild || data.patterns.length > 0) && group(coverage.smsBuild ? 'SMS & Automation' : 'Automation', <>
      {coverage.smsBuild && <>
        <Pressable accessibilityRole="switch" accessibilityLabel="Automatic SMS capture"
          accessibilityHint="Save UPI payments from new messages on this phone"
          accessibilityState={{ checked: coverage.capture, disabled: busy }} disabled={busy}
          onPress={() => onCapture(!coverage.capture)} style={styles.entryMain}>
          <Icon name="message-text-outline" size={22} color={colors.accent} />
          <View style={[styles.grow, local.description]}>
            <Text style={styles.rowTitle}>Automatic SMS capture</Text>
            <Text style={styles.small}>Save UPI payments from new messages on this phone.</Text>
          </View>
          <Switch accessible={false} pointerEvents="none" value={coverage.capture} disabled={busy}
            trackColor={{ true: colors.accent }} />
        </Pressable>
        {row('calendar-sync-outline', 'Sync transactions', lastSync
          ? `Last synced ${syncedAt} · ${monthLabel(lastSync.month)} · ${lastSync.added} added`
          : 'Choose a month to scan past messages', <>
          <Text style={styles.body}>Choose which payments to import. Scanning stays on this phone.</Text>
          <MonthPicker month={month} onChange={onMonth} />
          {action(busy ? 'Scanning…' : 'Sync now', onScan)}
        </>)}
        {row('shield-check-outline', 'SMS permissions',
          `Incoming SMS ${coverage.receive ? 'allowed' : 'off'} · History ${coverage.read ? 'allowed' : 'off'} · Manage in Android settings`,
          onSmsPermissions)}
      </>}
      {row('text-box-check-outline', 'Saved payment formats', String(data.patterns.length), <>
        <Text style={styles.small}>{data.patterns.length ? 'Choose which formats Cosmos uses to recognize payments.' :
          'When you paste an alert, Cosmos can remember eligible message formats.'}</Text>
        {data.patterns.map(pattern => <View key={pattern.anchor} style={styles.split}>
          <Text style={[styles.body, styles.grow]}>{pattern.anchor}</Text>
          <Switch accessibilityLabel={pattern.anchor} value={pattern.enabled} disabled={busy}
            onValueChange={enabled => onPattern(pattern.anchor, enabled)} />
        </View>)}
      </>)}
    </>)}
    {group('Organization', <>
      {row('repeat', 'Monthly reminders', data.monthly.length ? String(data.monthly.length) : 'Set up from an expense', onMonthly)}
      {row('shape-outline', 'Categories', String(data.categories.length), onCategories)}
      {row('format-list-bulleted-type', 'Custom transaction types', String(data.types.length), onTypes)}
      {row('account-cog-outline', 'Payee rules', String(data.rules?.length ?? 0), <RuleList data={data} busy={busy} onRule={onRule} />)}
    </>)}
    {group('Your data', <>
      {row('delete-restore', 'Recently deleted', data.recovery.length ? String(data.recovery.length) : 'Recover for 30 days', onDeleted)}
      {row('shield-lock-outline', 'Backup and restore', 'Encrypted', <>
        <Text style={styles.body}>Save your ledger and settings locally. Phone contact links stay on this device.</Text>
        {action('Create backup', () => onBackup(false))}
        <Pressable accessibilityRole="button" disabled={busy} style={styles.button} onPress={() => onBackup(true)}>
          <Text style={styles.buttonText}>Restore backup</Text>
        </Pressable>
      </>)}
      {row('file-export-outline', 'Export transactions', 'CSV', <>
        <Text style={styles.body}>Save transactions, friends, groups, member shares and settlements. Use a backup for rules, formats and settings.</Text>
        <Text style={styles.small}>The file contains financial details. Choose a private location.</Text>
        {action('Save CSV', onExport)}
      </>)}
      {row('file-import-outline', 'Import transactions', 'CSV', <>
        <Text style={styles.body}>Preview transactions, groups and skipped rows. Existing records stay in place.</Text>
        {action('Choose CSV', onImport)}
      </>)}
    </>)}
    {group('About', <>
      {row('shield-lock-outline', 'Privacy and storage', '', <>
        <Text style={styles.body}>Cosmos processes payments and stores your ledger on this phone. Clearing app data or uninstalling Cosmos erases the local ledger.</Text>
        <Text style={styles.body}>Contact links stay on this phone. Automatic name updates check linked contacts when Cosmos opens. Manage Contacts access in Android settings.</Text>
        <Text style={styles.body}>Backups are encrypted. CSV files are readable by anyone with access.</Text>
      </>)}
      {row('information-outline', 'About Cosmos', version,
        <Text style={styles.body}>Cosmos tracks UPI payments, personal spending and shared expenses offline. Amounts are in rupees and dates follow Indian Standard Time.</Text>)}
    </>)}
  </>;
}

const local = StyleSheet.create({
  group: { gap: 6, paddingTop: 6 },
  detail: { paddingHorizontal: 16, paddingBottom: 16, gap: 12 },
  description: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
});
