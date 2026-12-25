# Google and Apple account sign-in — LAB

## Implemented

The existing standalone gateway now supports Google and Apple via Supabase PKCE. Email OTP remains available. No new dependency or schema migration is required.

- `POST /auth/providers`: same-origin JSON request; returns only Google/Apple enabled booleans from the pinned Supabase settings endpoint. Missing/unavailable settings fail closed.
- `POST /auth/oauth/start`: allows only Google/Apple, requires the existing same-origin JSON protections, checks availability, applies an IP rate limit and sets encrypted browser-bound PKCE state.
- `GET /auth/oauth/callback` checks the pending flow and returns a no-store page without issuing a session. Its script removes the code from browser history and requests the same cross-tab cookie lock as email login and logout when Web Locks are available. Completing sign-in requires JavaScript.
- `POST /auth/oauth/complete` rechecks the code and flow marker against the current browser cookie and checks that the original session still matches. Only then does it exchange the code with the pinned Supabase token endpoint using the encrypted verifier, validate the token, user and active Supabase session, and create the opaque application session. Neither access nor refresh tokens are returned to the browser.
- Sign-in and sign-out pages also claim a shared IndexedDB record in one read/write transaction, including in tabs with Web Locks. This coordinates tabs with different access to Web Locks. Only a random owner and a 90-second expiry are stored. The owner releases it on completion, before navigating, or after an error. A competing action requires a manual retry. A stalled database open or transaction is bounded at 2.5 seconds and cannot replay a login. If IndexedDB is absent or access is denied with SecurityError, the page retains its previous Web Locks behavior. Overlap remains possible when neither mechanism is shared, with older pages, or after the expiry during extended suspension.
- The version suffix in the database name identifies the lease protocol. Open the installed IndexedDB version so a compatible schema change survives an app rollback. The writes store must still use explicit out-of-line keys without auto-increment. A missing store, unknown lease format or denied transaction blocks cookie writes. On a newer schema, respect any unexpired lease even if its duration exceeds 90 seconds. A change to the coordination protocol itself needs a separate compatibility plan.
- If the active lease was absent or expired and storing its replacement aborts with `QuotaExceededError`, the action can continue once under a Web Lock already held through the response. A competing claim, an unreadable record, a timeout or an unrelated abort does not qualify. Other cookie writes without Web Locks still require freeing storage before retrying.
- When that claim hits quota without a Web Lock, the explicit sign-out button can instead send one same-origin JSON POST to `/auth/revoke-session`. The server matches the sign-out page to the current session and refuses pending email or provider flows. It revokes the app session without sending cookie headers. The browser may retain the invalid identifier until expiry or replacement. The form returns to fresh sign-in after confirmation. A lost response requires manual retry. This does not serialize competing cookie writes on tabs that share neither locking mechanism.
- If a lease lookup fails or times out on the sign-out page, the first tap sends no request. The page warns that the account may still be open and offers an explicit server sign-out. This uses the same session-bound revocation endpoint. A busy lock or occupied lease gives only the retry message. A changed account hides both actions. A pending sign-in blocks revocation. A missing receipt leaves a manual retry available. This cannot repair an incompatible browser database or restore sign-in while the error persists.
- The temporary `__Host-dc_oauth` cookie is Secure, HttpOnly, SameSite=Lax and expires in ten minutes. AES-GCM additional authenticated data binds it to the application origin. Supabase manages the upstream OAuth `state`; PKCE binds the application's callback/code to the browser that initiated the same-origin POST.
- The normal `__Host-dc_session` cookie remains Secure/HttpOnly/SameSite=Strict. Successful replacement revokes the previous application session; cancel/failure leaves it intact. Success clears callback state. A stale completion request does not clear a newer flow. A failed exchange can leave the pending cookie until expiry or replacement. Provider authorization codes remain single-use.
- Return URLs are sanitized before storage and before redirection. Provider errors are reduced to fixed localized messages. Registration remains explicit; application identity resolution is by verified issuer/subject, never an email match or editable metadata. Reserved-email/staff protections remain unchanged.
- The low-level identity verifier remains OTP-only by default. The standalone integration explicitly opts into `otp` and `oauth` primary AMR methods; refresh/recovery/MFA do not create fresh primary-auth timestamps.
- Bilingual accessible sign-in buttons show availability honestly. Disabled providers do not become enabled during form locking/unlocking. Provider failure preserves email sign-in.

## Actual provider configuration found

Read-only inspection of DoctorCoach-Staging (`jbfkzkzcznfacsjdawmf`) on 2026-10-24 showed Google and Apple both disabled. Apple client IDs and OAuth secret were empty. Google's client-ID field contained a project label rather than an OAuth client ID. No secret was revealed, copied, generated or changed. Nonce checks and confirmed-email requirements were not weakened.

Application support alone does not activate the external providers. Real Google/Apple consent, callback, account identity and refresh/logout must be checked with an owner-authorized test account after setup.

## Owner setup handoff

Use only the LAB Supabase project. Do not put secrets in chat or Git.

1. Google: create/use a **Web application** OAuth client dedicated to DoctorCoach LAB. Configure `openid`, email and profile only; no calendar/health scopes. Add the LAB origin if required by the Google client.
2. Google authorized redirect URI: `https://jbfkzkzcznfacsjdawmf.supabase.co/auth/v1/callback`.
3. Enter the actual Google Client ID and Client Secret directly into the Google provider in Supabase, then enable it. Do not enable “Skip nonce checks” or email-less sign-in.
4. Apple: the owner needs Apple Developer configuration with Sign in with Apple, a Services ID for web OAuth, and the owner-managed signing key. Enter the Services ID and generated client secret directly into Supabase. The return URL is the same Supabase callback above.
5. Apple web OAuth client secrets expire; renew within the provider's six-month maximum. The private signing key must remain in the owner's secure key management, outside the repository.
6. Supabase URL Configuration must allow the exact application callback `https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev/auth/oauth/callback`. Do not add broad wildcard domains. The app itself uses this fixed callback and stores the final relative return target in encrypted state.
7. Test Google and Apple with a synthetic LAB account, including Apple private relay email, cancellation, refresh/logout, and preservation of an existing mapped DoctorCoach owner. Do not claim provider login works until this round trip succeeds.

Dashboard: https://supabase.com/dashboard/project/jbfkzkzcznfacsjdawmf/auth/providers

## Verification and references

Unit tests cover PKCE request shape, same-origin controls, encrypted cookie attributes, missing/corrupt/expired/replayed flows, provider cancellation, unavailable/unknown providers, explicit registration, owner preservation, session replacement/cancellation and cross-browser verifier mismatch. Existing auth, identity, permissions and OTP regressions run alongside them.

`scripts/oauth-browser-smoke.mjs` exercises the real standalone HTML/CSP in Chrome against isolated provider fixtures. Enabled-fixture screenshots are **not** proof of an active external provider.

Current documentation and changelog reviewed on 2026-10-24:

- https://supabase.com/docs/guides/auth/social-sign-in/auth-google
- https://supabase.com/docs/guides/auth/social-sign-in/auth-apple
- https://supabase.com/docs/guides/auth/sessions/pkce-flow
- https://supabase.com/docs/guides/auth/redirect-urls
- https://github.com/supabase/auth/blob/master/openapi.yaml (PKCE `auth_code`/`code_verifier` token exchange)
- https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook (primary OAuth authentication method)
- https://supabase.com/changelog.md; recent TLS-cipher deprecation and self-hosted API_EXTERNAL_URL change were checked. This app uses hosted Supabase and modern platform TLS; neither requires a project URL/protocol change here.
