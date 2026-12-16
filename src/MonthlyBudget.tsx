import { useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Icon } from './icons';
import { ledger, monthLabel } from './ledger';
import { useTheme } from './theme';

export function MonthlyBudget({ month, spent }: { month: string; spent: number }) {
  const { styles, colors, hidden, money, reduceMotion } = useTheme();
  const [limit, setLimit] = useState(() => ledger.monthBudget?.(month) ?? 0);
  const [draft, setDraft] = useState<string>();
  const text = draft?.trim() ?? '';
  const paise = Math.round(Number(text) * 100);
  const valid = /^\d+(\.\d{1,2})?$/.test(text) && paise > 0 && Number.isSafeInteger(paise);
  const over = spent > limit;
  const close = () => setDraft(undefined);
  function save(value: number) {
    try {
      ledger.setMonthBudget(month, value);
      setLimit(value);
      close();
    } catch {
      Alert.alert('Budget could not be saved', 'Please try again.');
    }
  }
  if (hidden) return null;
  return <View style={local.outer}>
    <Pressable accessibilityRole="button" accessibilityHint="Edit monthly budget" style={local.control}
      onPress={() => setDraft(limit ? String(limit / 100) : '')}>
      <View style={styles.split}>
        <Text style={[styles.buttonText, local.light]}>{limit ? 'Budget · ' + money(limit) : 'Set monthly budget'}</Text>
        {limit > 0 && <Text style={[styles.small, { color: over ? '#FFD09C' : '#CEFAE8' }]}>
          {money(Math.abs(limit - spent))}{over ? ' over' : ' left'}
        </Text>}
        <Icon name={limit ? 'pencil-outline' : 'plus'} color="#CEFAE8" size={18} />
      </View>
      {limit > 0 && <View style={[styles.bar, local.track]}>
        <View style={[styles.barFill, { width: `${Math.min(100, spent / limit * 100)}%`,
          backgroundColor: over ? '#FFD09C' : '#90EBBF' }]} />
      </View>}
    </Pressable>
    <Modal visible={draft !== undefined} transparent animationType={reduceMotion ? 'none' : 'fade'} onRequestClose={close}>
      <View style={local.overlay}>
        <Pressable accessibilityLabel="Cancel" accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={close} />
        <View style={styles.panel}>
          <Text style={styles.heading}>{monthLabel(month)} budget</Text>
          <Text style={styles.small}>Spent {money(spent)} so far, including your share of split bills.</Text>
          <TextInput accessibilityLabel="Monthly budget in rupees" style={[styles.input, styles.balanceAmount]} autoFocus
            keyboardType="decimal-pad" value={draft} onChangeText={setDraft} placeholder="₹0" placeholderTextColor={colors.muted}
            onSubmitEditing={() => { if (valid) save(paise); }} />
          {!!text && !valid && <Text style={styles.error}>Enter a positive amount with up to two decimal places.</Text>}
          <View style={styles.split}>
            <Pressable style={styles.button} accessibilityRole="button" onPress={close}><Text style={styles.buttonText}>Cancel</Text></Pressable>
            <Pressable style={[styles.button, styles.primary, styles.grow, !valid && styles.disabled]} disabled={!valid}
              accessibilityRole="button" onPress={() => save(paise)}><Text style={[styles.buttonText, styles.primaryText]}>Save budget</Text></Pressable>
          </View>
          {limit > 0 && <Pressable style={styles.iconButton} accessibilityRole="button" onPress={() => save(0)}>
            <Text style={styles.error}>Remove budget</Text>
          </Pressable>}
        </View>
      </View>
    </Modal>
  </View>;
}

const local = StyleSheet.create({
  outer: { borderTopWidth: 1, borderColor: '#FFFFFF30', marginTop: 6 },
  control: { minHeight: 48, justifyContent: 'center', gap: 10, paddingTop: 10, paddingBottom: 4 },
  track: { backgroundColor: '#FFFFFF30' },
  light: { color: '#FFFFFF' },
  overlay: { flex: 1, backgroundColor: '#04141088', justifyContent: 'center', padding: 20 },
});
