# Wikihub operations runbook

This runbook covers the manual setup that must happen in the Azure tenant and on
GitHub before the CI/CD workflows in `.github/workflows/` can deploy. None of the
steps store a secret in this repository: credentials are exchanged at runtime
through OIDC and Key Vault secret references.

## 1. Entra app registration

Create one Entra ID **app registration** per environment (dev and prod) that the
GitHub Actions workflows authenticate as.

- Create the app registration (e.g. `wikihub-dev-oidc` and `wikihub-prod-oidc`).
- Record the **Application (client) ID** and the **Directory (tenant) ID**; these
  become the `AZURE_CLIENT_ID` and the tenant of the `AZURE_SUBSCRIPTION_ID`
  GitHub secrets. Do not create or use a client secret - the workflows use
  federated credentials (OIDC) only.
- Assign the app registration the roles it needs on the target resource group:
  - `Container Apps Contributor`
  - `AcrPush` (or `Acr Administrator` if you prefer the registry role)
  - `Key Vault Secrets Data Offloader` / `Key Vault Secrets User`
  - `Managed Identity Operator` (to attach the user-assigned identity)
  - `Reader` on the Log Analytics workspace
- The app registration's group claims should map to the wiki roles your instance
  uses (admin / editor / reader), matching the roles configured in the wiki app.

## 2. GitHub App

Create a **GitHub App** per environment that the wiki app uses to read and write
the wiki repositories.

- Create the app with only the permissions it needs: Contents (read/write),
  Metadata (read), and Webhooks (read/write) on the wiki repositories.
- Install the app on each wiki repository it should manage (the pilot wiki for
  the dry run, plus any other wikis).
- Store the app's private key and the webhook signing secret in Key Vault (see
  below) - never in the repo or in workflow files. The app ID and installation
  ID are non-secret and can live in GitHub variables.

## 3. Key Vault

Provision one **Key Vault** per environment (created by `infra/modules/identity.bicep`).
Store the following secrets, which the Container App pulls in at runtime via
user-assigned-identity secret references:

- `github-token` - a token (or app-derived token) the web app uses for the GitHub API.
- `session-secret` - the `WIKIHUB_SESSION_SECRET` used to sign session cookies.

Grant the user-assigned managed identity the `Key Vault Secrets User` role and an
access policy so it can read these secrets.

## 4. OIDC federated credentials

Wire each app registration to this repository with a federated credential so the
workflows authenticate without a client secret:

- In the app registration, under **Certificates, keys and secrets**, add a
  **Federated credential** of type OIDC.
- Issuer: `https://token.actions.githubusercontent.com`
- Subject: `repo:<owner>/<repo>:ref:refs/heads/main` (for `deploy-dev`) and
  `repo:<owner>/<repo>:ref:refs/tags/v*` (for `deploy-prod`), plus
  `repo:<owner>/<repo>` for the pull-request `ci` job.
- The `azure/login@v2` steps already use `client-id` + `subscription-id` and
  `id-token: write`; no secret is involved.

## 5. Webhook

Point a **push webhook** at the deployed app so new content becomes visible
without a restart (the webhook endpoint lands in M22):

- Webhook URL: `https://<fqdn>/api/webhooks/github`
- Content type: `application/json`, events: `push` (and `issues` if you use the
  issue-based edit flow).
- Set the same value in Key Vault (`webhook-secret`) as the webhook signing
  secret on GitHub so the app can verify the signature.

## 6. Environment variables and variables

| Name | Where | Notes |
| --- | --- | --- |
| `AZURE_CLIENT_ID` | GitHub secret | Entra app registration client ID (OIDC) |
| `AZURE_SUBSCRIPTION_ID` | GitHub secret | Target subscription |
| `AZURE_REGISTRY_NAME` | GitHub variable | Container Registry name |
| `AZURE_RESOURCE_GROUP_DEV` | GitHub variable | Dev resource group |
| `AZURE_RESOURCE_GROUP_PROD` | GitHub variable | Prod resource group |
| `WIKIHUB_GITHUB_REPOS` | Bicep param / env | Comma-separated owner/repo list |
| `WIKIHUB_APP_BASE_URL` | Bicep param / env | Public base URL of the app |
| `WIKIHUB_GITHUB_TOKEN` | Key Vault secret ref | GitHub API token (name `github-token`) |
| `WIKIHUB_SESSION_SECRET` | Key Vault secret ref | Cookie signing secret |

## 7. Deploy and rollback

- **Dev** deploys automatically on every push to `main` (`deploy-dev.yml`): build
  and push the image, apply `infra/main-dev.bicep`, then smoke-test
  `/healthz` and `/wiki/Home` on the returned FQDN. Dev scales to zero.
- **Prod** deploys from a version tag (`v*`) and is gated by the `prod`
  environment approval (`deploy-prod.yml`) using `infra/main-prod.bicep`, which
  always keeps at least one replica.
- To **rollback**, re-run the deploy with the previous image tag:
  `az deployment group create -g <rg> -f infra/main-dev.bicep -p image=<registry>.azurecr.io/wikihub:<previous-sha>`.
- To **smoke test** manually:
  `curl -fsS https://<fqdn>/healthz` and `curl -fsS https://<fqdn>/wiki/Home`.
- Container health is also tracked by the Dockerfile `HEALTHCHECK` and surfaced
  in Application Insights / Log Analytics.

## 8. Assumptions

- `az` is not available on developer laptops, so the Bicep `what-if` and real
  deployments only run in CI; the local `pnpm infra-check` performs structural
  checks and a real container smoke test in place of them.
- The Container App container name is `<namePrefix>-wiki` (e.g. `wikihub-dev-wiki`),
  which the smoke tests query for its ingress FQDN.