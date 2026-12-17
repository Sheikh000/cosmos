# Cosmos pilot API

Use Node.js 24.7+ for built-in Argon2id and a dedicated MongoDB Atlas database or local replica set with transaction support. Use synthetic identities only. No Android integration or phone ownership verification is enabled.

## First run

1. From `backend/`, run `npm ci` on a fresh checkout. If `.env` is missing, copy `.env.example` to `.env` and restrict permissions to the owner.
2. Set `MONGODB_URI` to the database connection string with an explicit database name, such as `mongodb+srv://USER:PASSWORD@CLUSTER/cosmos_pilot?retryWrites=true&w=majority`. URL-encode credentials. Use a database user scoped to the pilot database with index creation rights. Restrict Atlas network access to the API host.
3. Keep the existing local secrets if already generated. For a fresh environment use 32 random bytes encoded as hex for `PHONE_HMAC_KEY_V1` and 20 independent random bytes encoded as unpadded Base32 for `OWNER_TOTP_SECRET`. Store them securely outside MongoDB. Changing the phone key breaks existing logins. Enroll the owner secret privately in an authenticator using SHA-1, six digits and 30-second steps.
4. Run `npm run bootstrap:owner` in a private interactive terminal. Enter a synthetic +91 mobile number, a pilot display name, a new passphrase twice and the current authenticator code. The CLI issues and redeems the owner invite in one transaction without displaying the token. No running API is required. An existing owner prevents another bootstrap.
5. Run `npm run dev` for watch mode or `npm start`. Startup creates the required indexes. The default listener is `http://127.0.0.1:3000`. Use HTTPS outside loopback.

The bootstrap command is privileged. Keep the terminal private. Never put credentials, tokens or phone numbers in URLs or logs.

## API

Send JSON bodies up to 4 KiB. Use `Authorization: Bearer <accessToken>` for authenticated routes. Passphrases require at least 12 characters and at most 256 UTF-8 bytes. All phone inputs require +91 and ten digits beginning with 6–9.

| Method and path | Input | Result |
| --- | --- | --- |
| GET /health | None | Process health |
| GET /ready | None | Database ping, 503 if unavailable |
| POST /v1/activate | phone, inviteToken, displayName, passphrase | Account ID. Sign in separately |
| POST /v1/login | phone, passphrase | Access and refresh tokens |
| POST /v1/refresh | refreshToken | Replaces both tokens atomically |
| GET /v1/me | Bearer | Own account ID, role and display name |
| POST /v1/logout | Bearer | Ends this session |
| POST /v1/admin/invites | Owner bearer, phone, code | Member activation token and expiry |
| POST /v1/admin/revoke | Owner bearer, accountId, code | Ends all sessions for a member |
| POST /v1/admin/suspend | Owner bearer, accountId, code | Ends member sessions and blocks login |

Use a fresh authenticator code for each successful admin operation. Deliver invitation tokens privately after obtaining permission. An invite never verifies number ownership. Access expires after 15 minutes or at the session's absolute 30-day limit, whichever comes first. Refresh before access expires. Discard both old tokens after rotation.

For Render use `backend` as service root, `npm ci`, `npm start`, `HOST=0.0.0.0`, the platform port and `/ready`. Set secrets through the host. The API currently limits by socket peer and account. Configure a trusted proxy boundary before deployment or clients behind the proxy will share an IP quota.

Remaining [pilot work](../backend-plan.md) includes recovery, verified discovery, history grants, ledger authorization, hosting and log review, load checks and backup restoration.

## Second synthetic account

Keep `npm start` running on loopback. In a second private terminal in `backend/`, run `npm run pilot:invite`. Enter the synthetic owner number and passphrase, a different synthetic number and a fresh authenticator code. The command displays the private one-time token and signs out. Run `npm run pilot:activate` with the second number and token, then choose a display name and separate passphrase. Keep the terminal output private.

## Friends pilot

All routes below require a bearer token. Use synthetic data only. Never include bank details or contact information in an alias.

| Method and path | Input | Result |
| --- | --- | --- |
| POST /v1/friends/lookup | phone | Eligible verified account or a null match. No saved lookup |
| POST /v1/friends/guests | alias, optional phone | New private guest ID even for repeated names or numbers |
| GET /v1/friends/guests | Optional after query parameter from previous next value | Up to 50 own guests with lookup expiry |
| PATCH /v1/friends/guests/:guestId | alias or phone or both | Update alias, supply a number to start a new 90-day lookup, or send null to clear the number |

Phone lookups use versioned HMACs. Expiry leaves the guest profile intact. No guest operation grants access to history. Verification, automatic matching, review and shared ledger writes remain pending.
