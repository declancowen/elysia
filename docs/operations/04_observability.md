# Local diagnostics

Elysia retains local server trace files and desktop logs for debugging. External OTLP export, upstream product analytics, relay tracing and mobile crash reporting are disabled by the fork policy, including saved endpoints, environment variables and anonymous reporting paths. Native company CLI requests and its configured tracing remain owned by that CLI.

Installed logs live under the Elysia home’s `userdata/logs`. Development logs use the isolated checkout’s state. Inspect logs read-only and remove credentials, attachment contents and company data before sharing an excerpt. Never launch a diagnostic server against the installed app’s live database.

Use local traces to distinguish provider startup, native CLI failures, orchestration, persistence and UI transport failures. A successful command exit does not prove authentication, installation or compression health; the native integration reports those outcomes separately.
