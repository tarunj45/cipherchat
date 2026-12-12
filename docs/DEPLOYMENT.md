# Deployment and publishing

Run the [release checks](TESTING.md) against the local stack before connecting a production branch. Use separate cloud credentials and databases for staging. The commands below are for a new repository and a new set of cloud resources.

| Platform | Deploy or configure |
| --- | --- |
| GitHub | One `cipherchat` repository containing this entire folder |
| Supabase | Account authentication, profiles, username directory, and device revocation records |
| Vercel | `apps/web` as a Vite project and `apps/api` as a separate FastAPI project |
| Railway or another persistent Docker host | `infrastructure/synapse` as the Matrix messaging service, with a persistent volume and a dedicated Postgres database |

## 1. Push the repository to GitHub

Create an empty repository named `cipherchat`. Start with a private repository if you want to review the first deployment before opening the source. From this folder, check `git status --short` and ensure all `.env` files, local databases, access tokens, and credentials are ignored.

```sh
git add .
git diff --cached --stat
git commit -m "Build CipherChat"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/cipherchat.git
git push -u origin main
```

Check GitHub Actions for the frontend build, API tests, and integrated messaging check. GitHub receives application files, migrations, and example configuration.

## 2. Provision Supabase

1. Create a Supabase project and save the project URL and publishable key. Apply the migrations from this folder with `supabase link --project-ref YOUR_PROJECT_REF` and `supabase db push --linked`. Review the target name when the CLI prompts for confirmation.
2. Enable Email Auth and configure custom SMTP. Set both the confirmation and magic-link templates to the checked-in `supabase/templates/sign-in.html`, which uses `{{ .Token }}`. Set the OTP length to six, expiry to 300 seconds, and resend delay to at least 60 seconds. Verify the configured abuse limits using staging accounts.
3. Keep the frontend origin in the Auth site URL. Add an exact allowlist entry for `https://YOUR-WEB-DOMAIN/auth/callback` after setting up Vercel.
4. Enable the Google provider. Copy Supabase’s Google callback URL into the Google Cloud OAuth client’s authorized redirect URIs. Configure the Google client ID and secret in Supabase. CipherChat asks Google for account identity and profile information.
5. If you enable passkeys, use the stable frontend domain as the WebAuthn relying party and set its exact HTTPS origin. Enable the provider in Supabase and set `VITE_ENABLE_PASSKEYS=true` only after testing registration and sign-in in staging.

[Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) · [Google sign-in](https://supabase.com/docs/guides/auth/social-login/auth-google) · [SMTP](https://supabase.com/docs/guides/auth/auth-smtp) · [Passkeys](https://supabase.com/docs/guides/auth/passkeys)

## 3. Deploy the Matrix messaging service

1. In Railway, import the GitHub repository and set the root directory to `infrastructure/synapse`. Railway detects the Dockerfile there. Attach a volume mounted at `/data`, set the target port to `8008`, and configure `/_matrix/client/versions` as the health-check path. Review platform and database costs before enabling the service.
2. Give the service a stable hostname. Set `MATRIX_SERVER_NAME` to that hostname and `MATRIX_PUBLIC_URL` to its HTTPS origin. Keep the server name unchanged after user identities and rooms have been created.
3. Generate a random signing secret with `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Store the same value as `MATRIX_JWT_SECRET` in the Matrix service and the FastAPI project. Keep it out of client variables and GitHub.
4. Provision a dedicated UTF-8 PostgreSQL database for Synapse with `C` collation and character type. Use a direct PostgreSQL connection, or a session-compatible connection verified for Synapse. Set `MATRIX_DATABASE_HOST`, `MATRIX_DATABASE_PORT`, `MATRIX_DATABASE_NAME`, `MATRIX_DATABASE_USER`, and `MATRIX_DATABASE_PASSWORD`. Use `verify-full` with a trusted server certificate when your provider supports it. The container uses `require` by default.
5. Back up the database and the `/data` volume, including its signing key and media. Check `/_matrix/client/versions` and confirm the service starts after a restart with the same data volume.

Use an operator-managed Synapse admin credential if you enable remote revocation or self-service account deletion. The API takes `MATRIX_ADMIN_TOKEN` and may use a separate `MATRIX_ADMIN_URL` for the administrative listener. Restrict that listener to your operators and API when your host supports private networking. Rotate the credential before its Synapse session expires. For account deletion, also set a Supabase server-only admin key as `SUPABASE_ADMIN_KEY` and enable `VITE_ENABLE_ACCOUNT_DELETION=true` after testing with disposable accounts.

[Railway Docker builds](https://docs.railway.com/builds/dockerfiles) · [Railway volumes](https://docs.railway.com/volumes) · [Railway costs](https://docs.railway.com/pricing/plans) · [Synapse Postgres](https://element-hq.github.io/synapse/latest/postgres.html) · [Synapse Admin API](https://element-hq.github.io/synapse/latest/usage/administration/admin_api/)

## 4. Deploy both Vercel projects

| Project | Root directory | Variables |
| --- | --- | --- |
| `cipherchat-api` | `apps/api` | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `WEB_ORIGINS`, `MATRIX_URL`, `MATRIX_SERVER_NAME`, `MATRIX_JWT_SECRET` |
| `cipherchat-web` | `apps/web` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_API_URL`, `VITE_MATRIX_URL` |

1. Import the same GitHub repo twice. Pick FastAPI with Python 3.13 for the API and Vite with Node.js 22 for the web app.
2. Use the Matrix HTTPS origin for `MATRIX_URL` and `VITE_MATRIX_URL`. Set `VITE_API_URL` to the Vercel API’s HTTPS origin.
3. Put the exact Vercel production web origin in `WEB_ORIGINS`. Separate preview and production secrets. Add the production OAuth callback to Supabase and redeploy after changing any `VITE_` variable.
4. Verify `/health` and `/ready` on the API, then run the staging checklist from two independent browser sessions. Verify Android and desktop PWA installation, the production CSP, and service-worker offline fallback before opening public sign-up.

Retain the last known-good Vercel deployments. Back up Supabase and Synapse before schema or homeserver upgrades. Deployment rollback restores application code. Database and volume restores require a coordinated recovery procedure because the services persist different parts of the account and messaging state.

[Vercel monorepos](https://vercel.com/docs/monorepos) · [FastAPI on Vercel](https://vercel.com/kb/guide/ship-a-fastapi-app-on-vercel)
