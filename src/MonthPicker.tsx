import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Icon } from './icons';
import { dateKey, monthLabel, moveMonth } from './ledger';
import { useTheme } from './theme';

export function MonthPicker({ month, onChange }: { month: string; onChange: (key: string) => void }) {
  const { colors, styles, reduceMotion } = useTheme();
  const [year, setYear] = useState<number>();
  const current = dateKey(Date.now()).slice(0, 7);
  const close = () => setYear(undefined);
  function choose(key: string) {
    onChange(key);
    close();
  }
  function arrow(next: boolean, unit: 'month' | 'year') {
    const disabled = next ? (unit === 'month' ? month >= current : year === Number(current.slice(0, 4)))
      : (unit === 'month' ? month <= '1000-01' : year === 1000);
    const delta = next ? 1 : -1;
    return <Pressable accessibilityRole="button" accessibilityLabel={(next ? 'Next ' : 'Previous ') + unit}
      accessibilityState={{ disabled }} disabled={disabled} style={[styles.iconButton, disabled && styles.disabled]}
      onPress={() => unit === 'month' ? choose(moveMonth(month, delta)) : setYear(Number(year) + delta)}>
      <Icon name={next ? 'chevron-right' : 'chevron-left'} size={24} color={colors.text} />
    </Pressable>;
  }
  return <View style={styles.monthBar}>
    <Pressable accessibilityRole="button" accessibilityLabel={'Change month, ' + monthLabel(month)}
      style={[styles.iconLabel, local.trigger]} onPress={() => setYear(Number(month.slice(0, 4)))}>
      <Text style={styles.month}>{monthLabel(month)}</Text>
      <Icon name="chevron-down" size={20} color={colors.accent} />
    </Pressable>
    <View style={local.arrows}>{arrow(false, 'month')}{arrow(true, 'month')}</View>
    {year !== undefined && <Modal transparent animationType={reduceMotion ? 'none' : 'fade'} onRequestClose={close}>
      <View style={local.overlay}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close calendar" onPress={close} style={StyleSheet.absoluteFill} />
        <View style={[styles.panel, local.dialog]}>
          <ScrollView>
            <View style={styles.split}>
              {arrow(false, 'year')}<Text accessibilityLiveRegion="polite" accessibilityRole="header" style={styles.heading}>{year}</Text>{arrow(true, 'year')}
            </View>
            <View style={local.grid}>
              {Array.from({ length: 12 }, (_, i) => {
                const key = year + '-' + String(i + 1).padStart(2, '0');
                const label = monthLabel(key);
                return <Pressable key={key} accessibilityRole="button" accessibilityLabel={label}
                  accessibilityState={{ selected: key === month, disabled: key > current }}
                  disabled={key > current} onPress={() => choose(key)}
                  style={[styles.iconButton, local.cell, key === month && styles.navActive, key > current && styles.disabled]}>
                  <Text style={[styles.buttonText, key === month && styles.accent]}>{label.slice(0, 3)}</Text>
                </Pressable>;
              })}
            </View>
            <View style={styles.split}>
              <Pressable accessibilityRole="button" style={styles.iconButton} onPress={close}><Text style={styles.body}>Cancel</Text></Pressable>
              <Pressable accessibilityRole="button" style={styles.iconButton} onPress={() => choose(current)}>
                <Text style={[styles.buttonText, styles.accent]}>This month</Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>}
  </View>;
}

const local = StyleSheet.create({
  trigger: { minHeight: 48 },
  arrows: { flexDirection: 'row' },
  overlay: { flex: 1, backgroundColor: '#06171180', justifyContent: 'center', alignItems: 'center', padding: 20 },
  dialog: { width: '100%', maxWidth: 400, maxHeight: '90%' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginVertical: 12 },
  cell: { width: '33.33%' },
});
