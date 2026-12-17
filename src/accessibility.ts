import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { formatMoney, type Entry } from './ledger';
import { paymentStatus } from './activityFilters';

export function useAccessibilityPreferences() {
  // Avoid starting an animation until Android reports the user's preference.
  const [reduceMotion, setReduceMotion] = useState(true);
  const [screenReader, setScreenReader] = useState(false);
  const [highContrast, setHighContrast] = useState(false);
  useEffect(() => {
    const events = [
      AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion),
      AccessibilityInfo.addEventListener('screenReaderChanged', setScreenReader),
      AccessibilityInfo.addEventListener('highTextContrastChanged', setHighContrast),
    ];
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
    void AccessibilityInfo.isScreenReaderEnabled().then(setScreenReader).catch(() => {});
    void AccessibilityInfo.isHighTextContrastEnabled().then(setHighContrast).catch(() => {});
    return () => events.forEach(event => event.remove());
  }, []);
  return { reduceMotion, screenReader, highContrast };
}

export function describePayment(entry: Entry, context: string, money: typeof formatMoney) {
  const status = paymentStatus(entry);
  const amount = entry.groupId && entry.personId && entry.kind !== 'repayment' ? 'Your share' : entry.kind === 'obligation' ? 'Money taken' : status !== 'Completed' ? status :
    entry.direction === 'credit' ? 'Received' : 'Paid';
  return [entry.personName || entry.merchant || entry.purpose || 'UPI payment',
    amount + ' ' + money(entry.amountPaise), context,
    entry.splitPaise > 0 && 'Your share ' + money(entry.amountPaise - entry.splitPaise)]
    .filter(Boolean).join(', ');
}
