# ADR-0007: Age assurance boundary — adult-only policy, provider adapter, human escalation

- Status: Accepted
- Date: 2026-12-18
- Phase: 1 (schema + config boundary); provider integration in Phase 7

## Context

Kismet is a social video network where strangers meet live. The product policy is adults only
(18+) at launch. Self-declared date of birth is a policy gate, not proof of age, and minors
must not be able to register. Several jurisdictions (for example the UK Online Safety Act,
US state age-verification laws, EU member rules) may require age assurance or estimation
before access to some features, and the applicable law depends on where Kismet launches and
where users are. The directive requires an explicit age assurance boundary, an honest
statement that there is no reliable automated detection, human escalation, and no silent
recording.

## Decision

- **Policy**: registration requires a date of birth; users under 18 are refused
  (`MINIMUM_REGISTRATION_AGE = 18` in `@kismet/auth`). The product is not offered to minors,
  and under-18 accounts found later are suspended and removed under supervision.
- **Boundary in data**: `users.date_of_birth`, `users.age_assurance_status`
  (`self_declared` → `pending` → `verified` → `failed` → `not_required`), `users.age_assured_at`.
  No provider reference or document is stored unless a chosen provider legally requires a
  reference id; identity documents, selfies and videos are never stored by Kismet.
- **Boundary in config**: `AGE_ASSURANCE_PROVIDER` (default `none`). `none` records only the
  self-declared date of birth. A provider adapter interface will be implemented in Phase 7;
  the contract is: `startConsent(userId)`, `verify(userId, callbackPayload)` returning only
  `{ status: 'verified' | 'failed' | 'pending', assuranceLevel, reference? }`, and an audit
  entry per check. **A provider is never simulated or marked `verified` in code**; if no
  provider is configured, status stays `self_declared` and the product must not claim
  otherwise.
- **Jurisdiction logic**: before launch, counsel determines which launch jurisdictions
  require assurance and for which features. `AGE_ASSURANCE_PROVIDER` is global per deployment
  until a jurisdictions configuration is added; if a required provider is not configured for
  a jurisdiction that needs it, that configuration is **not acceptable for launch**.
- **Human escalation**: age concerns are routed into the moderation workflow
  (`moderation_cases`, category/immediate priority) for a human decision; an appeal path
  exists. Automated checks never silently ban, and automated signals only flag.
- **No automated media scanning**: Kismet does not claim to detect minors from video or
  images. Such signals, if a provider offers them, are optional flags for human review only
  and are never recorded as proof.
- **UX**: clear adult-only notice at registration; privacy notice explains what an assurance
  provider would receive; users can see their status in the safety centre (Phase 7).

## Alternatives considered

- **Self-declared age only**: simplest, but not acceptable in a growing list of jurisdictions
  for adult social video; kept as the Phase 1 baseline for local development only.
- **Document upload handled by Kismet**: highest privacy and security risk (sensitive ID
  data); rejected — any document capture must happen with an external specialist provider.
- **Reusable third-party age tokens / device-level age signals**: provider-dependent; fits
  the adapter later, not required for the first integration.
- **Building in-house face-age estimation**: unreliable, biased, legally sensitive, and
  conflicts with the no-automated-claims promise; rejected.

## Consequences

- Phase 7 can add a provider without touching registration/login/domain logic beyond the
  adapter and a `pending/failed` gate on matching features.
- Until a provider is selected and configured, **launch jurisdictions that require assurance
  are blocked** — this is listed as a blocked external dependency in `PROJECT_STATUS.md`.
- Privacy notice (`PRIVACY.md`) and `TRUST_AND_SAFETY.md` state the self-declaration
  limitation plainly so marketing and docs cannot overstate verification.
