# CipherChat

CipherChat is an encrypted one-to-one messaging web application. Sign in with an email code or Google, find a contact by username, compare security codes, and exchange messages and files. The web app queues messages locally during a connection interruption and shows when a server accepted a message, a verified device decrypted it, or the recipient shared a read receipt.

[Project state](PROJECT_STATE.md) · [Architecture](docs/ARCHITECTURE.md) · [Testing](docs/TESTING.md) · [Deployment and publishing](docs/DEPLOYMENT.md)

## Repository

| Path | Purpose |
| --- | --- |
| `apps/web` | SolidJS and TypeScript web application |
| `apps/api` | FastAPI endpoints and API tests |
| `supabase` | Auth email templates, local service settings, and Postgres migrations |
| `infrastructure/synapse` | Container for Matrix encrypted event storage and message synchronization |
| `docs` | Architecture decisions, deployment configuration, and security model |
| `.github/workflows` | Frontend, API, and isolated full-stack checks |

## Local development

Install Node.js 22.14 or later, Python 3.13, a running Docker engine with Compose, and the Supabase CLI 3.6.0. From the repository root, copy `.env.example` to `.env` and generate a random `MATRIX_JWT_SECRET` of at least 32 bytes. Put that value into the root `.env` and the API’s `.env`.

```sh
supabase start
supabase status
docker compose up -d --build --wait
```

Copy each app’s `.env.example` into `.env` in the same directory. Use the local API URL and Supabase publishable key printed by `supabase status`. If the CLI displays an `anon` key, it can serve as the public key for the local stack. The defaults point the browser and API to the local Matrix server.

From `apps/api`:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m uvicorn main:app --env-file .env --host 127.0.0.1 --port 8787
```

On macOS or Linux, use `.venv/bin/python` in the final two commands.

From `apps/web`:

```sh
npm ci
npm run dev
```

Visit `http://127.0.0.1:5173`. Request an email code and find it at `http://127.0.0.1:54324`. Fill out your profile and open Messages. Create a second account in a separate browser context, open Messages there, and use the first account to send an invitation by username. Once the second account accepts, compare security codes and send a message. FastAPI serves OpenAPI at `http://127.0.0.1:8787/docs`.

Google sign-in requires a configured provider. Passkey sign-in, remote revocation, and account deletion require the credentials and flags in the deployment guide. Export a recovery key in the Trust Center before signing out if this is your only verified browser.

## Checks

Run `npm run build` and `npm test` in `apps/web`. Run `python -m unittest discover -s tests -v` in `apps/api`. Set `CIPHERCHAT_E2E=1` for the Playwright run once the entire local stack is up. See [Testing](docs/TESTING.md) for the staging checks.

Stop the services with `docker compose stop` and `supabase stop` to preserve their data for the next session.

[Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) · [Matrix client protocol](https://spec.matrix.org/latest/client-server-api/)
