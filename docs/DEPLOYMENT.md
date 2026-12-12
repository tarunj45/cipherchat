# Deployment and publishing

## Current $0 staging scope

The selected staging setup uses GitHub, Supabase Free, and Vercel Hobby. These services host source control, account data and authentication, and the website and account API. The Matrix service is a separate dependency for conversations and files. Leave the Matrix variables unset unless a homeserver is approved and verified. Supabase's default sign-in email can use a link for staging accounts. Use custom SMTP and the checked-in templates when releasing six-digit codes to the intended audience.

Run the [release checks](TESTING.md) against the local stack before connecting a production branch. Use separate cloud credentials and databases for staging. The commands below are for a new repository and a new set of cloud resources.

| Platform | Deploy or configure |
| --- | --- |
| GitHub | One `cipherchat` repository containing this entire folder |
| Supabase | Account authentication, profiles, username directory, and device revocation records |
| Vercel | `apps/web` as a Vite project and `apps/api` as a separate FastAPI project |
| Render Free | `infrastructure/synapse` as the Matrix messaging service. It stores encrypted events in Postgres and encrypted files in Supabase Storage. |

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

1. Create a Supabase project and save the project URL and publishable key. Apply the migrations from this folder with `supabase link YOUR_PROJECT_REF` and `supabase db push --remote`. Review the target name when the CLI prompts for confirmation.
2. Enable Email Auth and configure custom SMTP. Set both the confirmation and magic-link templates to the checked-in `supabase/templates/sign-in.html`, which uses `{{ .Token }}`. Set the OTP length to six, expiry to 300 seconds, and resend delay to at least 60 seconds. Verify the configured abuse limits using staging accounts.
3. Keep the frontend origin in the Auth site URL. Add an exact allowlist entry for `https://YOUR-WEB-DOMAIN/auth/callback` after setting up Vercel.
4. Enable the Google provider. Copy Supabase’s Google callback URL into the Google Cloud OAuth client’s authorized redirect URIs. Configure the Google client ID and secret in Supabase. CipherChat asks Google for account identity and profile information.
5. If you enable passkeys, use the stable frontend domain as the WebAuthn relying party and set its exact HTTPS origin. Enable the provider in Supabase and set `VITE_ENABLE_PASSKEYS=true` only after testing registration and sign-in in staging.

[Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) · [Google sign-in](https://supabase.com/docs/guides/auth/social-login/auth-google) · [SMTP](https://supabase.com/docs/guides/auth/auth-smtp) · [Passkeys](https://supabase.com/docs/guides/auth/passkeys)

## 3. Deploy the Matrix messaging service

1. In Render, create a **Free** Docker web service from the GitHub repository and set its root directory to `infrastructure/synapse`. Keep the Dockerfile path at `./Dockerfile` and configure `/_matrix/client/versions` as the health-check path. Render Free can take about a minute to wake after being idle and discards local files on restarts.
2. Give the service a stable hostname. Set `MATRIX_SERVER_NAME` to that hostname and `MATRIX_PUBLIC_URL` to its HTTPS origin. Keep the server name unchanged after user identities and rooms have been created.
3. Generate a random signing secret with `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Store the same value as `MATRIX_JWT_SECRET` in the Matrix service and the FastAPI project. Keep it out of client variables and GitHub.
4. Provision a dedicated UTF-8 PostgreSQL database for Synapse with `C` collation and character type. Use a direct PostgreSQL connection, or a session-compatible connection verified for Synapse. Set `MATRIX_DATABASE_HOST`, `MATRIX_DATABASE_PORT`, `MATRIX_DATABASE_NAME`, `MATRIX_DATABASE_USER`, and `MATRIX_DATABASE_PASSWORD`. Use `verify-full` with a trusted server certificate when your provider supports it. The container uses `require` by default.
5. Create a private Supabase Storage bucket for Matrix ciphertext. Set `MATRIX_S3_BUCKET`, `MATRIX_S3_ENDPOINT`, `MATRIX_S3_REGION`, `MATRIX_S3_ACCESS_KEY_ID`, and `MATRIX_S3_SECRET_ACCESS_KEY`. Use S3 credentials restricted to the staging project. The project's S3 access keys can reach every bucket in that project.
6. Set `MATRIX_EPHEMERAL_HOST=true` and generate a second independent random value for `MATRIX_INSTANCE_SECRET`. Store it in Render and back it up securely. It preserves the Synapse identity across free-tier restarts. Verify `/_matrix/client/versions` and check that chat history and encrypted files survive a restart.

Use an operator-managed Synapse admin credential if you enable remote revocation or self-service account deletion. The API takes `MATRIX_ADMIN_TOKEN` and may use a separate `MATRIX_ADMIN_URL` for the administrative listener. Restrict that listener to your operators and API when your host supports private networking. Rotate the credential before its Synapse session expires. For account deletion, also set a Supabase server-only admin key as `SUPABASE_ADMIN_KEY` and enable `VITE_ENABLE_ACCOUNT_DELETION=true` after testing with disposable accounts.

[Render Free](https://render.com/docs/free) · [Render Docker hosting](https://render.com/hosting/docker) · [Supabase S3 authentication](https://supabase.com/docs/guides/storage/s3/authentication) · [Synapse Postgres](https://element-hq.github.io/synapse/latest/postgres.html) · [Synapse Admin API](https://element-hq.github.io/synapse/latest/usage/administration/admin_api/)

## 4. Deploy both Vercel projects

| Project | Root directory | Variables |
| --- | --- | --- |
| `cipherchat-api` | `apps/api` | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `WEB_ORIGINS`, `MATRIX_URL`, `MATRIX_SERVER_NAME`, `MATRIX_JWT_SECRET` |
| `cipherchat-web` | `apps/web` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_API_URL`, `VITE_MATRIX_URL` |

1. Import the same GitHub repo twice. Pick FastAPI with Python 3.13 for the API and Vite with Node.js 22 for the web app.
2. Use the Matrix HTTPS origin for `MATRIX_URL` and `VITE_MATRIX_URL`. Set `VITE_API_URL` to the Vercel API’s HTTPS origin.
3. Put the exact Vercel production web origin in `WEB_ORIGINS`. Separate preview and production secrets. Add the production OAuth callback to Supabase and redeploy after changing any `VITE_` variable.
4. Verify `/health` and `/ready` on the API, then run the staging checklist from two independent browser sessions. Verify Android and desktop PWA installation, the production CSP, and service-worker offline fallback before opening public sign-up.

Retain the last known-good Vercel deployments. Back up the databases, Matrix instance secret, and encrypted files before upgrades. Deployment rollback restores application code. Database and storage restores require a coordinated recovery procedure because the services persist different parts of the account and messaging state.

[Vercel monorepos](https://vercel.com/docs/monorepos) · [FastAPI on Vercel](https://vercel.com/kb/guide/ship-a-fastapi-app-on-vercel)
