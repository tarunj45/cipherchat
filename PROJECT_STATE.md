# Project state

## 12 December 2026 · Messaging implementation and release checks

- Added Matrix-backed encrypted one-to-one chat, account-to-Matrix session brokering, a rate-limited username directory, conversation invitations, a responsive workspace, and a Trust Center.
- Added SAS verification, encrypted recovery, remote device revocation with operator credentials, local encrypted outbox and retry, delivery acknowledgements, history pagination, local search, replies, encrypted files, account privacy controls, optional passkeys, and fresh-OTP account deletion with operator credentials.
- Added installable PWA assets and an offline page, security and privacy pages, GitHub CI, persistent Synapse container setup, and the GitHub/Supabase/Vercel/Railway publishing runbook.

### Verified

- Production TypeScript and Vite build passed. Vite reports a size warning for the lazy-loaded Matrix SDK chunk. The production npm advisory check reported zero vulnerabilities during this run.
- Thirteen API tests passed. Authorization and destructive-operation target checks used provider fixtures and did not modify real accounts.
- Five independent browser checks passed. These covered mobile and desktop routes, encrypted IndexedDB queue persistence and tamper rejection, attachment encryption and tamper rejection, and real Matrix WASM protocol encryption with a simulated key relay. An unrelated fixture client could not decrypt the event.
- The production Chromium preview passed the CSP, PWA manifest and icons, offline fallback, and public-only service-worker cache checks.
- All migrations passed PostgreSQL runtime checks in PGlite with fixture Auth roles for profile uniqueness and privacy, directory throttling, and device revocation isolation. PostgREST and real Auth still need integrated verification.
- Local Matrix protocol benchmark completed 30 sequential observations with an established session, at 1.4 ms median and 1.9 ms p95. These measure local cryptographic work rather than live network delivery.

### Release gate

- The real two-user Playwright suite is wired to an isolated Supabase, Synapse, and FastAPI stack. This Windows workstation has no Docker engine or WSL Linux distribution for running that stack. The test has yet to pass against live services, so the release gate remains open.
- Google OAuth, production SMTP, optional passkeys, coordinated device revocation, and account deletion require a configured project and controlled staging accounts. Browser alerts currently require an open app session. Scheduled message expiry, push delivery to closed browsers, production load tests, and optional group and call features remain open.
- No remote repo, production service, public URL, or production benchmark has been created.

## 12 December 2026 · Account foundation

- Created the local `main` Git repository, SolidJS app, FastAPI app, and Supabase project configuration.
- Added Google OAuth and email OTP flows, a session-gated profile editor, and a profile API backed by a Supabase migration with row-level security.
- Added two-project Vercel setup instructions, GitHub Actions build checks, and an initial threat model and protocol decision record.
- The web lockfile pins resolved dependencies. The backend pins FastAPI, Uvicorn, and its development dependencies.

### Verified locally

- TypeScript and the Vite production build passed. The npm production dependency audit reported zero known vulnerabilities at the time of the check.
- Headless Chromium smoke tests passed for the landing page, sign-in navigation, and signed-out route protection at 390 × 844 and 1440 × 900.
- Seven FastAPI tests passed for health, missing configuration, session requirements, and the profile contract. Supabase calls in these API tests use controlled fixtures.
- Applied the profile migration in PGlite with fixture Supabase roles and a fixture `auth.uid()`. Verified profile creation/update, username uniqueness, cross-account isolation, and anonymous denial.
- Matrix Rust crypto WASM 19.2.0 initialized in Chromium and retained separate browser-context device identities in IndexedDB across reload. This check exercised identity initialization and persistence.

### Pending integration and release

- A running Supabase project is needed to verify issued OTPs, OAuth callbacks, sessions, and the profile API end to end. Local Docker and the Supabase CLI were unavailable on this workstation during the checks. Hosted checks require an explicitly selected Supabase project and provider configuration.
- Encrypted message exchange, delivery persistence, device verification, offline recovery, PWA installation, notifications, and production benchmarks remain open. See [Backlog](BACKLOG.md).
- GitHub publication and public deployment are pending approval and the messaging release gate. No production URL or benchmark results exist yet.
