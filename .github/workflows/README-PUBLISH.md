# Publishing to npm

This repo uses GitHub Actions to publish the package to npm when a GitHub Release is published. The workflow file lives at `.github/workflows/publish.yml`.

## 1. Get an npm token

1. Log in to [npmjs.com](https://www.npmjs.com/).
2. Click your avatar (top-right) → **Access Tokens**.
3. Click **Generate New Token** → **Classic Token** → choose **Automation** (works with 2FA-enabled accounts; bypasses OTP for CI).
4. Copy the token (starts with `npm_...`). You will not see it again.

> If the package is scoped to an org (it is **not** here — `ibs-70v-calculator-mcp` is unscoped), make sure the token has publish rights to that org.

## 2. Add `NPM_TOKEN` to repo Secrets

1. Open the repo on GitHub → **Settings** → **Secrets and variables** → **Actions**.
2. Click **New repository secret**.
3. **Name:** `NPM_TOKEN`
4. **Value:** paste the `npm_...` token from step 1.
5. Click **Add secret**.

## 3. Trigger a publish

You have two options.

### Option A — Create a GitHub Release (recommended)

1. Bump `version` in `package.json` (follow semver) and commit + push to `main`.
2. On GitHub: **Releases** → **Draft a new release**.
3. **Choose a tag:** create a new one like `v1.0.0` (must match `package.json` version, prefixed with `v` is fine; the workflow does not parse the tag).
4. **Target:** `main`.
5. Fill in title and notes → **Publish release**.
6. The `Publish to npm` workflow runs automatically. Watch it under the **Actions** tab.

### Option B — Manual dispatch

1. Go to **Actions** → **Publish to npm** in the left sidebar.
2. Click **Run workflow** → select `main` → **Run workflow**.
3. This publishes whatever version is currently in `package.json` on `main`. If that version was already published, the run will fail (npm rejects duplicate versions) — bump the version first.

## 4. Verify

After the workflow finishes:

- Package page: <https://www.npmjs.com/package/ibs-70v-calculator-mcp>
- Verify provenance badge is shown (we publish with `--provenance`, which requires `id-token: write` permission — already set in the workflow).
- Install test: `npx ibs-70v-calculator-mcp` should fetch and run the server.

## 5. (Optional) Submit to the MCP Registry

`package.json` includes the `mcpName` field (`io.github.austhen-xcene/ibs-70v-calculator-mcp`) required by the MCP Registry. After the package is live on npm, follow the [MCP Registry submission guide](https://github.com/modelcontextprotocol/registry) to list the server.

## Troubleshooting

- **`npm ERR! 403 Forbidden`** — the `NPM_TOKEN` is invalid, expired, or lacks publish rights. Generate a fresh **Automation** token and update the secret.
- **`npm ERR! 402 Payment Required`** — `--access public` was missing on a scoped package. This workflow already passes `--access public`, so unscoped packages are fine.
- **`provenance` errors** — make sure the workflow has `permissions: id-token: write` (already set). Provenance only works on public packages published from GitHub Actions.
- **Duplicate version** — bump `version` in `package.json` before re-running.
