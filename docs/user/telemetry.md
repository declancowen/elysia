# Privacy and diagnostics

Elysia disables upstream product analytics, connection traces and mobile crash reporting.
It does not publish agent activity to the upstream relay. No opt-out setting is required.

External OpenTelemetry exports and endpoint checks are also disabled, even if old settings
or environment variables contain collector addresses. Local logs, resource diagnostics and
model usage statistics remain available for troubleshooting.

Provider CLIs and the company gateway make their own requests to run models and manage
authentication. Those requests remain under the CLI's control and are separate from Elysia's
disabled analytics.
