# Cosmos — remaining work

Keep everyday tasks quick. Add a control when it saves a step, prevents a mistake or makes the next action clearer.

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

## Verify with approval

- [ ] Upgrade both variants from Room 11 to 12. Restore backups from 9–12. Check monthly reminders, used payments, recovery expiry and unchanged CSV behaviour.
- [ ] Review a synthetic SMS month with mixed selections, no matches, status updates, reversals, repeated alerts and an incoming SMS during review. Check denied access, capture off, privacy and absence of SMS controls in the manual build.
- [ ] Verify monthly dates across February and month-end, links to existing SMS payments, skipped months, stopping and concurrent capture. Confirm no unapproved entries.
- [ ] Delete, undo, restore and permanently remove expenses, repayments and splits. Check balance validation, duplicate protection, 30-day expiry and same-name friends.

- [ ] Upgrade both variants from Room 10 to 11. Check contact picker cancellation, manual creation, duplicate names and numbers, merged profiles, rename, change, deletion, unlinking, permission denial and revocation.
- [ ] Check large lists with search, keyboard, Back and TalkBack. Verify selected IDs, group members, loan amounts and splits survive contact selection. Check payment suggestions never record a payment automatically.
- [ ] Confirm CSV and backups omit device contact links. Restore version 9, 10 and 11 backups and confirm names and financial history survive while contacts require relinking.

- [ ] In both variants, restore a synthetic backup after changing records. Check budgets, preferences, formats, rules, reminders, same-name friends, merges, splits, repayments and duplicate protection. Verify cancellation, incorrect passwords, damaged files, a changed ledger and cross-variant files leave current data intact.
- [ ] Check upgrades, undo and CSV round trips in both variants.
- [ ] On small and large Android screens, check the keyboard, Back, touch targets, gestures, large text, TalkBack, amount privacy, both themes, high contrast and reduced motion.
- [ ] Verify the Room 9 → 10 upgrade and restore a version 9 backup on each variant. Check CSV round trips, duplicate imports, group links, undo and bank reversals.
- [ ] Check a ₹900 bill split three ways, ₹100 divided into three shares with a spare paisa, a custom split, a payer outside the participants, a friend paying for you, and a bill entirely between other members.
- [ ] Check partial and full settlements, overpayment rejection and a chain of debts. Confirm group and direct balances stay separate and personal spending is counted once.

## Good to have

Revisit these only when a recurring problem justifies the added complexity.

- Backup reminders and last successful backup time, device authentication and budget carry-forward.
- Monthly comparisons, advanced analytics, spending calendars and subscription detection.
- Category budgets, daily spending targets and extra financial reports.
- Custom friend photos, extra icons and personalisation options.
- Long-press menus, haptics, decorative animations and illustrated empty states.
- Multiple payers per bill, percentage or weighted splits, opt-in debt simplification with participants’ agreement, and online group sync.
- Extra management screens for templates, saved searches, bulk edits and bill-specific repayments.
