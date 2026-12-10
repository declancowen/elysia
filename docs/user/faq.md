# FAQ

## What runs the agents?

Elysia is a GUI around the company Elysia CLI and the Claude Code runtime. The CLI owns authentication, certificate trust, model routing and its saved configuration. Elysia reuses an existing CLI sign-in. See [Install](./install.md#providers).

## Where do I download Elysia?

Use the macOS or Windows installer from [Elysia releases](https://github.com/declancowen/elysia/releases/latest). This release does not publish a mobile app or standalone server package.

## Can I use other coding providers?

This release exposes the company Elysia provider. Other provider implementations remain in the source for upstream compatibility.

## Does Elysia send analytics upstream?

Upstream product analytics, relay activity, external diagnostic exports and crash reporting are disabled. Local diagnostics and model usage statistics remain available. The native CLI and company gateway retain their own requests and reporting. See [Privacy and diagnostics](./telemetry.md).

## How do I update the models or CLI?

Use **Settings → Providers** to check for and apply native CLI updates. The CLI supplies the available models, context limits and prices. App updates use Elysia’s separate update feed. See [Updating Elysia](./updating.md).

## Can I fork the source?

Yes, for the source code. The [MIT License](https://github.com/pingdotgg/t3code/blob/main/LICENSE) covers source code only—not T3 Code's trademarks, name, wordmark, logos, or icons. Any public fork or build must use its own branding and clearly state that it is unofficial and not affiliated with T3 Tools, Inc. See [TRADEMARK.md](https://github.com/pingdotgg/t3code/blob/main/TRADEMARK.md).

Yes. Preserve the [MIT licence](../../LICENSE) and required attribution. Elysia is an independent fork; upstream trademarks and branding are separate from the source licence. See [TRADEMARK.md](../../TRADEMARK.md).

## How do I recover disk space?

Use the worktree cleanup controls in **Settings → Worktrees**. Keep Elysia’s application data separate from upstream installations. See [Storage cleanup](./project-settings.md#storage-cleanup).
