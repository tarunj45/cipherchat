# Backlog

| ID | Priority | Task | Status | Dependency | Acceptance |
| --- | --- | --- | --- | --- | --- |
| AUTH-1 | P0 | Account and profile foundation | Implemented locally | — | Web build, API contract tests, and profile migration isolation checks pass. |
| AUTH-2 | P0 | Verify real OTP, Google sign-in, and profile persistence | Pending environment | Supabase, SMTP, Google credentials | Two independent accounts sign in and retain separate profiles after refresh. |
| AUTH-3 | P0 | Session, privacy, contacts, and deletion workflows | Implemented, staging pending | AUTH-1 and operator credentials | Account controls are authorized server-side and have integration tests. |
| E2EE-1 | P0 | Prove browser protocol and server requirements | Browser protocol fixture passed | Synapse integration pending | Two independent clients exchange authenticated encrypted messages using the protocol's supported API behavior. Record licensing and required server capabilities. |
| E2EE-2 | P0 | Build CipherCore and Trust Center | Implemented, staging pending | E2EE-1 and operator credentials | Device enrollment, verification, identity changes, recovery, and revocation are covered by multi-client tests. |
| MSG-1 | P0 | Build conversations, RelayEngine, and the messaging workspace | Implemented, full-stack test pending | Local Supabase and Synapse | Authorized clients exchange ciphertext with durable acceptance, cursor recovery, retries, and deduplication. |
| WEB-1 | P0 | Add PWA install and offline fallback | Production preview passed | Device installation checks pending | Verify installation on supported browsers and ensure that service worker caches contain public assets only. |
| REL-1 | P0 | Complete release validation and deploy | Open | AUTH-2, AUTH-3, E2EE-2, MSG-1, WEB-1, release approval | Measured benchmark results, security checks, hosted smoke tests, and rollback documentation are available. |
| ADV-1 | P1 | Attachments, browser alerts, passkeys, and encrypted recovery | Implemented, staging pending | Core messaging and provider configuration | Each enabled feature passes its security and recovery checks. |
| ADV-2 | P1 | Closed-app push notifications and disappearing messages | Open | Push and retention lifecycle design | Verify cleanup and privacy on supported platforms. |
| ADV-3 | Future | Groups and calls | Open | Reviewed protocol and infrastructure design | End-to-end security and membership behavior pass multi-client checks. |
