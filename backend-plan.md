# Cosmos · shared balances and free Google Play release

17 December 2026 · India assumed · 10–20 friends first, then public distribution

**Decision · Option B — server-side guest matching.** When a signed-in user saves an unregistered friend with a mobile number, Cosmos stores a protected number lookup alongside a guest ID. The server can find that guest when the person verifies their number, even if the creator’s phone is offline. The creator reviews old entries once. New activity with a registered friend is shared automatically.

The release app remains offline. Debug builds include optional pilot accounts. Shared ledger features and public distribution remain planned. Use synthetic data during development.

## Product and release scope

Cosmos combines a private money tracker and a shared expense ledger. Give both first-class access. A person can join solely to see shared balances without enabling SMS or importing bank history. Another can track spending entirely offline without signing in.

- One free public Android app named **Cosmos**. Optional automatic SMS capture in Settings. Manual entry works if permission is denied.
- Sign in for server-backed Friends and Groups, money given and taken, splits, repayments and activity. Use encrypted server storage and server-calculated balances. Keep private spending, raw bank data and personal backups on the phone.
- **No friend requests, acceptance step or per-entry sharing switch.** In a signed-in shared ledger, selecting a person and saving publishes to the displayed audience. Show “Visible to Rahul” or the group name before Save. Neither contact selection alone nor SMS capture publishes anything. Existing offline records stay private until reviewed.
- [Progress](progress.md) still lists online sync as optional. This proposal promotes it to a release milestone. Finish Android persistence, rollback and offline Groups checks. Keep app lock, offline backups and contact recovery separate.

## One Add friend screen

Use a single search field, **Name or mobile number**, above one deduplicated result list. Search existing profiles and permitted contacts by name or number locally. For a full normalized number, look up an eligible registered account. Show a registered match once, with a distinguishing name and masked number. Keep same-name people separate. Offer **Invite to Cosmos** alongside an unmatched result, without requiring an invitation to save a bill. Only a deliberate invite opens the system share sheet.

- With contact access denied, typing a number still works. Use the Android picker to include more contacts within the same flow. With opt-in, refresh matches for selected contacts automatically. Explain which numbers are checked. Discard transient search inputs and their lookup values after responding. Only saving a guest with a number creates a persistent guest lookup. Redact logs and avoid bulk address-book uploads. Never silently reuse permission for local name updates.
- Restrict search to authenticated users and discoverable accounts. Rate-limit lookups and new counterparties, avoid a global name directory, and give absent, blocked and hidden numbers the same fallback. Support mute, block and report from the first shared activity. Blocking stops new direct writes and invitations and preserves access to existing history.
- Before OTP, restrict results to independently checked pilot identities. Admin approval by itself does not prove number ownership. After OTP, verify number ownership before discovery. Resolve to a stable account ID at selection. Never reroute queued events or history to a new owner of the number.
- Add the counterpart to Friends automatically on first shared activity. Each user sees only their own relationships. No friendship approval API is needed.

## From an unregistered friend to a shared balance

### 1. Save Rahul and record ₹100

In **Friends → Add friend**, type Rahul’s number or select his contact. The same list shows registered accounts and contacts. For an unmatched number, offer **Add Rahul** and an optional **Invite**. Explain beside Save that Cosmos keeps a protected number lookup to detect when Rahul joins. A name-only guest can still be saved but needs a number added later for automatic matching.

Record **Money given → Rahul → ₹100**. Room saves the entry immediately and queues the write. Show **Pending sync** until Express acknowledges it. After sync, MongoDB holds the authoritative 10,000-paise loan against an owner-scoped guest ID. Only the creator sees this direct loan. The server retains the keyed lookup described below. The address-book record and original bank transaction stay on the phone.

Signing out or losing a device after successful sync does not lose the guest ledger. A replacement phone retrieves it after login without needing the original contact to match Rahul. Unsynced entries still depend on the original device. Signed-out entries remain local until the owner explicitly selects them for sharing.

### 2. Match on signup, even while the creator is offline

When Rahul verifies his number and becomes discoverable, the server checks all eligible guest lookups immediately. No invite link, creator refresh or friend request is required. Each matching owner gets a separate pending review. Rahul cannot see who previously saved his number, their groups or any amounts. A match grants no ledger access.

Send the creator a generic push and place **Review previous entries** in Friends. The review survives notification denial, offline devices and reinstalls. If the creator saved the loan offline and Rahul joined before sync, check for a match on guest creation too. Keep that queued loan in review because it was entered against a guest.

### 3. Review previous entries once

Show Rahul’s registered display name and masked number alongside the local profile, eligible entries, audience and resulting balance. Offer **Share selected**, **Skip history**, **Review later** and **Wrong person**. This review belongs to the creator. Rahul never has to approve a connection.

- **Share selected** grants access only to the selected history. Include related repayments, edits and reversals in the preview. If ₹40 has already been returned, Rahul sees ₹60 due. Fully repaid loans stay settled. Preserve event IDs and link existing payments without double counting.
- **Skip history** links the identity for future activity and leaves prior direct entries visible only to the creator. Keep those amounts out of Rahul’s totals and shared settlements. For groups, preserve the previous audience.
- **Review later** leaves the review in Friends. New entries deliberately saved to Rahul’s registered profile share immediately. Entries still addressed to the unresolved guest stay restricted until reviewed.
- **Wrong person** dismisses the match, removes the incorrect guest lookup and preserves the ledger. Allow correcting the number without transferring any financial history.

### 4. Continue without approval prompts

If the ₹100 loan is shared in full, the creator sees **₹100 to receive** and Rahul sees **₹100 to pay**. Both see the same history. Future direct entries against that registered account and authorized group activity appear after sync with no per-entry toggle. Saving never sends an SMS, WhatsApp message or email. Push notifications alert the other person, and opening Cosmos always fetches the latest activity.

## Option B implementation

### Separate phone matching from ledger access

| Record | Stored fields and purpose |
| --- | --- |
| Account identity | Stable account ID, verified number lookup, key version, verification method and revision, discovery setting and account status |
| Guest slot | Random guest ID, direct owner or group ID, reviewer ID, minimal alias and optional reference to a guest lookup |
| Guest lookup | Guest ID, keyed number lookup, key version, expiry and matching status. Indexed by key version and digest. Multiple independent guests may have the same lookup |
| Pending review | Guest ID, candidate account ID, verification revision, reviewer, scope, state and reviewed ledger revision. Deduplicate retries for the same candidate and guest |
| History grant | Recipient account ID, scope, reviewed event IDs and related corrections, actor and time. Future activity uses stable account IDs |

1. **Normalize on the API.** Send the selected number over TLS. Validate the country code and normalize to E.164. Reject ambiguous input. Compute `HMAC-SHA-256(K_version, "cosmos-phone:" + E164)` on the server for both accounts and guests. Store the digest and key version in restricted lookup collections. Never ship the key to Android or store it in MongoDB. Do not persist the raw number in the ledger, queues on the server, request logs, analytics or push payloads.
2. **Match in both directions.** Trigger a durable, retryable lookup after verified signup, verification changes, discovery opt-in and guest creation or correction. Reconcile missed events. Require a unique active verified account per number. Keep each owner’s guest separate, including same-name profiles and repeated numbers. Never merge balances based on a phone match.
3. **Enforce visibility on the server.** Verify reviewer authority, candidate verification revision, account status, discovery, blocks, expiry and current ledger revision at review time. Reject stale selections and refresh the preview. Commit the grant, identity mapping, activity and notification queue atomically. A retry must return the original result. Filter sync, history, totals, exports and notifications by the same grants. Never grant all past entries through a new membership.
4. **Handle number changes.** Invalidate pending matches after reassignment, withdrawal, blocking or account deletion. A new holder never inherits an existing account or grants. Keep already shared records bound to stable IDs. Require fresh review for a new candidate. Do not reopen previously skipped history automatically.
5. **Manage key rotation.** Keep versioned secrets outside the database. During planned rotation, compute lookups under active versions when a number is presented and migrate eligible records. A digest alone cannot be re-keyed. Expire remaining old lookups or require re-entry before retiring the old key. On compromise, disable the affected index and reverify before resuming matches.

### Guest privacy and lifecycle

Treat phone digests as personal data. Anyone with the key and access to the index could test candidate numbers. Restrict access to the matching service, rate-limit discovery and never expose digests, match counts or other owners to clients. A saved guest is neither a login account nor permission to send marketing or invitations.

Proposed pilot default — expire unmatched guest lookups and unresolved candidates 90 days after the number was saved or explicitly renewed. Do not extend retention on background searches. Remove the guest lookup on completed review, correction, guest removal or a valid deletion request. Check expiry at read time as well as during cleanup. Expiry stops automatic matching. Preserve the underlying ledger under its own retention rules, allowing the owner to re-enter a number later.

Before processing real guest numbers, document the lawful basis, notice and retention for non-users with Indian counsel. A creator’s contact permission does not establish the other person’s consent. Provide a route to request suppression, correction or deletion without creating an account. Verify ownership without revealing who saved the number. Apply deletion rules to backups and restored indexes. Until reviewed, exercise Option B with synthetic numbers only.

## Settlements, edits and activity

Either party can record a full or partial repayment. Apply it immediately on successful sync without recipient approval, following [Splitwise’s explanation of payment recording](https://feedback.splitwise.com/forums/162446-general/suggestions/12590184-improvement-in-settle-up-button). This records a claim about a payment and does not move funds or verify bank receipt.

| Shared event | Your Friends view | Rahul’s Friends view |
| --- | --- | --- |
| You give Rahul ₹100 | ₹100 to receive | ₹100 to pay |
| Either person records ₹40 returned | ₹60 to receive | ₹60 to pay |
| Either person records the remaining ₹60 | Settled | Settled |
| An incorrect ₹60 repayment is undone | ₹60 to receive | ₹60 to pay |

Store lender, borrower, payer and recipient explicitly. Money taken entered by Rahul produces the same direction. Suggest duplicate matches without combining legitimate repeat payments. Keep direct and group balances separate. Show Settled only when all obligations are cleared. Loans and repayments are neither spending nor income.

Both direct parties can edit, reverse or restore shared entries. Group members can correct group entries within their authorized history. Show who changed what and when, preserve prior revisions and notify affected users. Reject stale edits and invalid overpayments. Offer linked corrections when later payments depend on an earlier entry. Never alter another person's private bank record. Keep disputes and reports available without making them an approval gate.

## Groups with guests

Allow adding registered members and unregistered guest slots, including after the first bill. Explain group visibility before saving. Group members see the group activity they are authorized to access, including guest shares and aliases. Never show guest numbers or unrelated direct debts. New members see new activity by default.

Use the same server-side match for each group guest. When a guest registers, the group organizer reviews the identity and relevant prior bills, repayments and reversals together. Preview which other members’ data becomes visible. Review each group independently of any direct loan. Grant access only to the reviewed history and future activity. Keep skipped shares attached to their original guest slot and out of the new member’s visible balance. Keep one bill ID and one share per participant. Prevent duplicate membership and mistaken guest merges. Leaving a group stops future access. Keep historical access scoped to previously authorized entries.

Example — A pays ₹600, A's share is ₹200 and B's share is ₹400. The linked bank payment remains ₹600 locally. Count each personal share once. A recorded ₹150 repayment immediately leaves ₹250 due.

## Push notifications and refresh

After a committed change, enqueue a notification for affected registered users other than the actor. Include new bills, direct entries, settlements, edits, reversals, reviewed history and group additions. Use generic lock-screen text such as “New activity in Cosmos”. Keep names, numbers, amounts and bank details out of push payloads. Protect device tokens, remove them on logout, deduplicate retries and recheck authorization on open. Document the push provider in privacy disclosures before rollout.

Request notification permission contextually. When denied, muted, offline or delayed, the same activity remains visible on app open, resume and manual refresh. Push is an alert only. Fetch authoritative revisions from the API and show last sync, pending writes and retry states.

## First launch and optional accounts

A fresh pilot install opens **Welcome to Cosmos** with **Sign in**, **Create account** and **Continue offline**. A returning installation opens Home. Remember the choice per Android package. An existing ledger, including an upgrade from the offline version, skips onboarding. Never require a network request to open the private ledger. Keep sign-in and invitation activation available from Settings.

| Situation | What the user sees |
| --- | --- |
| Continue offline or sign out | Home, with all private records intact and optional account access in Settings |
| Signed in and connected | Home, with session restoration in the background |
| API unavailable | Home with an offline notice and retry. Show pending writes once shared sync exists |
| Expired or revoked session | Home with a sign-in reminder. Stop access to account data until authenticated |
| Waiting for pilot approval | Continue offline and later use the invitation in Settings |

## Web administration and identity before OTP

- Use a separate web dashboard at `/admin/` served by Express. Start with same-origin HTML, CSS and JavaScript. Keep the owner identity separate from everyday member accounts. The Android login accepts members only. The owner signs in on the web with a passphrase and authenticator code. Restrict administrative sessions to admin routes, expire them after 15 minutes and require a fresh code for changes. Bootstrap the owner outside public APIs. Never accept a role from signup.
- In **Create account**, explain the pilot and collect a display name and full mobile number. A deliberate request sends those fields to the API. Retain the name, masked suffix and keyed lookup for up to seven days. Return a generic acknowledgement. No account or session exists until activation. Use only synthetic identities during development.
- Review requests on the web. Confirm the full number privately with the applicant before approval. Decline removes the request. Approval issues a one-use token for private delivery. In Cosmos, choose **Use an invitation**, enter the number, name and token and set a personal passphrase. Sign in after activation. Retire manual approval after OTP and abuse protections are ready.
- Provide direct invitations, session revocation, suspension, service health and a minimal audit trail. Enforce roles on the server. The dashboard has no access to ledger data or credentials. Keep recovery a separate verified process.

- Ask permission before enrolling a number. Normalize to E.164 and index by HMAC-SHA-256 with a dedicated secret outside MongoDB. A plain phone hash is easy to enumerate. Store a masked suffix only if needed. Omit recoverable numbers until a documented purpose requires them. Treat the lookup value as personal data.
- Issue a random 256-bit invitation bound to that lookup, stored as a digest, expiring in 24 hours. Deliver privately through a known channel. Redeem once atomically with the number and a user-chosen passphrase. No open registration, shared password or password sent by the admin. Without OTP the number is an unverified username. Never use it alone for recovery or automatic matching. For the pilot, require an independent challenge delivered to the claimed number and record successful verification separately from approval. Otherwise defer matches until OTP verification. A user-chosen password stays private in either flow.
- Store only salted [Argon2id hashes](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) with parameters. Start at 19 MiB, two iterations and parallelism one, then benchmark. Limit concurrent hashing, throttle by account and IP, and return generic errors. Keep passwords out of logs, backups of app data and device storage.
- Use short-lived access tokens and rotating, revocable refresh tokens. Store refresh digests server-side and protect device secrets with Android Keystore. Clear account-specific cache and queued work on logout with a warning for unsent changes. Never erase the private ledger. Revocation cannot recall copies already viewed offline.
- For lost access, verify the person independently, issue a short-lived reset, revoke old sessions and keep the account ID. Later verify numbers on signed-in accounts by OTP. Handle changed or recycled numbers explicitly. Never transfer history based on OTP alone. Remove password hashes only after a replacement login and recovery flow works.

## Data boundary

| Location | Allowed data |
| --- | --- |
| Device only | SMS and pasted text, sender, bank details, UPI IDs, references, contact links, private notes, original transactions, signed-out loans, raw contact numbers and local selection drafts, budgets, rules, CSV, encrypted personal backups and links to local payments |
| API identity store | Random account ID, chosen display name, phone lookup, verification status, role, status, credential hash, invite and session digests, expiry and notice acceptance |
| Restricted discovery and delivery | Expiring guest lookups, pending reviews and separately protected device push tokens |
| Shared ledger | Owner-scoped guest IDs and aliases, history access grants, direct lender and borrower IDs, principal in paise, space ID, approved member IDs, short group label, bill ID, payer, date, INR total and ordered participant shares in integer paise, settlement direction and amount, actor, revision and operation ID |
| Operations | Minimal access and security events, timestamps, outcome and opaque IDs. Redact request bodies, tokens, numbers, amounts and invite URLs from logs and crash reports |

Use an explicit outbound field allowlist. Never serialize a Room row. Omit free-text bill descriptions initially or offer a short reviewed label. Use TLS, encrypted storage and encrypted backups with keys held separately. Server-side processing allows validation and recovery. Operators with infrastructure access could read shared financial data. This is **not end-to-end encryption**. If operator blindness is essential, decide before implementation. Client-held group keys, recovery, key rotation and client-side validation change the architecture. Defer full-ledger cloud backup to a separate opt-in design.

## Implementation sequence

Build the Android and Express parts of each feature in parallel. Agree on request fields, permissions, responses and failure states first. Connect the screen to the real API within the same phase. Before advancing, run the end-to-end check below and record the result, including anything still unverified. Use synthetic identities and payments throughout development.

**Phase 1 status · 17 December 2026.** Atlas connectivity, authentication indexes and an active pilot owner were confirmed separately. The [backend](backend/README.md) has authentication, admin, private guest and restricted lookup endpoints. Android debug builds now offer optional account access in Settings. Release builds remain offline.

An isolated manual debug install on a physical phone used synthetic accounts and a temporary local MongoDB replica set. Before separating admin access, owner sign-in, restart and restore, offline retry, sign-out and member activation worked. API checks rejected invitation replay, stale access and refresh tokens, and revoked sessions. The test install was removed. The Atlas owner login, SMS variant, populated offline ledger and two-device invitation flow still need verification. Phase 2 supersedes mobile owner login. Repeat these checks with member accounts after the change.

**Phase 2 status · 17 December 2026.** First-launch choices, access requests and the separate Express dashboard are implemented for the pilot. A fresh, isolated manual debug install on a phone submitted a synthetic request. The owner signed in with 2FA in local Chrome, approved the request and signed out. The phone activated the invitation and reached Home after member login. The local database confirmed refresh rotation after restart. API checks rejected invitation replay, mobile owner login, cross-role access and revoked access and refresh tokens. The restored Settings view was not confirmed. Offline-first onboarding, upgrade behaviour, decline, suspension, the SMS variant and live Atlas remain untested in this pass.

**Phase 3 status · 17 December 2026.** The debug client and API now support direct guest profiles, explicit full-number lookup, a manually delivered one-time pilot challenge, discovery opt-in, private identity reviews and blocks. Server tests on an isolated local replica set covered both matching directions, consent withdrawal, stale reviews, expiry, same-name guests, owner isolation, duplicate member saves and block reversal. An isolated manual Android debug install saved a private guest after an unmatched lookup. Local Chrome issued the verification challenge. A second synthetic member redeemed it through the API and stayed hidden until opt-in. Exactly one review existed while the phone was disconnected. Reconnecting and linking on Android saved the correct member ID and removed the lookup. The local empty-state label was corrected and verified after restart. Second-device verification UI, the SMS variant and live Atlas remain untested for this phase. See the [synthetic walkthrough](backend/README.md#friends-pilot). Financial history grants, group matching and payment sync belong to later phases.

**Phase 4 status · 17 December 2026.** Android debug and Express now support [direct loans](backend/README.md#direct-loans), account-scoped pending writes, revision sync and selective guest history sharing. The ARM64 debug build passed. Isolated local MongoDB tests covered opposite balances, retries, access controls, stale previews, partial grants and skipped history. The new migration table definitions matched generated Room columns in SQLite. Before Phase 5, verify a populated upgrade, offline retry after restart, both account views, amount privacy and TalkBack on Android. No phone or Atlas was used for these checks.

### Local development and two-account testing

- Run Express locally from `backend/` with `npm start`. Keep Atlas credentials, the phone lookup key and the owner’s authenticator secret on the server. Android receives only the API base URL and its own session credentials.
- For each USB phone or emulator, run `adb -s <serial> reverse tcp:3000 tcp:3000`. Point the debug app at `http://127.0.0.1:3000` and check `/ready`. Keep Metro’s port 8081 separate. Limit any cleartext exception to debug loopback. Use HTTPS for hosted builds.
- Use the existing owner in a desktop browser and two distinct members on devices A and B or an emulator. Request access and activate on mobile. Approve in the browser. Reserve the owner bootstrap command for initial provisioning and the pilot CLI for troubleshooting.
- Preserve the SMS and manual package IDs, separate Room databases and permission boundaries. Check that both variants can use the private ledger signed out, with SMS denied or disabled. No phase may upload existing local history automatically.

### Feature phases

| Phase | Android | Express and MongoDB | End-to-end check before advancing |
| --- | --- | --- | --- |
| 1. Account access | Add optional sign-in, activation and account settings. Protect refresh credentials with Android Keystore. Show offline, retry and expired-session states. | Connect login, current account, refresh, logout and activation. Enforce active sessions and rotate tokens. | Sign in as a member on A, restart, refresh and sign out. Reject a stale token. With the API unavailable, private entries remain usable and unchanged. |
| 2. Onboarding and web administration | Offer first-launch choices, an access request and activation. Preserve offline mode and skip onboarding for upgrades. | Serve the owner dashboard. Separate owner and member sessions. Add request review, invitations, member management, service health and audit history. | Check fresh and upgraded installs, offline restart, a declined request, approval in a browser, activation on A and B, and session revocation. Reject reused codes, expired invites, mobile owner login and member admin requests. |
| 3. Friends and guest identities | Combine local friends, permitted contacts and full-number lookup. Add private guests, number correction and identity review. | Enforce owner scope, rate limits, expiry and blocks. Add independent verification, discovery consent and durable matching in both directions. | Save same-name guests separately. Confirm B stays hidden until independently verified and discoverable. Verify one pending review while A is offline and no history disclosure. |
| 4. Direct balances | Use the centre + menu for money given and taken. Show audience, pending state, history preview and balance on each phone. | Add direct spaces, membership, guest loans, reviewed grants, idempotent writes and revision-based sync. Support block, mute and report at first shared activity. | A lends B ₹100. A sees ₹100 to receive and B sees ₹100 to pay. Retry a lost response without duplicating it. Check shared and skipped guest history separately. |
| 5. Groups and splits | Add shared group membership, ordered splits and group-specific guest review. Show each personal share separately from the full payment. | Validate authorized membership, bill totals and ordered shares. Scope grants to each group and its reviewed history. | A pays ₹600 with ₹200 for A and ₹400 for B. B owes ₹400. Only ₹200 counts as A’s spending. Reject cross-group access and hide prior bills from new members. |
| 6. Settlements and corrections | Add partial and full repayment, history, edit, undo, restore and dispute flows. Show conflicts for review. | Validate repayment direction and remaining debt. Preserve revisions and dependent corrections. Reject overpayments and stale writes. | Repay ₹40 of ₹100 and confirm ₹60 on both phones. Settle, undo and retry. Test conflicting edits, dependent repayments and the matching checks below. |
| 7. Offline recovery and notifications | Finish reconnect, resume, manual refresh, account switching, restore and notification handling. | Reconcile missed changes, retry queued alerts, remove revoked device tokens and recheck access on every fetch. | Disconnect one phone, queue changes and reconnect. Confirm convergence without duplicates, including with notifications denied. Verify lost-device recovery and revoked access. |

### Rules from the first shared write

- Introduce incremental Room migrations, account-scoped mappings, a durable outbox and sync cursors as each feature needs them. Map local ‘me’ to the signed-in account. Explicitly link stable friend IDs. Never infer identity from a name or propagate a local merge to remote accounts.
- Enforce one unordered account pair per direct ledger and one active verified account per number. Check membership and history grants for reads, writes, sync, exports and notifications. An invitation or admin approval alone never enables matching. Keep discovery disabled until independent number verification works.
- Validate positive safe integer totals in paise, unique participants, nonnegative shares summing exactly and [participant order](src/groupMath.ts). Commit each event, revision and unique per-actor operation ID atomically. Return the original result on retry. Apply pulled events and their cursor together. Use linked reversals for undo.
- Preserve original bank payments and local links without double counting. Keep credentials and unsent commands out of CSV and backups. Restore must never republish history. Check amount privacy with TalkBack and confirm that private fields stay on device.

### Before expanding the pilot

Require agreement on both devices, working recovery, deletion and relinking, and checks for unsolicited entries and blocked accounts. Verify hosting regions, API-only Atlas network access, database privileges, hosting MFA, log redaction, cold starts, password hashing under load and an encrypted backup restore. Complete the release and privacy checks below before using real data.

## Acceptance checks for server-side matching

| Scenario | Expected result |
| --- | --- |
| Search without saving, or decline contact access | No persistent guest lookup from search. Manual entry works |
| Save ₹100, sync, power off the creator’s phone, then verify Rahul independently | Exactly one server-side review exists before the phone reconnects. Rahul sees no debt yet |
| Signup and guest sync race, a request retries or push fails | One guest entry and one durable review, no duplicate loan or disclosure |
| Two friends independently save Rahul, including a group guest | Separate reviews. One owner’s choice never grants access to another owner’s records |
| Share ₹100 with ₹40 already returned, then retry | Both see ₹60 outstanding once. The original bank amount is unchanged |
| Skip the ₹100 and later share a new ₹20 loan | Rahul sees ₹20 only. The creator can distinguish the earlier ₹100 from the shared balance |
| Number recycled, account blocked, guest lookup expired or stale review submitted | No unauthorized access or new notification. Existing shared IDs remain stable |
| Restore on another device after approval | The same balances and permissions return without republishing history or needing the original phone book |

## Android and Google Play release gates

1. Keep the existing **Cosmos** name and SMS variant package `app.cosmos.ledger.sms`. Preserve the separate manual package `app.cosmos.ledger`, Room databases and SMS permission boundaries. The [build plugin](plugins/withCapture.js) currently removes INTERNET from release. Enable networking explicitly for the online build and inspect both merged manifests. Use proper release signing. Update offline-only documentation.
2. Default automatic capture off. Explain local processing before asking for SMS access. Request only the permissions needed for the chosen feature. Stop automatic ingestion when toggled off or access is revoked. Keep history scans separately user-initiated. Do not transmit SMS content, sender, references or raw parsed records. Create a separate reviewed shared entry and keep its link local.
3. [Google Play lists SMS-based money management](https://support.google.com/googleplay/android-developer/answer/10208820?hl=en) as a possible exception. Document the core use in the listing, submit the [permissions declaration](https://support.google.com/googleplay/android-developer/answer/9214102?hl=en) and provide reviewer access. Approval is uncertain. If denied, decide on a permission-free release before publishing. A Settings toggle alone does not remove manifest permissions.
4. Review existing optional contact name updates alongside discovery. [Play's contacts policy](https://support.google.com/googleplay/android-developer/answer/16935362?hl=en) restricts broad access for apps targeting Android 17+ from 27 January 2027. Prefer picker-based selection. Remove unnecessary broad permission from the public build if ineligible.
5. Publish a privacy policy, accurate Data safety disclosures and the [Financial features declaration](https://support.google.com/googleplay/android-developer/answer/13849271?hl=en). Provide [in-app and web account deletion](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en), support and abuse reporting. Recheck policy before submission.
6. Before expanding beyond the pilot, test signup, number reassignment, withdrawn discovery consent, pre-signup history with partial repayments, blocked users, simultaneous duplicate entries, lost-device recovery and SMS denied/off. Verify with two devices that a private payment never appears remotely. Confirm OTP costs, backups, incident response and hosting capacity before opening registration.

## Hosting decision

Use [Render Free](https://render.com/docs/free) with [Atlas Free](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) for a synthetic prototype. Render sleeps after 15 idle minutes and wake-up can take about a minute. Show a waking-up message and retry safely. Its [outbound ranges](https://render.com/docs/outbound-ip-addresses) are shared. Never open Atlas to all IPs. Atlas offers 0.5 GB and [no managed free backups](https://www.mongodb.com/docs/atlas/backup/cloud-backup/free-cluster-backup/). Arrange encrypted scheduled exports outside the host, monitor failures and test restoration. Set usage alerts. Free capacity looks adequate for the pilot, subject to quotas and the legal review below.

[Cloudflare Workers supports Express](https://developers.cloudflare.com/workers/tutorials/deploy-an-express-app/), but the [free CPU budget](https://developers.cloudflare.com/workers/platform/limits/) is 10 ms per HTTP request. Avoid relying on that for password hashing. Never weaken Argon2 to fit. If reliable wake-up, restricted egress or local log retention cannot be met, budget for a small always-on India-region Node host with fixed egress and appropriate log storage before real data.

## India release checklist

Planning guidance only. Confirm applicability with Indian counsel based on the operator, purpose and deployment. Do not assume a friends-only exemption or that all expense records are regulated payment-system data. Keep the product ledger-only. Reassess before initiating payments, holding funds or integrating bank services.

- The [DPDP commencement notification](https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf) phases in most core processing obligations in May 2027. Review the [final rules](https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa) and current [IT/SPDI rules](https://meity.gov.in/sites/upload_files/dit/files/GSR313E_10511%281%29.pdf), including password handling, before collecting real data.
- Provide a plain-language notice before enrollment and sharing. Identify the operator, purposes, recipients, hosting locations, processors, retention, withdrawal, correction, export, deletion and grievance contact. Record notice version and acceptance. Review provider terms, transfers and any distribution-store disclosures. Restrict this pilot to adults.
- Proposed defaults subject to applicable retention duties — purge expired invite secrets promptly, delete revoked credentials, review active shared history at pilot end and expire backup copies within 30 days. On account deletion revoke access immediately, remove identity links where permitted and explain any necessary retention of shared balances. Do not silently rewrite another person's ledger. Document the basis and deadline for every exception and prevent deleted accounts returning on restore.
- Determine whether [CERT-In directions](https://www.cert-in.org.in/PDF/CERT-In_Directions_70B_28.04.2022.pdf) apply. If covered, plan for 180 days of ICT logs maintained in India and reporting specified incidents within six hours of noticing or being informed. Verify actual log locations separately from database region. Assign an incident contact and rehearse response. Do not start with real data until these requirements are resolved.
