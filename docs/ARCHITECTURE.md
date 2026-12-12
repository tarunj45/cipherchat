# CipherChat architecture

```mermaid
flowchart LR
  A[Sender browser] -->|OAuth or email OTP| S[Supabase Auth]
  R[Recipient browser] -->|OAuth or email OTP| S
  A -->|Bearer session| V[FastAPI on Vercel]
  R -->|Bearer session| V
  V -->|Caller token and RLS| P[Supabase Postgres]
  V -->|Short-lived server assertion| M[Synapse]
  A -->|Ciphertext and Matrix sync| M
  R -->|Ciphertext and Matrix sync| M
  M --> D[Matrix Postgres and encrypted media]
```

## Boundaries

- **CipherCore** uses Matrix Rust crypto through `matrix-js-sdk`. The browser initializes keys, verifies identities through SAS, and encrypts content for cross-signed devices. The homeserver receives public device material and encrypted events. Account login and content verification are separate.
- **RelayEngine** uses a device-scoped IndexedDB outbox and the Matrix SDK’s HTTP sync and transaction semantics. The homeserver provides durable event history and recipient synchronization. Supabase is the durable store for account-side data.
- **Trust Center** exposes available devices and verification. A first device can establish cross-signing. A subsequent device needs verification by a device that already holds the signing keys. Service operators must configure an admin credential for remote coordinated revocation.
- **Media** uses the Matrix attachment format. File bytes are encrypted before upload. Filename, digest, and decryption material travel within the encrypted event. The cloud media store and network can see ciphertext size and access timing.

The original Redis worker and custom WebSocket relay were replaced by a Matrix homeserver so CipherChat can use maintained protocol behavior. The SolidJS app and project API still deploy independently to Vercel. The homeserver is a long-running service, and it uses its own verified PostgreSQL configuration.
