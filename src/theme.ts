import { useAccessibilityPreferences } from './accessibility';
import { formatMoney, ledger, type ThemeChoice } from './ledger';
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { StyleSheet, useColorScheme } from 'react-native';
import { useFonts } from 'expo-font';
import { Manrope_400Regular } from '@expo-google-fonts/manrope/400Regular';
import { Manrope_600SemiBold } from '@expo-google-fonts/manrope/600SemiBold';
import { Manrope_700Bold } from '@expo-google-fonts/manrope/700Bold';
import { Manrope_800ExtraBold } from '@expo-google-fonts/manrope/800ExtraBold';

export const ThemeContext = createContext<ReturnType<typeof useAppTheme> | null>(null);

export function useTheme() {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error('Missing Cosmos theme');
  return theme;
}

export function useAppTheme() {
  const [hidden, setHidden] = useState(() => ledger.amountsHidden?.() ?? false);
  const togglePrivacy = useCallback(() => {
    ledger.hideAmounts(!hidden);
    setHidden(!hidden);
  }, [hidden]);
  const money = useCallback((paise: number) => hidden ? '••••' : formatMoney(paise), [hidden]);
  const [choice, setChoice] = useState<ThemeChoice>(() => ledger.getTheme?.() ?? 'system');
  const selectTheme = useCallback((value: ThemeChoice) => {
    ledger.setTheme?.(value);
    setChoice(value);
  }, []);
  const reloadPreferences = useCallback(() => {
    setHidden(ledger.amountsHidden());
    setChoice(ledger.getTheme());
  }, []);
  const system = useColorScheme();
  const night = choice === 'system' ? system === 'dark' : choice === 'dark';
  const { reduceMotion, screenReader, highContrast } = useAccessibilityPreferences();
  const colors = useMemo(() => {
    const palette = night ? dark : light;
    if (!highContrast) return palette;
    return { ...palette, muted: palette.text, line: palette.muted,
      accent: night ? '#98FBDC' : '#005441', warning: night ? '#FFE0A3' : '#713900' };
  }, [night, highContrast]);
  const [loaded] = useFonts({
    Manrope400: Manrope_400Regular, Manrope600: Manrope_600SemiBold,
    Manrope700: Manrope_700Bold, Manrope800: Manrope_800ExtraBold,
  });
  const styles = useMemo(() => makeStyles(colors, loaded), [colors, loaded]);
  return useMemo(() => ({ hidden, togglePrivacy, reloadPreferences, money, night, colors, styles, choice, selectTheme, reduceMotion, screenReader }),
    [hidden, togglePrivacy, reloadPreferences, money, night, colors, styles, choice, selectTheme, reduceMotion, screenReader]);
}

const light = {
  bg: '#F3F6F5', surface: '#FFFFFF', text: '#15231F', muted: '#61706B',
  accent: '#006F5C', accentText: '#FFFFFF', line: '#DFE7DF', soft: '#E1F2EC', danger: '#B54738', warning: '#925300',
};
const dark: typeof light = {
  bg: '#101715', surface: '#192420', text: '#EFF5F0', muted: '#B5C6BF',
  accent: '#69DBB5', accentText: '#10251A', line: '#37453C', soft: '#2A3B31', danger: '#FF9585', warning: '#FFCB73',
};

function makeStyles(c: typeof light, loaded: boolean) {
  const face = (weight: 400 | 600 | 700 | 800) => loaded
    ? { fontFamily: 'Manrope' + weight }
    : { fontWeight: weight };
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: c.bg },
    grow: { flex: 1 },
    header: { backgroundColor: c.surface, borderBottomColor: c.line, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 6 },
    brand: { flexShrink: 1, flexDirection: 'row', gap: 10, alignItems: 'center' },
    brandMark: { width: 34, height: 34 },
    wordmark: { color: c.text, fontSize: 25, ...face(800), letterSpacing: -0.7 },
    page: { paddingHorizontal: 18, paddingTop: 10, paddingBottom: 32, gap: 14 },
    welcome: { flexGrow: 1, justifyContent: 'center', alignSelf: 'center', width: '100%', maxWidth: 520, paddingVertical: 36, gap: 18 },
    welcomeTitle: { color: c.text, ...face(800), fontSize: 32, letterSpacing: -1 },
    welcomeMark: { width: 68, height: 68, marginBottom: 12 },
    pageTitle: { flexShrink: 1, color: c.text, fontSize: 26, ...face(700), letterSpacing: -1 },
    filterRail: { alignItems: 'center', gap: 8 },
    dayLabel: { color: c.muted, ...face(600), fontSize: 13, paddingTop: 6, paddingBottom: 8 },
    emptyState: { padding: 20, borderRadius: 18, gap: 8, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line },
    spendingCard: { backgroundColor: c.surface, paddingHorizontal: 18, paddingBottom: 16, paddingTop: 4, borderRadius: 20, gap: 6 },
    recentList: { backgroundColor: c.surface, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: c.line },
    recentDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line },
    spendingAmount: { color: c.text, fontSize: 40, ...face(700), letterSpacing: -1, fontVariant: ['tabular-nums'] },
    heading: { color: c.text, fontSize: 19, ...face(800), letterSpacing: -0.4, flexShrink: 1 },
    month: { color: c.text, fontSize: 16, ...face(600), flexShrink: 1 },
    body: { ...face(400), color: c.muted, fontSize: 16, lineHeight: 23 },
    small: { ...face(400), color: c.muted, fontSize: 14, lineHeight: 19, flexShrink: 1 },
    hero: { backgroundColor: c.soft, padding: 22, borderRadius: 24, gap: 4 },
    heroLabel: { color: c.accent, fontSize: 15, ...face(600) },
    balanceAmount: { color: c.text, fontSize: 22, ...face(700), fontVariant: ['tabular-nums'] },
    heroAmount: { color: c.text, fontSize: 40, ...face(700), fontVariant: ['tabular-nums'] },
    amount: { color: c.text, fontSize: 16, ...face(700), fontVariant: ['tabular-nums'], flexShrink: 1 },
    rowTitle: { color: c.text, fontSize: 16, ...face(700), flexShrink: 1 },
    monthBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center', flexShrink: 1 },
    split: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
    entry: { backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.line },
    entryMain: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 15, gap: 12, minHeight: 70 },
    categoryBadge: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
    iconLabel: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
    shareCard: { padding: 12, gap: 8, backgroundColor: c.bg, borderRadius: 14 },
    panel: { padding: 18, borderRadius: 20, backgroundColor: c.surface, gap: 12 },
    button: { flexDirection: 'row', gap: 7, minHeight: 48, minWidth: 48, paddingHorizontal: 14, paddingVertical: 8, justifyContent: 'center', alignItems: 'center', borderRadius: 14, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface },
    buttonText: { flexShrink: 1, color: c.text, fontSize: 15, ...face(600) },
    primary: { minHeight: 52, backgroundColor: c.accent, borderColor: c.accent },
    primaryText: { color: c.accentText },
    accent: { color: c.accent, ...face(700) },
    pressed: { opacity: 0.75 },
    disabled: { opacity: 0.45 },
    chip: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, paddingHorizontal: 14, paddingVertical: 8, justifyContent: 'center', borderRadius: 20, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface },
    chipSelected: { backgroundColor: c.soft, borderColor: c.accent },
    navigation: { flexDirection: 'row', borderTopWidth: 1, borderColor: c.line, backgroundColor: c.surface, padding: 6, gap: 3 },
    navButton: { flex: 1, minWidth: 48, minHeight: 57, gap: 3, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
    iconButton: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
    addButton: { width: 52, height: 52, borderRadius: 18, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
    navActive: { backgroundColor: c.soft },
    navText: { ...face(600), color: c.muted, fontSize: 12, textAlign: 'center' },
    barRow: { gap: 7, minHeight: 48 },
    bar: { height: 8, borderRadius: 6, backgroundColor: c.line, overflow: 'hidden' },
    barFill: { height: 8, borderRadius: 6 },
    notice: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, elevation: 5, width: '94%', padding: 12, borderRadius: 14 },
    optionRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 12, paddingHorizontal: 12, borderRadius: 12 },
    error: { color: c.danger, fontSize: 15 },
    sheetHeader: { backgroundColor: c.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 18, paddingVertical: 8 },
    formActions: { paddingHorizontal: 18, paddingVertical: 8, gap: 8, borderTopWidth: 1, borderColor: c.line, backgroundColor: c.surface },
    sheetContent: { padding: 18, paddingTop: 16, paddingBottom: 36, gap: 16 },
    field: { gap: 6 },
    input: { ...face(400), color: c.text, fontSize: 16, borderWidth: 1, borderColor: c.muted, borderRadius: 12, backgroundColor: c.surface, padding: 12, minHeight: 48 },
    multiline: { minHeight: 84, textAlignVertical: 'top' },
    iconOption: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface },
    swatch: { alignItems: 'center', justifyContent: 'center', width: 48, height: 48, borderRadius: 24, borderWidth: 4 },
  });
}

export type InsightStyles = ReturnType<typeof makeStyles>;
export type InsightColors = typeof light;
