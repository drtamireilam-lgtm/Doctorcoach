# Dedicated automatic-steps LAB routing (not deployed)

The canonical native/browser origin is
`https://doctorcoach-steps-lab.dr-tamireilam.workers.dev`. The
`steps-lab-router.ts` front door permits an independently administered
same-origin route boundary with private Worker HTTP service bindings (see
[Cloudflare Service Bindings HTTP](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/http/)).
The existing app gateway is not modified to hold a role RPC capability.

The following is the intended **binding graph**, not an attested or active
deployment. The destination script names below are proposed dedicated names,
to be independently verified before registration. No checked-in deploy
configuration enables this topology. The dedicated offline build below is not
a deployment candidate and intentionally uses no provisioned resources.

| Worker | Exact permitted bindings |
| --- | --- |
| `doctorcoach-steps-lab`, front door | `STEPS_LAB_APP` → `doctorcoach-steps-lab-app`; `STEPS_PARTICIPANT_INGRESS` → `doctorcoach-steps-lab-participant`; `STEPS_OPERATOR_INGRESS` → `doctorcoach-steps-lab-operator`. Default HTTP entrypoints only; no D1, R2, DO, signer, secret or role RPC. |
| `doctorcoach-steps-lab-app` | Dedicated app `DB`, private dedicated `BUCKET`, independent identity configuration and session key. No review, broker or signer binding. Build the existing full app with its private static assets and routing, not the generic shared LAB artifact. |
| `doctorcoach-steps-lab-participant` | `PARTICIPANT_REVIEW` → `doctorcoach-steps-lab-review` named `StepsParticipantReview`; `STEPS_REVIEW_RATE_DB` dedicated rate D1 and its separately generated HMAC secret. |
| `doctorcoach-steps-lab-operator` | `OPERATOR_REVIEW` → `doctorcoach-steps-lab-review` named `StepsIndependentOperator`; same dedicated rate D1 and independent review-rate secret. |
| `doctorcoach-steps-lab-review` | Dedicated app `DB`, independent identity configuration, matching app session key, volatile `STEPS_REVIEW_BROKER` DO and `STEPS_OPERATOR_SIGNER` → independently controlled private signer RPC; exact reviewed operator principal and pinned public key. No public HTTP. |
| Independently controlled signer | Private signing capability only; configured public trust and protected sign-only private key. No D1, R2, browser, credentials from the app, or public HTTP. No operational signer key/entrypoint provisioned by this PR. |

Only the front door may eventually have the canonical public route,
and only after review. All downstream Workers must have `workers_dev: false`,
`preview_urls: false`, no route/custom domain, and no preview or shared
environment override. Check actual deployed script IDs, named entrypoints,
bindings, routes, preview URLs, secret names and separate resource owning
accounts, not just config names: a service binding in a Preview can target
an existing deployed Worker. See [Cloudflare preview resource isolation](https://developers.cloudflare.com/workers/previews/resources/).
Never expose an additional raw role URL or bypass the front door.
The front door checks the exact target and a separate router opt-in, then
seven fixed role paths only. It preserves the original request URL and
body, does not perform arbitrary HTTP fetch/redirect, and never falls back
to the general app for expired/disabled/unmatched review routes. Roles
retain their own admission, live identity, consent and rate checks. The
router does not attest the operator, identity project, resource bindings,
or independent ownership. Same-origin compromise/stolen sessions remain
outside what path isolation can guarantee.

Before any real deployment: independently review/authorize a **new**
Supabase identity project; existing pilot and shared staging identities
are explicitly rejected even if both Steps identity variables are set to
the same wrong origin. Confirm project ownership, closed enrollment,
separate participant/operator accounts, OTP configuration, live session
RPC and revocation. Apply identity SQL only to the authorized new
project; verify grants and provider-session behavior. Review data
location separately. Install and verify the dedicated app/rate database
bindings and backup/restore, route/preview isolation, asset serving and
private signer separation. A route/binding error must not ever be
resolved by using the other LAB or pilot. Keep
`DC_STEPS_LAB_ROUTER_ENABLED`, `DC_STEPS_BACKGROUND_API_ENABLED`,
`DC_STEPS_OPERATOR_SERVICE_ENABLED`, `DC_STEPS_REVIEW_INGRESS_ENABLED`,
`DC_STEPS_REVIEW_UI_ENABLED` and native experimental controls off
until their independently reviewed gates are met; signed physical
devices and synthetic-only acceptance are still required.

Verification at 2026-12-24: actual local workerd integration
(`tests/steps-operator-service-d1.mjs` via existing full disposable D1
smoke) routes valid synthetic browser requests through the new front door,
real separate ingress Workers, named RPC, DO, synthetic signer and real
local D1. It verifies reserved-route and disabled/wrong-origin denial,
app fallback, Hebrew/English pages, no GET rate writes, participant/
operator authorization and rate isolation. Local application fallback
is a synthetic 418 marker, not the full Vinext application. Existing
browser and native CI remain separate. No remote service, actual
credentials, health data, or device acceptance.


## Dedicated offline full-app build (no deployment)

The Steps PR CI selects `DC_STEPS_LAB_OFFLINE_BUILD=true` instead of
`DC_ISOLATED_STAGING_BUILD=true`. Both switches together are rejected.
`standalone/wrangler.steps-offline.json` uses an offline-only script name,
the all-zero placeholder D1 ID, an offline-only bucket name (not a
provisioned bucket), no identity URL/key or session key, no public/preview
route, closed enrollment and all background/review/router flags off.
Do not turn this placeholder config into a deploy command. Existing shared
LAB/default build selection is unchanged; the offline target does not
package the experimental Judge motion application or enable its build.
The standalone CI artifact upload still contains evidence only, not
the built application or a deployable archive.

After the offline build, `verify-steps-offline-build.mjs` checks the
generated config and actual static files; `tests/steps-built-router-smoke.mjs`
mounts the built standalone bundle and its client assets behind the
actual front-door Worker using only disposable local workerd service
bindings. The synthetic app bindings use no remote provider; egress is
denied and checked, and the router is enabled only in the disposable
test instance. It checks real asset bytes, bilingual auth pages, same-origin
redirect, denial of forged account headers, and disabled native/review
routes. The local runtime uses the existing regression compatibility
date (2026-05-15), not the intended remote date (2026-10-14), because the
pinned local workerd binary predates the latter. The new full-bundle CI
step must pass on the exact candidate; the local config and gateway
fixture are not evidence of a complete Vinext build or live deployment.
Remote binding, assets, identity, signer, operator, route ownership and
actual signed device checks remain separate requirements.
