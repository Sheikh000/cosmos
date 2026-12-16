import { requireNativeModule } from 'expo';

export type Classification = 'expense' | 'income' | 'lent' | 'owed' | 'transfer';
export type Direction = 'debit' | 'credit';

export interface Payment {
  amountPaise: number;
  direction: Direction;
  status: 'posted' | 'pending' | 'failed';
  kind: 'payment' | 'refund' | 'reversal' | 'obligation' | 'repayment';
  time: number;
  timeBasis: 'payment' | 'date' | 'received';
  merchant: string | null;
  bank: string | null;
  account: string | null;
  reference: string | null;
}

export interface Entry extends Payment {
  groupId?: string;
  groupEventId?: string;
  groupPaidBy?: string;
  upi?: boolean;
  paymentKey?: string | null;
  shares: { friendId: string; name: string; paise: number }[];
  splitPaise: number;
  id: number;
  classification: Classification;
  customTypeId: number | null;
  categoryId: number | null;
  purpose: string;
  notes: string;
  tags: string;
  review: boolean;
  reversed: boolean;
  personName: string | null;
  personId: string | null;
}

export interface Category {
  id: number;
  name: string;
  color: string;
  icon: string;
}

export interface TransactionType {
  id: number;
  name: string;
  classification: Classification;
}

export interface EntryDetails {
  classification: Classification;
  customTypeId: number | null;
  categoryId: number | null;
  purpose: string;
  notes: string;
  tags: string;
  remember: boolean;
}

export interface ManualEntry {
  friendName?: string;
  friendId?: string;
  shares?: { friendId?: string; name: string; amount: string }[];
  amount: string;
  direction: Direction;
  merchant: string;
  date: string;
  details: EntryDetails;
}

export interface FriendChange {
  action: 'profile' | 'archive' | 'restore' | 'reminder' | 'remember' | 'forget' | 'merge' | 'move' | 'link' | 'unlink';
  nickname?: string;
  reminder?: string;
  owner: string;
  target?: string;
  name?: string;
  ids?: number[];
}

export interface ContactPreview {
  token: string; name: string; number: string; existing: string;
}
export interface FriendIdentity { id: string; name: string }
export interface PersonBalance {
  contactNumber: string;
  contactMissing: boolean;
  contactNumbers: string[];
  previousNames: string[];
  id: string;
  fullName: string;
  nickname: string;
  archived: boolean;
  reminder: string;
  paymentKeys: string[];
  aliases: { fullName: string; name: string; id: string; direct: boolean }[];
  grossReceive: number;
  grossPay: number;
  name: string;
  receivable: number;
  payable: number;
  entries: Entry[];
}

export interface RepaymentDraft {
  friendId: string;
  entryId: number | null;
  amount: string;
  date: string;
  direction: Direction;
  notes: string;
}

export type ThemeChoice = 'system' | 'light' | 'dark';
export interface PayeeRule {
  key: string;
  direction: Direction;
  categoryId: number;
}

export interface GroupDebt { from: string; to: string; paise: number }
export interface GroupEvent {
  id: string; title: string; payer: string; recipient: string | null; paise: number; time: number;
  originalName?: string; bank?: string; reference?: string;
  shares: Record<string, number>; linked: boolean; reversed: boolean;
}
export interface ExpenseGroup {
  id: string; name: string; members: { id: string; name: string }[];
  total: number; mine: number; debts: GroupDebt[]; events: GroupEvent[];
}
export interface GroupDraft {
  action: 'create' | 'members' | 'expense' | 'settle' | 'remove';
  groupId?: string; title?: string; members?: string[]; newNames?: string[]; payer?: string;
  recipient?: string; amount?: string; date?: string; shares?: { friendId: string; amount: string }[];
  entryId?: number; eventId?: string;
}

export interface MonthlyExpense {
  seed: number;
  name: string;
  paise: number;
  due: string;
  matches: { id: number; merchant: string | null; time: number }[];
}

export interface Snapshot {
  monthly: MonthlyExpense[];
  recovery: (Entry & { expires: number })[];
  groups: ExpenseGroup[];
  rules: PayeeRule[];
  entries: Entry[];
  categories: Category[];
  types: TransactionType[];
  people: PersonBalance[];
  patterns: { anchor: string; enabled: boolean }[];
}

export interface Coverage {
  contacts: boolean;
  smsBuild: boolean;
  read: boolean;
  receive: boolean;
  capture: boolean;
  lastSync: { time: number; month: string; added: number } | null;
}

export interface Scan {
  token: string;
  checked: number;
  month: string;
  duplicates: number;
  rows: (Payment & { update: boolean })[];
  unparsed: number;
}

export interface CsvPreview {
  groups: number;
  events: number;
  token: string;
  added: number;
  duplicates: number;
  profiles: number;
  matches: number;
  ambiguous: number;
  invalid: number;
  inferred: number;
}

export interface BackupPreview {
  groups: number;
  groupEvents: number;
  date: string;
  token: string;
  current: number;
  entries: number;
  friends: number;
  budgets: number;
  hidden: boolean;
}

interface LedgerModule {
  pickContact(): Promise<ContactPreview | null>;
  linkContact(token: string, owner: string): Promise<FriendIdentity>;
  discardContact(): Promise<void>;
  unlinkContact(owner: string): Promise<void>;
  refreshContacts(): Promise<boolean>;
  saveGroup(draft: GroupDraft): Promise<string>;
  exportBackup(password: string): Promise<boolean>;
  previewBackup(password: string): Promise<BackupPreview | null>;
  discardBackup(): Promise<void>;
  restoreBackup(token: string): Promise<void>;
  addListener(name: 'onLedgerChange', listener: () => void): { remove(): void };
  snapshot(month: string): Promise<Snapshot>;
  allEntries(): Promise<Entry[]>;
  monthEntries(month: string): Promise<Entry[]>;
  amountsHidden(): boolean;
  hideAmounts(hidden: boolean): void;
  monthBudget(month: string): number;
  setMonthBudget(month: string, paise: number): void;
  getTheme(): ThemeChoice;
  setTheme(theme: ThemeChoice): void;
  updateRule(key: string, direction: Direction, categoryId: number | null): Promise<void>;
  coverage(): Promise<Coverage>;
  setSmsCapture(enabled: boolean): Promise<void>;
  previewPaste(text: string): Promise<Payment | null>;
  canLearn(text: string): Promise<boolean>;
  savePaste(text: string, amount: string, direction: Direction, merchant: string, date: string, status: Payment['status'], learn: boolean): Promise<number>;
  calendarReminder(date: string, title: string): Promise<void>;
  manageFriend(change: FriendChange): Promise<void>;
  addFriend(name: string, nickname: string, separate: boolean): Promise<string>;
  editEntry(id: number, draft: ManualEntry): Promise<string>;
  deleteEntry(id: number): Promise<string>;
  saveRepayment(draft: RepaymentDraft): Promise<string>;
  unmarkRepayment(id: number): Promise<string>;
  undo(token: string): Promise<void>;
  exportCsv(): Promise<number | null>;
  previewCsv(): Promise<CsvPreview | null>;
  importCsv(token: string): Promise<{ groups: number; events: number; added: number; duplicates: number; profiles: number; matches: number }>;
  saveManual(draft: ManualEntry): Promise<number>;
  saveType(name: string, classification: Classification): Promise<number>;
  saveCategory(id: number, name: string, color: string, icon: string): Promise<void>;
  deleteCategory(id: number): Promise<void>;
  setPattern(anchor: string, enabled: boolean): Promise<void>;
  previewMonth(month: string): Promise<Scan>;
  importMonth(token: string, selected: number[]): Promise<number>;
  resolveDeletion(id: number, restore: boolean): Promise<void>;
  startMonthly(id: number): Promise<void>;
  decideMonthly(seed: number, due: string, action: 'stop' | 'skip' | 'link' | 'paid', payments: number[]): Promise<void>;
}

export const ledger = requireNativeModule<LedgerModule>('UpiCapture');
export const classifications: Record<Classification, string> = {
  expense: 'Expense',
  income: 'Income',
  lent: 'I lent money',
  owed: 'I owe money',
  transfer: 'Transfer',
};

const zone = 'Asia/Kolkata';

const ledgerDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
});

export function dateKey(millis: number): string {
  const values = ledgerDate.formatToParts(millis);
  const part = (name: string) => values.find(value => value.type === name)?.value;
  return [part('year'), part('month'), part('day')].join('-');
}

export function monthLabel(month: string): string {
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(month + '-01T00:00:00Z'));
}

export function moveMonth(month: string, offset: number): string {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

const money = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2,
});

export function formatMoney(paise: number): string {
  return money.format(paise / 100);
}

export function countsAsSpending(entry: Entry): boolean {
  return entry.amountPaise > entry.splitPaise && entry.direction === 'debit' && entry.classification === 'expense' && entry.kind === 'payment' &&
    entry.status === 'posted' && !entry.reversed && !entry.review;
}
