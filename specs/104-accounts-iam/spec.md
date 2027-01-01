# #104 Tighten accounts IAM and add web sign-in replay protection

Source: Issue #104, from the PR #62 audit (S1, S4, S6, S7). Owner decisions, 2026-12-19: `cst-accounts` keeps
`datastore.entities.update` (the #73 admin decisions need it) and that is documented; the nonce is web only, iOS and Android are #248.

**Outcome.** The internet-facing accounts service can no longer call the disable API, the deletion job never sees the sign-in key, a key
rotation is a reviewed change, and a stolen web Google credential can't be exchanged on its own.

## Requirements
1. `cstAccounts` loses `firebaseauth.users.update`. The API stops calling `disable`; the deletion worker alone disables the user and
   revokes refresh tokens, when the hourly job next succeeds. Until then the `account_deletions/{uid}` marker refuses the API, the session service
   and the Firestore rules, as it does today.
2. `datastore.entities.update` stays, with the reason next to it.
3. The deletion job starts without `CST_IDENTITY_API_KEY`, has no env reference to the secret and no accessor binding on it.
4. Every `secret_key_ref` names a numbered version, committed in the `.tf` file so a rotation is a reviewed change: accounts 1, session
   signing 2, Deepgram 2 (what `latest` meant on 2026-12-19). The three rotation runbooks change with it.
5. Web nonce, per attempt:
   - The browser makes 32 random bytes (raw, base64url), gives Google SHA-256(raw) in hex as `nonce`, and sends the raw value with the
     credential to `/v1/auth/google`. Each credential uses it up; the next attempt gets a new one. It is never stored.
   - The service reads the credential's claims before the exchange, from the same string it forwards. It fails closed with 401 and no
     provider call. With a nonce sent, the claim must equal SHA-256 of it. With none sent, it goes on only if `aud` and `azp` are
     both non-empty strings and differ (an iOS or Android credential, until #248). A credential it can't parse is refused. The claims
     are unverified here, which is sound because `signInWithIdp` then verifies the signature over the same bytes.
   - The raw nonce also goes in the `signInWithIdp` postBody, as the Issue asks.
6. State bucket: only the deployer can read it. Owner steps and a read-only check, because the bucket is not managed by Terraform.
7. The job purges a deletion marker only when its state is `completed` (threat T9).

## Known limits
- A compromised accounts service can still write a deletion marker for any user, and the job would then erase that user (threat T3). The
  owner decided on 2026-12-19 to fix this before real students, in #257.
- The service is stateless, so someone holding both the credential and its raw nonce can replay them until the token expires.
- Not confirmed for Google tokens: that Identity Platform compares SHA-256(raw) with the claim. A live web sign-in must confirm it.
- Order matters: new service and job images, then the web app, then `terraform apply`. Web sign-in is down between the first two
  (`docs/runbooks/accounts-iam-rollout.md`).
