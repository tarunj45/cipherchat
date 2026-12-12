# API contracts

FastAPI exposes interactive OpenAPI documentation at `/docs`. Operations under `/api/v1` require a Supabase bearer session. Matrix protocol endpoints live on the separate homeserver.

| Method and path | Behavior |
| --- | --- |
| `GET /health` | Liveness for the API process |
| `GET /ready` | Supabase and Matrix configuration presence |
| `GET /api/v1/profile` | Caller’s profile or `null` |
| `PUT /api/v1/profile` | Set the caller’s display name and unique username |
| `GET /api/v1/preferences` | The caller’s profile discoverability preference |
| `PUT /api/v1/preferences` | Change exact-username discoverability |
| `POST /api/v1/directory` | Rate-limited exact username lookup for discoverable, messaging-enabled users |
| `POST /api/v1/messaging/session` | Obtain a Matrix token for the caller’s mapped Matrix identity and selected browser device ID |
| `DELETE /api/v1/messaging/devices/{device_id}` | Revoke the caller’s Matrix device and tombstone its ID when admin credentials are configured |
| `DELETE /api/v1/account` | Deactivate messaging and delete the caller’s Supabase account after fresh email verification and when admin credentials are configured |

Common responses use FastAPI’s `detail` structure. `401` means authentication failed, `403` means policy denied the operation, `409` means an account or username conflict, `422` means input failed validation, and `429` means a rate limit applies. `502` and `503` indicate an upstream or configuration issue.
