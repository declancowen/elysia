# Release Elysia

Release from `main` in `declancowen/elysia` using `.github/workflows/release-elysia.yml`. This workflow builds macOS and Windows installers and publishes Elysia’s stable update feed. The retained upstream release graph is gated to the upstream repository. Elysia does not publish standalone server archives or mobile apps.

Before release, complete the authorized architecture and diff reviews, run the focused checks and `vp run check:changed`, then commit and push the reviewed tree to `main`. If browser verification is excluded by the user, record that gap and run the applicable non-browser checks. Verify the latest published Elysia release before choosing the next stable version; upstream tags may use the same names.

```sh
gh release list --repo declancowen/elysia
gh workflow run release-elysia.yml --repo declancowen/elysia --ref main -f version=X.Y.Z -f publish=true
gh run list --repo declancowen/elysia --workflow release-elysia.yml
```

Follow the dispatched run using its run ID. A push or successful dispatch is not publication. Verify the release’s installers, updater metadata and stable feed after the workflow completes. Report build, signing or publication failures explicitly.

macOS releases require Developer ID signing, notarization and stapling for both architectures. The workflow verifies the signed app, Elysia bundle identity, updater cache and resource-monitor binary before upload. Preserve the existing signing secrets and optional Windows signing configuration; never point the feed at upstream releases.

The packaged launch smoke fixture is a frozen old database for forward-upgrade verification; never regenerate it for a schema change. Released managed-policy fixtures must also retain their original keys.
