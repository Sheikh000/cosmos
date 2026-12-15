import { createElement, type ComponentProps } from 'react';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';

// Interactive parents provide the name, not the icon font's private glyph.
export function Icon(props: ComponentProps<typeof MaterialCommunityIcons>) {
  return createElement(MaterialCommunityIcons, { accessible: false, importantForAccessibility: 'no', ...props });
}
export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export const categoryIcons = [
  ['Food', 'silverware-fork-knife'],
  ['Transport', 'train-car'],
  ['Groceries', 'basket-outline'],
  ['Bills', 'receipt-text-outline'],
  ['Shopping', 'shopping-outline'],
  ['Health', 'heart-pulse'],
  ['Entertainment', 'movie-open-outline'],
  ['Home', 'home-outline'],
  ['Travel', 'airplane'],
  ['Fuel', 'gas-station-outline'],
  ['Coffee', 'coffee-outline'],
  ['Pets', 'paw'],
  ['Learning', 'book-open-page-variant-outline'],
  ['Gifts', 'gift-outline'],
  ['Clothing', 'tshirt-crew-outline'],
  ['Fitness', 'dumbbell'],
  ['Music', 'music-note-outline'],
  ['Phone', 'cellphone'],
  ['Internet', 'wifi'],
  ['Work', 'briefcase-outline'],
  ['Family', 'account-group-outline'],
  ['Savings', 'piggy-bank-outline'],
  ['Utilities', 'lightning-bolt-outline'],
  ['General', 'shape-outline'],
  ['Dining out', 'food-fork-drink'],
  ['Takeaway', 'food-takeout-box-outline'],
  ['Bakery', 'bread-slice-outline'],
  ['Taxi', 'taxi'],
  ['Parking', 'parking'],
  ['Bicycle', 'bike'],
  ['Car repairs', 'car-wrench'],
  ['Medicine', 'pill'],
  ['Dental', 'tooth-outline'],
  ['Childcare', 'baby-face-outline'],
  ['Tuition', 'school-outline'],
  ['Games', 'gamepad-variant-outline'],
  ['Sports', 'basketball'],
  ['Books', 'bookshelf'],
  ['Streaming', 'television-play'],
  ['Garden', 'flower-outline'],
  ['Furniture', 'sofa-outline'],
  ['Laundry', 'washing-machine'],
  ['Haircut', 'content-cut'],
  ['Hotel', 'bed-outline'],
  ['Insurance', 'shield-check-outline'],
  ['Charity', 'hand-heart-outline'],
  ['Other', 'dots-horizontal'],
] as const satisfies readonly (readonly [string, IconName])[];

export function categoryIcon(value?: string): IconName {
  return categoryIcons.find(([, name]) => name === value)?.[1] ?? 'shape-outline';
}
