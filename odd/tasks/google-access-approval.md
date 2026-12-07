# Google sign-in and access approval
Objective: Google sign-in with server-authorized TUP profiles; feature branch `feat/google-access-approval`.
Delivery: single-pr reviewable work unit; Vitest and isolated Firebase Auth/Firestore emulators. No remote operations.

## Specs

- S1. “el acceso con Google y la configuración del primer administrador sin contraseña, manteniendo el acceso solo para cuentas autorizadas”. Google identity plus a valid active profile is required in the cloud. The one-time bootstrap requires operator secret and verified Google identity; password fixtures remain emulator-only.
- S2. “si el usuario no tiene permiso que le mande una pantalla para que el admin decida si le da acceso o no algo como solicitar acceso o yo que se”. A verified Google user without a profile can explicitly request access; requests confer no privileges. An authorized administrator can approve as coordinator (default) or reject; only a superadministrator can grant the administrator role through this flow.

## Tasks

- [x] T1 · S1–S2 · inline implementation (single coupled workflow); delegated exploration and independent high-risk verification · RED missing request endpoint (404); GREEN 2 integration scenarios, 85 unit tests, lint, typecheck, browser request smoke and independent verdict PASS. Tip commit contains this work unit; native review pending.

## Log

- L1. “Si implementalo tambien si el usuario no tiene permiso que le mande una pantalla para que el admin decida si le da acceso o no algo como solicitar acceso o yo que se”
- L2. “Si” authorized the available replacement model for delegated exploration. Baseline: `4dbf563`; unrelated local academic rollover changes excluded.
- L3. APIs, login, bootstrap and admin decision are co-dependent. One cohesive work unit exceeds the advisory 400-line target (tests included); no artificial split.
- L4. Local Chromium at 390 px completed the Google emulator popup, explicit request, pending message and no session cookie. Isolated production build and legacy auth-session, bootstrap and provisioning checks passed. No contact with live Firebase; activation of Google provider and cloud smoke remain deployment steps.
- L5. Independent verifier passed S1 and S2 with no blockers; identity, authz, request, and immutable denial probes added to committed tests. Risk: item 2 (authentication and role grants).
