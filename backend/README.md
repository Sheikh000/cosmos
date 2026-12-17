# Cosmos pilot API

Use Node.js 24.7+ for built-in Argon2id and a dedicated MongoDB Atlas database or local replica set with transaction support. Use synthetic identities only. The Android debug client supports pilot members. The synthetic pilot uses a manually delivered verification challenge. Production SMS verification is still pending.

## First run

1. From `backend/`, run `npm ci` on a fresh checkout. If `.env` is missing, copy `.env.example` to `.env` and restrict permissions to the owner.
2. Set `MONGODB_URI` to the database connection string with an explicit database name, such as `mongodb+srv://USER:PASSWORD@CLUSTER/cosmos_pilot?retryWrites=true&w=majority`. URL-encode credentials. Use a database user scoped to the pilot database with index creation rights. Restrict Atlas network access to the API host.
3. Keep the existing local secrets if already generated. For a fresh environment use 32 random bytes encoded as hex for `PHONE_HMAC_KEY_V1` and 20 independent random bytes encoded as unpadded Base32 for `OWNER_TOTP_SECRET`. Store them securely outside MongoDB. Changing the phone key breaks existing logins. Enroll the owner secret privately in an authenticator using SHA-1, six digits and 30-second steps.
4. Run `npm run bootstrap:owner` in a private interactive terminal. Enter a synthetic +91 mobile number, a pilot display name, a new passphrase twice and the current authenticator code. The CLI issues and redeems the owner invite in one transaction without displaying the token. No running API is required. An existing owner prevents another bootstrap.
5. Run `npm run dev` for watch mode or `npm start`. Startup creates the required indexes. The default listener is `http://127.0.0.1:3000`. Use HTTPS outside loopback.

The bootstrap command is privileged. Keep the terminal private. Never put credentials, tokens or phone numbers in URLs or logs.

## Web administration

After starting Express, open [Cosmos Admin](http://127.0.0.1:3000/admin/) on the development computer. The page uses local HTML, CSS and JavaScript served by Express. There is no separate frontend build or external asset host. Use a trusted loopback connection for this synthetic pilot and HTTPS for any hosted deployment.

Sign in with the existing owner number, passphrase and a current authenticator code. The browser keeps its bearer token in memory only. Reloading requires sign-in again. Sign out before closing the page. The server expires each admin session after 15 minutes. Use a new authenticator code for every change, waiting for the next code after signing in.

1. A member selects **Create account → Request access** in the Android debug app. A request contains the display name, a protected lookup and the final four digits. Pending requests expire after seven days. The response does not disclose whether the number is registered.
2. Open **Requests** and check the applicant’s full number through a trusted private channel. **Approve** requires the matching full number. **Decline** removes the request. **Invite member** can issue or replace a token directly.
3. Deliver the one-time token privately. It expires after 24 hours. The member chooses **Use an invitation**, sets a passphrase and signs in. The owner and each mobile member need different synthetic numbers.
4. **Members** allows revoking sessions or suspending access. **Audit log** shows the latest 30 events. **Refresh** queries the API and database. The dashboard shows up to 100 pending requests and 100 members for this small pilot.

Only the owner can use the admin endpoints. Existing mobile owner sessions cannot refresh or read member data. The admin interface exposes no financial records. Manual approval never enables phone matching.

## API

Send JSON bodies up to 4 KiB. Use `Authorization: Bearer <accessToken>` for authenticated routes. Passphrases require at least 12 characters and at most 256 UTF-8 bytes. All phone inputs require +91 and ten digits beginning with 6–9.

| Method and path | Input | Result |
| --- | --- | --- |
| GET /health | None | Process health |
| GET /ready | None | Database ping, 503 if unavailable |
| POST /v1/access-requests | phone, displayName | Generic acknowledgement |
| POST /v1/activate | phone, inviteToken, displayName, passphrase | Account ID. Sign in separately |
| POST /v1/login | Member phone, passphrase | Access and refresh tokens |
| POST /v1/refresh | refreshToken | Replaces both tokens atomically |
| GET /v1/me | Bearer | Own account ID, role and display name |
| POST /v1/logout | Bearer or refreshToken | Ends this session |
| POST /v1/admin/login | Owner phone, passphrase, code | Short-lived admin bearer and expiry |
| GET /v1/admin/overview | Admin bearer | Requests, members and audit history |
| POST /v1/admin/logout | Admin bearer | Ends this admin session |
| POST /v1/admin/approve | Admin bearer, requestId, phone, code | Private activation token and expiry |
| POST /v1/admin/decline | Admin bearer, requestId, code | Removes the request |
| POST /v1/admin/invites | Admin bearer, phone, code | Member activation token and expiry |
| POST /v1/admin/challenge | Admin bearer, accountId, phone, code | A separate 10-minute challenge for an unverified member |
| POST /v1/admin/revoke | Admin bearer, accountId, code | Ends all sessions for a member |
| POST /v1/admin/suspend | Admin bearer, accountId, code | Ends member sessions and blocks login |

Use a fresh authenticator code for each successful admin operation. Deliver invitation tokens privately after obtaining permission. An invite never verifies number ownership. Member access expires after 15 minutes or at the session's absolute 30-day limit, whichever comes first. Refresh before access expires. Discard both old tokens after rotation.

For Render use `backend` as service root, `npm ci`, `npm start`, `HOST=0.0.0.0`, the platform port and `/ready`. Set secrets through the host. The API currently limits by socket peer and account. Configure a trusted proxy boundary before deployment or clients behind the proxy will share an IP quota.

Remaining [pilot work](../backend-plan.md) includes recovery, production number verification, group history grants, group authorization, hosting and log review, load checks and backup restoration.

## Troubleshooting the pilot CLI

For troubleshooting only, `npm run pilot:invite` prompts for the owner credentials, a sign-in code, a different synthetic number and a new code for the invitation. `npm run pilot:activate` redeems the token for a member. Keep the terminal private.

## Friends pilot

Use two synthetic member accounts, A and B. Keep the owner signed in separately on the web. Never use real contacts or bank details. A manual challenge can only establish number ownership if the delivery channel is independently controlled by the enrolled number. There is no SMS sender. For synthetic testing, simulate delivery privately.

1. In A’s **Friends → Add friend**, type B’s synthetic number and tap **Check number on Cosmos**. Before B opts in, expect no match. Supply an alias and save a private guest. A name alone also works. Contact selection and typing stay local until an explicit lookup or save.
2. In the browser open **Members → Issue challenge** for B. Confirm the enrolled number and enter a fresh admin authenticator code. Pass the challenge through the independent channel. Issuing another replaces it.
3. In B’s **Friends → Cosmos friends → Discovery off**, redeem the challenge. Discovery remains off. Re-enter the verified number and choose **Enable discovery**. B never sees the guest or who saved it.
4. Return to **Cosmos friends** on A and refresh. Review the suggested identity, defer, link for future use or remove the lookup with **Wrong person**. Verify that corrections invalidate stale reviews and blocking hides both parties from discovery. Linked profiles stay separate from device ledger records.

Member endpoints require a bearer token.

| Method and path | Input | Result |
| --- | --- | --- |
| GET /v1/friends/discovery | None | Own verification, discovery and blocked IDs |
| POST /v1/friends/verify | challenge | Redeem once against the current account |
| POST /v1/friends/discovery | enabled, phone when enabling | Consent or withdrawal |
| POST /v1/friends/review | guestId, reviewId, decision | Link identity with `link` or clear lookup with `wrong` |
| POST /v1/friends/block or /unblock | accountId | Change discovery restrictions |
| POST /v1/friends/lookup | phone | Eligible verified account or a null match. No saved lookup |
| POST /v1/friends/guests | alias, optional phone | Separate private guest. Include accountId and revision from a lookup to save a verified member instead |
| GET /v1/friends/guests | Optional after query parameter from previous next value | Up to 50 own guests with lookup expiry |
| PATCH /v1/friends/guests/:guestId | alias or phone or both | Update alias, supply a number to start a new 90-day lookup, or send null to clear the number |

Phone lookups use versioned HMACs. Expiry leaves the guest profile intact. Saving a guest or matching a number never grants access to history. A pending review is embedded in the expiring guest lookup. Both discovery opt-in and guest saves reconcile matches transactionally. Replacing the lookup invalidates its review ID.

The integration command `node --test test/discovery.mjs test/direct.mjs` uses a local replica set named `cosmosTest` on loopback port 27843. Run it only on an isolated, disposable instance. It creates a new database per run, without loading `.env`.

## Direct loans

1. Use two synthetic members. Save B on A, then use **+** on A to lend ₹100 to B. Check the audience before saving. Refresh Friends on both accounts. A should see ₹100 to receive and B should see ₹100 to pay. Neither account needs to import a device transaction.
2. Repeat offline using a cached target. Check that the entry remains pending after restart. Reconnect and retry sync. Each sync sends up to ten pending loans. Retrying a lost acknowledgement must leave one event.
3. Record two loans for a private guest before matching. Select one during identity review, check the projected balance and confirm. Only that loan should appear on the other account. Repeat with another guest and skip history to keep all earlier loans private. Refresh if either balance changed during selection.
4. Open member history to report an incoming entry, mute or block. Blocking stops new shared loans and keeps existing history. Mute stores a preference for future notifications. Reports are stored for later review.

All routes below require member authentication under `/v1/friends`.

| POST route | Input | Result |
| --- | --- | --- |
| `/loans` | operationId, targetId, kind (member or guest), direction (lent or owed), amountPaise, time in milliseconds | Event ID and revision. Reuse the operation ID only for the same request. |
| `/sync` | cursors keyed by space ID | Available targets, visible space IDs and complete histories for changed spaces |
| `/review` | For a link, include guestId, reviewId, decision, revision, sharedRevision and eventIds | Move only selected events into shared history atomically. An empty list keeps all history private. |
| `/safety` | target, action (mute, unmute or report), eventId for reports | Store the member preference or report |

The Room cache and pending queue are excluded from device ledger backups. Explicit sign-out clears both for that account. Sync before signing out.

## Android account pilot

Use synthetic data only. Start the API with `npm start` in this directory on port 3000. Run Metro from the repository root and forward both ports over USB with `adb reverse tcp:8081 tcp:8081` and `adb reverse tcp:3000 tcp:3000`. A native debug rebuild is required for the account module.

New debug installations offer **Sign in**, **Create account** and **Continue offline**. Devices with an existing Cosmos database open Home. To join later, open **Settings → Pilot → Cosmos account**. Use a member identity. The owner signs in only on the web.

The debug client connects only to loopback. Keep the USB tunnel connected to a trusted development computer. Release builds retain their offline manifest. The app checks saved sessions on startup and when returning to the foreground. A restart uses the encrypted refresh token to obtain a new token pair. Sign-out clears the local credential even if the API cannot confirm revocation. No account action imports or syncs ledger data.
