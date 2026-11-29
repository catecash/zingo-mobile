# Codex quick start: Zingo mobile wallet

## Start with Codex

Open this repository as the Codex workspace and ask Codex to read `AGENTS.md` (if present), `README.md`, and this guide. Tell it your operating system, target network, and whether you want a local preview or a hosted instance. Let it inspect the current branch, available tools, and configuration before it changes anything. Ask it to report the commands it ran and the observed result.

## Credentials

Give Codex **paths and variable names**, never secret values in a prompt. Put API keys, RPC cookies, OAuth credentials, wallet material, and SSH keys in ignored local files or restricted host secret storage. If a service needs a secret, mount a read-only file from outside the Docker build context. Keep server-side secrets out of Git, image layers, build arguments, and container environment variables. Client API keys embedded in browser or mobile builds can be extracted by users; use only keys intended for public clients. Public payout and receiving addresses are configuration, not private keys. Have Codex check tracked and staged files for secrets before any commit or push.

## Install and verify

Install the Node/Yarn and Android or iOS toolchains described in `README.md`, then run `yarn install --frozen-lockfile`, `yarn typecheck`, and `yarn test`. Follow existing `AGENTS.md` and `DESIGN.md` for changes.

## Configuration for this repository

`SWAPKIT_API_KEY` is optional for ordinary builds. `scripts/generate-swapkit-secrets.js` writes it into ignored `app/swap/swapKitSecrets.ts`, which the client build can bundle. Supply only a provider key intended for public mobile clients, with provider-side restrictions. Without it, swaps refuse to run. Wallet seed phrases and signing material must remain in platform secure storage.

## Launch and monitor

Use `yarn start` for Metro and the `android:prod`, `android:beta`, or `ios` scripts for a local app. A mobile app is not a hosted service. Release preparation uses the repo’s release scripts and signing workflow.

## Prompt to give Codex

> Install this mobile wallet, run typecheck and tests, launch the local Android build, and report any binding-layer or device setup issue without printing secrets.

Ask Codex to state the target repository, branch, network, and proposed changes before any push or hosted deployment. For production, have it follow the repository’s release runbook and verify the running instance after the change.
