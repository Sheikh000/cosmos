# Cosmos — remaining work

Keep everyday tasks quick. Add a control when it saves a step, prevents a mistake or makes the next action clearer.

## Release scope and progress · 17 December 2026

Plan one Android release. Keep the SMS and manual configurations isolated in development. The release configuration has yet to be selected.

### Phase 1 — Financial checks

- [x] User confirmed a successful migration and older backup restore on device. Exact versions were not recorded.
- [x] Reviewed restore code. Linked friend accounts and saved payment matches survive restore. Device contact links must be reconnected.
- [x] Passed local tests for equal and custom splits, spare paise, personal spending, same-name profiles, repayment direction, group settlements, overpayment rejection, undo, recovery expiry and CSV duplicate detection after permanent deletion.
- [ ] Confirm persistence and rollback on Android. The Kotlin tests use an in-memory substitute for Room storage.

Run `bash tests/financial.sh` from the project root with Node 24, Java 17, Android SDK 36 and the existing Gradle and Expo Android caches. For the five JavaScript checks alone, run `node tests/financial.test.mjs`.

### Phase 2 — UI polish

- [x] Moved reminder setup into **Transaction details → ⋮ → Remind me monthly**. Updated Settings and the reminder list. Adjusted narrow-screen actions, friend sorting and screen-reader labels.
- [x] Moved the Friends list up by collapsing the balance breakdown, combining search with filter access and placing loan shortcuts inside **Direct balance & loans**. They also appear when the list is empty, in the centre + menu and on friend profiles.
- [x] User verified the latest Friends layout and wording changes. Loan entries use **Money given** and **Money taken**. Outstanding balances use **To receive** and **To pay**.
- [ ] Check the filter sheet and settled and archived lists on Android.
- [ ] On Android, check reminder creation and cancellation, due items on Home, large text, TalkBack, amount privacy, themes, keyboard and Back.

### Phase 3 — Backup and security (planned, not started)

- [ ] **Backup reminders.** Show the date and time of the last successful encrypted backup. Offer optional weekly or monthly reminders with a small **Back up now** shortcut on Home when overdue. Keep backups offline. Failed or cancelled attempts must leave the last successful date unchanged.
- [ ] **App lock.** Offer Android biometric authentication where supported, with device PIN, pattern or password as a fallback. Keep it off by default and let users choose how soon Cosmos locks after leaving the app. Check existing native support before proposing a new dependency.
- [ ] **Reconnect contacts after restore.** Offer local suggestions only when a reliable identifier is available. Require confirmation before linking and allow manual selection or skipping. Never match by name alone. Preserve friend IDs and financial history, and keep device contact links out of backups.

## Daily use — implemented, awaiting Android verification

- [x] **SMS review.** Settings → SMS & Automation keeps automatic capture optional. Manual sync previews individual payments and updates, with selection and a last-sync summary. No startup prompt.
- [x] **Monthly expenses.** Start from a completed, unshared expense. Confirm an existing payment, record a payment today, skip a month or stop. Only show a Home shortcut when due.
- [x] **Recently deleted.** Recover explicit deletions for 30 days from Settings. Keep immediate undo and duplicate protection. Include recovery windows and monthly schedules in encrypted backups.

## Implemented — awaiting Android verification

- [x] **Offline backup and restore.** Create a password-encrypted file in Settings → Your data. Preview the replacement before restoring. Keep CSV for merging records.
- [x] **Record a payment.** Highlight Expense in the centre + menu, keep optional fields collapsed and keep Save in the fixed footer.
- [x] **Find the right friend.** Reuse distinct same-name labels in Settle up. Select a friend in Activity to match their ID and linked accounts, or leave the search as free text.
- [x] **Split and settle.** Show the full bill, your share and what friends owe. Show who owes the remaining balance or confirm when the repayment will settle it.
- [x] **Simplify everyday screens.** Use consistent personal spending labels, shorter Settings descriptions and clearer next steps on empty screens.

## Offline Groups — implemented, awaiting Android verification

- [x] Create groups in Friends, select existing profiles or add new people, and add members later.
- [x] Record a bill with one payer and selected participants. Split equally or enter custom rupee amounts.
- [x] Show history, payer, participants, individual balances, total spending and personal share. Keep direct loans separate.
- [x] Record full or partial settlements between the original parties. Support undo for the most recent addition.
- [x] Link existing payments, include groups in encrypted backups and CSV, and accept pre-Groups version 9 backups.

## Contacts and long lists — implemented, awaiting Android verification

- [x] **Contacts-first creation.** Choose a saved phone number from Android Contacts, review it and create a friend or link an existing profile. Keep manual creation available.
- [x] **Link, change or unlink.** Keep the same friend ID, transactions, balances and group memberships. Reuse existing links and require explicit confirmation for merges.
- [x] **Optional automatic names.** With Contacts access, refresh linked names on app open and return. Keep the last name when a contact disappears or access is revoked. Store device-specific links separately from CSV and backups.
- [x] **Searchable pickers.** Show up to three inline suggestions, prioritising recent direct activity. Use searchable virtualized lists for larger selections across loans, splits, Groups, settlements, payment matching, friend management and Activity filters.
- [x] **Payment review.** Preserve entered amounts, suggest unique linked Indian mobile numbers or UPI identifiers, and require review before recording a financial change.

## Remaining Android verification for the selected release

- [ ] Cover any unverified Room 11 → 12 upgrade and backup versions 9–12. Check monthly reminders, used payments, recovery expiry and unchanged CSV behaviour.
- [ ] For the SMS configuration, review a synthetic SMS month with mixed selections, no matches, status updates, reversals, repeated alerts and an incoming SMS during review. Check denied access, capture off, and privacy. For the manual configuration, check that SMS controls are absent.
- [ ] Verify monthly dates across February and month-end, links to existing SMS payments, skipped months, stopping and concurrent capture. Confirm no unapproved entries.
- [ ] Delete, undo, restore and permanently remove expenses, repayments and splits. Check balance validation, duplicate protection, 30-day expiry and same-name friends.

- [ ] Cover any unverified Room 10 → 11 upgrade. Check contact picker cancellation, manual creation, duplicate names and numbers, merged profiles, rename, change, deletion, unlinking, permission denial and revocation.
- [ ] Check large lists with search, keyboard, Back and TalkBack. Verify selected IDs, group members, loan amounts and splits survive contact selection. Check payment suggestions never record a payment automatically.
- [ ] Confirm CSV and backups omit device contact links. Restore version 9, 10 and 11 backups and confirm names and financial history survive while contacts require relinking.

- [ ] Restore a synthetic backup after changing records. Check budgets, preferences, formats, rules, reminders, same-name friends, merges, splits, repayments and duplicate protection. Verify cancellation, incorrect passwords, damaged files, a changed ledger and cross-variant files leave current data intact.
- [ ] Check upgrades, undo and CSV round trips.
- [ ] On small and large Android screens, check the keyboard, Back, touch targets, gestures, large text, TalkBack, amount privacy, both themes, high contrast and reduced motion.
- [ ] Verify the Room 9 → 10 upgrade and restore a version 9 backup if still unverified. Check CSV round trips, duplicate imports, group links, undo and bank reversals.
- [ ] Check a ₹900 bill split three ways, ₹100 divided into three shares with a spare paisa, a custom split, a payer outside the participants, a friend paying for you, and a bill entirely between other members.
- [ ] Check partial and full settlements, overpayment rejection and a chain of debts. Confirm group and direct balances stay separate and personal spending is counted once.

## Good to have

Revisit these only when a recurring problem justifies the added complexity.

- Budget carry-forward.
- Monthly comparisons, advanced analytics, spending calendars and subscription detection.
- Category budgets, daily spending targets and extra financial reports.
- Custom friend photos, extra icons and personalisation options.
- Long-press menus, haptics, decorative animations and illustrated empty states.
- Multiple payers per bill, percentage or weighted splits, opt-in debt simplification with participants’ agreement, and online group sync.
- Extra management screens for templates, saved searches, bulk edits and bill-specific repayments.
