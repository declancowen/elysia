# Elysia integration architecture decisions

These records explain integration constraints that span the GUI, server and native runtime. They are the baseline for native CLI updates and upstream integrations, alongside the [compatibility history](../operations/cli-compatibility.md). Release notes alone do not prove compatibility. Keep credentials, private endpoints and local account details out of this file.

When a CLI update or upstream change affects a decision, add a dated replacement explaining the evidence and link both records. A version bump without a changed constraint belongs in the compatibility history. Each assessment must distinguish inspected source, controlled native execution and live company verification.

## CLI-001: Native authentication ownership

**Accepted, 2026-10-26.** Applies to macOS and Windows. Reaffirmed against native CLI 0.3.11 after regressions in existing-sign-in reuse.

The CLI owns authentication, credential validation, certificate trust and setup. Initial sign-in first reuses the CLI profile. The GUI must not introduce its own gateway request, VPN check or certificate export as an admission requirement. Those checks duplicated native policy and rejected sign-ins that worked in the terminal. The explicit credential change introduced in v0.0.49 ran native `--init`. [CLI-006](#cli-006-credential-rotation-preserves-the-managed-profile) supersedes that path.

Keep this boundary in [ElysiaCli](../../apps/server/src/provider/ElysiaCli.ts). Revisit only if the CLI publishes a different supported authentication contract. A setup error must retain its native meaning; do not infer that credentials or network trust are invalid from an unrelated optional plugin failure.

The app and its terminal launcher invoke the managed profile's native `--update`. The installer exit code alone does not establish an upgrade. [Provider maintenance](../../apps/server/src/provider/providerMaintenanceRunner.ts) verifies the version from the installed managed script and retains the release target observed before the command. A download candidate cannot verify the managed version. [CLI-007](#cli-007-shared-terminal-and-app-credentials) supersedes the earlier separation of terminal and managed installation updates. Publish status and verification results to clients without bridge arguments or native process output, which can contain private configuration.

## CLI-002: Native model configuration with per-query isolation

**Accepted, 2026-10-26; reviewed, 2026-11-04.** Baseline: native CLI 0.3.11.

The installed CLI determines available models, model-specific headers, context length and compaction windows. Elysia applies its native model transformation to an isolated settings copy for each query. It must not switch the user's saved default to route a thread. This preserves independent concurrent threads and removes retired choices without recreating native routing rules in the UI.

Claude's saved `settings.env` overrides the process environment. A process environment override alone therefore leaves stale routing headers active. [Query settings](../../apps/server/src/provider/ElysiaQuerySettings.ts) place the native model overrides in a private highest-precedence settings file, with cleanup tied to the child process lifetime. Private headers must not be placed in command arguments. A controlled run of the bundled native Claude runtime verified the Sol header is present for Sol and absent for DeepSeek despite stale Sol settings, without changing saved settings. This is transport verification, not live company authentication.

The SDK rejects a settings-file path together with its top-level `sandbox` option. Serialize the complete per-query sandbox policy into the private settings file before handing it to the SDK; omit only the redundant SDK option. The startup regression in app 0.0.41 occurred before the CLI launched. Regression proof must exercise the real SDK with the complete production query options, including protection, rather than testing native routing and sandbox settings separately.

Elysia model changes use a fresh native session with a portable handoff, including switches back to a model used earlier in the thread. The adapter must publish this capability on the opened session as well as its static metadata: the switch service reads session capabilities, and generic Claude defaults previously bypassed this safeguard. Active steering must follow the same rule rather than finding and resuming a historical session. Existing session metadata must not override the native Elysia restriction. Upstream now captures checkpoints for accepted turns that later fail. At the first destination handoff only, the exact failed source checkpoint can rewind the destination conversation while keeping files; it cannot restore files or bypass another provider’s checkpoint ownership. The rollback context and wire projection validate the same source, destination and inline handoff identities.

Optional SDK capabilities must compose with native protection hooks, not replace their hook map. MCP app interactions reuse the existing live native session and its permissions; older runtimes keep plain tool results. Elysia’s own control tools remain excluded from third-party app capture.

Revisit if the CLI exposes a supported per-session configuration interface or the native runtime changes settings precedence. Preserve isolation, private-file protection and child-lifetime cleanup in any replacement.

## CLI-003: Account totals and model estimates have different evidence

**Accepted, 2026-10-26; reviewed, 2026-12-01.** Native rate-card support began with CLI 0.3.10.

Monthly account spend and allowance reported by the CLI are authoritative account totals. Per-model estimates use the installed native rate card, including short/long input tiers. Recorded Bedrock provider/geography prefixes can select a canonical model's installed native rate while preserving the recorded identity for attribution. This is not permission to strip deployment suffixes or import public regional prices. CLI configuration does not supply an authoritative per-model billing report. Do not label estimates as billed cost or substitute public rates for missing native prices. An unknown model or pricing tier remains unpriced rather than guessing.

Keep pricing ownership in [ElysiaStats](../../apps/server/src/provider/ElysiaStats.ts) and the existing usage-pricing services. Revisit when a supported native report exposes billed costs by model or new pricing semantics; retain the distinction between observed totals and estimated attribution.

## CLI-004: Uploaded files must remain readable from deployed paths

**Accepted, 2026-10-26.** Baseline: the deployed Elysia home layout and native full-access execution.

Protect application state, secrets and native credentials with specific paths. Do not deny the entire Elysia home: it also contains uploaded files and persistent agent workspaces. That broad deny made composer attachments unreadable while manually copied project files worked. Permit read access to the selected public CA bundle without granting write access or exposing credential stores. Keep TLS verification enabled.

The boundary lives in [ElysiaAgentProtection](../../apps/server/src/provider/ElysiaAgentProtection.ts). Its regression proof must use the real `.elysia/userdata` layout and uploaded text and Office files. Revisit when storage layout or the native sandbox changes; do not solve attachment failures by widening access to all application state.

## CLI-005: Claude MCP inheritance preserves registration scope

**Accepted, 2026-11-12.** Elysia keeps a managed Claude profile for query configuration and scoped native services. [CLI-007](#cli-007-shared-terminal-and-app-credentials) shares its company sign-in and CLI upgrades with the terminal. At query startup, [ElysiaMcpConfig](../../apps/server/src/provider/ElysiaMcpConfig.ts) reads user registrations and local registrations for the query's working directory. It reserves names configured in the managed profile or the workspace's `.mcp.json`. Claude owns repository registration, trust and approval. Account credentials, OAuth state and workspace trust are outside the import boundary.

The earlier managed-file merge was superseded before release because Claude's own saves could land between the importer's comparison and rename. The adapter passes inherited servers through its existing SDK stdin registration path for the active session. It leaves both profiles under their original writers. A successful read changes the configuration revision when effective registrations change. Transient read failures retain the last valid snapshot for that workspace so an idle session can be reused and background work can continue.

## CLI-006: Credential rotation preserves the managed profile

**Accepted, 2026-11-17.** Extends [CLI-001](#cli-001-native-authentication-ownership).

Native `--init` installs prerequisites and rewrites the whole profile before it finishes validation. Credential changes use the installed CLI's validation and proxy helpers through the managed bridge, preserving the selected model, privacy settings, unrelated headers, and the managed compression port. Opening the form leaves running sessions alone. The authorized form receives only the three editable IDs and a boolean indicating whether a key is saved.

The CLI's credential check uses Chat Completions. Rotation prefers the saved model when the installed CLI supports it on that endpoint, then tries one compatible native default on HTTP 404. Full credential changes require a successful check. An explicit key-only save can proceed on HTTP 412 because a rejected validation request otherwise leaves a revoked key in place. Require an existing key and unchanged workspace, config and user IDs. Preserve the profile's account metadata and report a local save. The gateway still authenticates runtime requests. Report failures by category and HTTP status without the gateway response body.

Credential persistence and compression readiness have separate outcomes. The bridge saves credentials with direct routing before renewing an enabled proxy, and only restores the compression route after the old listener has stopped and the replacement started with the saved credentials passes a loopback health check. A failed restart leaves direct routing and a persisted retry using the saved key. Credential saves and route restoration advance the configuration revision even on the same CLI version so Claude reloads the profile.

For CLI versions through 0.3.11, Settings runs native enable/disable commands. A paused profile can still have a running proxy, so stop the scoped service before enabling again. A healthy response from the former listener cannot verify that the saved credentials were loaded. Wait for readiness in the native service helper before the command persists proxy routing. Use the pinned proxy's 90-second startup allowance for installations with ML dependencies. Failed enable restores and verifies direct routing before reporting recovery. [CLI-008](#cli-008-required-compression-and-native-addon-preparation) supersedes the user disable command and the lifecycle stop entry point for CLI 0.3.12. Report the failed stage and any local HTTP status without publishing native subprocess output. [Headroom 0.37.0 startup defaults](https://github.com/headroomlabs-ai/headroom/blob/v0.37.0/headroom/cli/wrap.py#L285-L288)

## CLI-007: Shared terminal and app credentials

**Accepted, 2026-11-17.** Extends [CLI-001](#cli-001-native-authentication-ownership) and supersedes [CLI-006](#cli-006-credential-rotation-preserves-the-managed-profile)'s managed-only credential writes. Separate saved keys allowed a rotated key to work in the app while the terminal kept a revoked key.

Explicit credential saves publish through the installed native CLI's profile helpers to both profiles. Refresh and query startup import subsequent terminal credential changes. A hash of the last synchronized sign-in detects independent edits. An existing mismatch without that baseline preserves both keys and requires one explicit save in Providers. Re-saving unchanged details can reconcile them without another gateway probe. Compression restarts with each profile's own key, port and service identity. A service failure preserves the saved credentials and reports partial success.

CLI updates from the app publish the installed script to the terminal and run native post-update setup there. Terminal upgrades are imported on refresh with native post-update setup for the managed profile. The configuration revision advances only after setup succeeds, allowing an interrupted setup to retry. OAuth, history, trust approvals and unrelated Claude settings stay under their existing owners. Per-query model routing remains isolated under [CLI-002](#cli-002-native-model-configuration-with-per-query-isolation).

## CLI-008: Required compression and native addon preparation

**Accepted, 2026-11-26.** Supersedes the compression control and lifecycle stop entry points in [CLI-006](#cli-006-credential-rotation-preserves-the-managed-profile) for native CLI 0.3.12.

CLI 0.3.12 rejects the public disable command but retains its native disable helper for internal restarts. Expose status and repair for that version while retaining the toggle for older installations. Repair and disconnect stop only the managed profile's service through the native lifecycle helper. Keep port ownership, readiness verification and honest failure reporting; an unsuccessful repair cannot be presented as active compression.

Adoption invokes the installed CLI's post-update entry point to prepare its current plugins, defaults and cleanup. Recreating that list in the app missed newly reviewed plugins and could diverge from native user choices. Existing-profile sign-in reuse remains a read operation. Native setup owns plugin marketplace selection, mode preservation and telemetry preferences; the app's upstream analytics policy does not replace company CLI authentication or tracing policy.

## UPSTREAM-001: Adapt changes in their current owner

**Accepted, 2026-10-26.** Integration baseline: upstream [`e762f09e26`](https://github.com/pingdotgg/t3code/commit/e762f09e265b31607261ead2b4517c467ff59c28).

Upstream extracts chat, timeline, settings and pull-request behavior into smaller owners. Adopt those ownership boundaries while preserving Elysia's established UI, package names and disabled connection policy. Carrying the old component alongside its replacement creates competing listeners, renderers and state ownership; choosing an entire side of a conflict loses either upstream fixes or fork behavior.

Utility routes own the main Elysia surface. A retained background chat must stay hidden and release the global header host and active-tab authority; embedded chats keep their own pane controls. Upstream modal retention must not create a second visible chat column or tab strip. Normal modifier-send stays in the current conversation; opening another composer requires an explicit background-send action.

The draft store finalizes the first send and records the destination thread when it removes the draft. The route follows that redirect and retargets the existing tab. Only a draft with neither a session nor a recorded destination falls back to another tab or home. Test the handoff with the draft already removed, including when another surface is active.

Review the combined behavior, including rightclick and ellipsis entry points, rather than treating a resolved merge marker as proof. Revisit a particular adaptation when upstream changes its boundary again. A useful upstream UI improvement needs an explicit fit assessment against Elysia's design before changing the visible surface.

Base UI 1.9 registers disabled menu items as keyboard targets without a public option to skip them. Elysia's fallback context menu preserves enabled-only navigation by rendering unavailable rows through the UI menu owner's static disabled row, outside the action registry. Arrow navigation remains native; reconsider this adaptation when the primitive supports the required behavior directly.

Markdown caches may retain bounded immutable parse trees and serialized HTML, but rendered React results remain weakly held. Development owner/debug metadata can link those results back to expired conversation state. Reuse a live rendered result when available and rebuild from the cached tree after collection; the parse cache must not become an owner of old chat state.

## UPSTREAM-002: Preserve event and process ownership

**Accepted, 2026-10-26.** Related native decisions: CLI-001, CLI-002 and CLI-004.

Keep orchestration decisions pure and run provider side effects after committed events, through the existing worker and adapter. Adopt upstream lifecycle repairs for [resumed MCP registration](https://github.com/pingdotgg/t3code/commit/572cf74275), [terminal turn settlement](https://github.com/pingdotgg/t3code/commit/725ada6eaa) and [abandoned-turn continuation](https://github.com/pingdotgg/t3code/commit/6f6f68ad2d), while retaining Elysia's dedicated agent/channel conversations. Agent and channel conversations are persistent: provider turns still complete normally, but their conversations cannot enter inbox settlement through either manual commands or automatic sweeps. A new UI action must not create a second provider execution path.

Channel replies select a member from the canonical stored source run, after reply validation. Explicit member selection or a valid mention takes precedence; an ordinary message falls back to the lead. The client must not manufacture an explicit lead selection that overrides a reply. Recheck current membership and the member's model before dispatch, including retained replies after an agent is removed.

The server's exclusive data-directory ownership lock remains authoritative. Upstream's pre-0.1 version heuristic cannot distinguish Elysia's 0.0.x releases from an old runtime without that lock. Detect the actual ownership capability instead of bypassing the lock, deleting its database or stopping an unrelated process. Revisit capability detection when the upstream ownership protocol changes; verify both supported upgrades and genuine competing owners.

On macOS, environment markers cannot identify protected system executables that detach before a process-table observation. Cleanup must remain limited to captured process identities and verifiable markers; never substitute a name or broad process-group search. The detached-job fixture uses a user runtime on macOS and also covers system executables on Linux, where `/proc` exposes the marker.

## UPSTREAM-003: Existing state and disabled capabilities survive merges

**Accepted, 2026-10-26.** Integration baseline: upstream `e762f09e26`, existing Elysia migration ledger through 73.

Applied migration identities are durable state. Incoming upstream migrations that reuse fork identifiers must receive new trailing identifiers; do not rewrite applied history. Verify repeated startup, preservation of existing content and that deleted content does not return. This protects existing users independently of clean-install tests.

Brand changes do not authorize rewriting persisted event keys or cross-client protocols. Preserve legacy aliases until a migration covers existing history and every producer and consumer; render current Elysia labels at the presentation boundary.

A newly added upstream connection feature must pass the same Elysia policy at the UI, RPC/HTTP admission and service boundaries. Hiding its button alone does not preserve the fork policy. Keep dormant upstream code coherent without enabling it accidentally. Revisit only when the product policy changes, with an explicit decision covering all entry points and clients.

## UPSTREAM-004: Elysia and T3 Code own separate application state

**Accepted, 2026-11-20; reviewed, 2026-12-10.** Extends [UPSTREAM-003](#upstream-003-existing-state-and-disabled-capabilities-survive-merges).

Elysia's default home is `~/.elysia`; upstream T3 Code's is `~/.t3`. Keep application databases, Electron profiles, service identities, app launchers and update feeds separate across installs and upstream merges. Neither app may silently adopt the other's state. Elysia reads `ELYSIA_HOME` for an explicit custom home and ignores the upstream `T3CODE_HOME` variable. An existing custom Elysia home can be selected by setting `ELYSIA_HOME` to its existing path, or by passing `--base-dir`; no directory is copied or adopted automatically. This prevents a global upstream override from joining the two applications.

Service installation may retire a legacy registration only after verifying that its canonical home and pinned executable belong to the requested Elysia installation. A current Elysia registration takes precedence; a foreign legacy registration remains untouched. Do not infer ownership from an upstream service name alone.

Generated desktop launchers already use `T3CODE_CLI_PATH` and Windows console markers. Keep those launcher contracts paired with their readers until existing shims have an upgrade path; they select an executable, not the application home. `ELYSIA_HOME` remains the data-directory authority.

Repository-local branch-base metadata is separate from application state. Older Elysia builds wrote upstream-named Git config keys; retain those as read-only compatibility inputs, prefer Elysia keys and write only Elysia keys. Removing the old records would lose existing branch bases, while inconsistent precedence between polling and full reads would show different diffs for the same branch.

Machine policy also has a separate authority: Elysia policy files, the `com.informa.elysia` managed-preference domain and `HKLM\SOFTWARE\Policies\Informa\Elysia`. Upstream policy cannot be attributed to Elysia safely, so do not import it or add a fallback. Administrators using old shared identifiers must regenerate and redeploy Elysia templates. Preserve strict parsing and refusal of competing Elysia policy sources.

The existing desktop renderer origins and preview partitions remain unchanged inside Elysia’s separate Electron user-data directory; changing an origin would otherwise strand local browser storage and authenticated preview sessions. Their spelling does not select the upstream profile. The retained Expo client uses Elysia bundle identifiers and schemes, without upstream EAS, OTA, store or signing identities. The incoming Nitro client remains unavailable through the native-client installer under the fork policy: its native metadata still belongs to upstream. Give it separate identities and signing before enabling it. Elysia has no installed mobile profile to migrate, and mobile publishing remains disabled.

The migration identities are incompatible: Elysia records `57_ProjectionProjectAgentProfile`, while upstream records `57_ScheduledTaskWebhooks`. Separate directories can still contain an incompatible historical copy. Preserve that data before recovery; do not rename or delete migration records to make the other build start. A per-launch home override can verify startup with a separate profile, but does not repair or migrate the original database or establish that normal Finder startup uses the new home.

## UPSTREAM-005: Application diagnostics stay on the host

**Accepted, 2026-11-26.** Extends [UPSTREAM-003](#upstream-003-existing-state-and-disabled-capabilities-survive-merges).

The fork policy disables upstream product analytics, relay tracing, crash dispatch and agent activity publishing. Apply the same policy at diagnostic exporter and endpoint-probe boundaries, including explicit collector arguments, environment overrides and saved settings; hiding controls or removing a build-time token is insufficient. Keep local file logs and resource diagnostics. Development builds must not inherit upstream artifact-cache endpoints or read upstream developer cache credentials. A mobile native build must not carry a working upstream crash collector or receive an upstream OTA that can replace these guards.

Native Claude and company CLI authentication, inference, compression and tracing remain under the CLI's control under [CLI-001](#cli-001-native-authentication-ownership). Application analytics policy must not rewrite that configuration. Future upstream telemetry or feedback entry points require the same denial at their owning service before collecting identities or making requests.

## UPSTREAM-006: New automation interfaces use Elysia identity

**Accepted, 2026-11-29.** Extends [UPSTREAM-001](#upstream-001-adapt-changes-in-their-current-owner) and [UPSTREAM-003](#upstream-003-existing-state-and-disabled-capabilities-survive-merges).

The incoming workflow engine is the first workflow implementation in Elysia; the previous fork has no saved workflow DSL or registration to migrate. Keep upstream's engine and service ownership, but expose the `Elysia` DSL global, `elysia-workflows` skill and `ELYSIA_WORKFLOWS` path override from their first release. Update runtime, authoring instructions and evaluation consumers together. Adding a permanent upstream-name alias would create a second public contract without protecting existing Elysia data.

Keep automation execution subject to the same provider, project-authority and connection policy as interactive work. Revisit this decision if an actual saved Elysia workflow format needs migration; do not infer a migration requirement from an incoming upstream identifier alone.

Canonical thread links now emit `elysia-thread://`. Earlier Elysia builds emitted `t3-thread://` into immutable message history, so parsers continue to accept that scheme as a migration input. New links use only the Elysia scheme; no stored conversations or upstream application state are rewritten.
