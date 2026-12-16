import { useState } from 'react';
import { Alert, Keyboard, Pressable, Text, TextInput, View } from 'react-native';
import { ledger, type BackupPreview } from './ledger';
import { useTheme } from './theme';

export function Backup({ restore, busy, run, finish, onFocus }: {
  restore: boolean; busy: boolean; run: (operation: () => Promise<void>) => Promise<void>;
  finish: (restored: boolean) => Promise<void>; onFocus: () => void;
}) {
  const { styles, colors, hidden } = useTheme();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [preview, setPreview] = useState<BackupPreview>();
  const disabled = busy || (!preview && (!password || (!restore && (password.trim().length < 10 || password !== repeat))));
  const label = preview ? 'Replace current data' : restore ? 'Choose backup to preview' : 'Save encrypted backup';

  async function choose() {
    Keyboard.dismiss();
    if (restore) {
      const result = await ledger.previewBackup(password);
      if (result) {
        setPassword('');
        setPreview(result);
      }
    } else if (await ledger.exportBackup(password)) {
      await finish(false);
    }
  }

  function submit() {
    if (!preview) { void run(choose); return; }
    Alert.alert('Replace all current data?', 'Changes made since this backup will be lost. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Replace and restore', style: 'destructive', onPress: () => { void run(async () => {
        try { await ledger.restoreBackup(preview.token); }
        finally { setPreview(undefined); }
        await finish(true);
      }); } },
    ]);
  }

  function field(title: string, value: string, change: (text: string) => void) {
    return <View style={styles.field}>
      <Text style={styles.rowTitle}>{title}</Text>
      <TextInput accessibilityLabel={title} style={styles.input} secureTextEntry autoCapitalize="none"
        autoCorrect={false} editable={!busy} value={value} onChangeText={change} onFocus={onFocus} />
    </View>;
  }

  return <>
    {preview ? <View style={styles.panel} accessibilityLiveRegion="polite">
      <Text style={styles.heading}>Backup from {preview.date}</Text>
      <Text style={styles.body}>Transactions · {preview.current} now → {preview.entries} after restore</Text>
      <Text style={styles.body}>{preview.groups} groups · {preview.groupEvents} group expenses and settlements</Text>
      <Text style={styles.body}>{preview.friends} friend and linked account records · {preview.budgets} monthly budgets</Text>
      <Text style={styles.body}>This replaces your ledger, monthly reminders, recently deleted items, rules, formats and preferences. You’ll need to relink phone contacts. To add records instead, import a CSV.</Text>
      {hidden && !preview.hidden && <Text style={styles.error}>This backup will make amounts visible.</Text>}
    </View> : <>
      <Text style={styles.body}>{restore
        ? 'Enter the password you used to save the backup. Choose a file from this Cosmos variant to review it before restoring.'
        : 'Save your ledger, friends, groups, budgets, rules, payment formats and preferences in one private file.'}</Text>
      {field('Backup password', password, setPassword)}
      {!restore && <>
        <Text style={styles.small}>Use at least 10 characters. Keep this password safe. Cosmos cannot recover it.</Text>
        {field('Confirm password', repeat, setRepeat)}
        {!!repeat && password !== repeat && <Text style={styles.error}>Passwords don’t match.</Text>}
      </>}
    </>}
    <Pressable accessibilityRole="button" accessibilityState={{ disabled, busy }} disabled={disabled}
      style={({ pressed }) => [styles.button, styles.primary, preview && { backgroundColor: colors.danger, borderColor: colors.danger },
        disabled && styles.disabled, pressed && styles.pressed]} onPress={submit}>
      <Text style={[styles.buttonText, styles.primaryText]}>{busy ? 'Working…' : label}</Text>
    </Pressable>
  </>;
}
