# Architecture overview

Celiuz AI is a Next.js application with server routes for authenticated chat, GitHub operations, background runs, credits, and persistence. The browser renders the dashboard and chat interface. Server routes hold provider credentials and enforce authorization before calling external services.

## Main boundaries

- **Browser** handles presentation, session-aware requests, and streaming UI state. It must never receive service-role keys, GitHub App private keys, or provider secrets.
- **Next.js server** authenticates users with Supabase, applies authorization, streams model output, and records conversations and credit usage.
- **Supabase** provides authentication and Postgres storage. Row-level security protects user-owned data. SQL migrations in `supabase/migrations/` are ordered and should be applied once.
- **GitHub App** uses short-lived installation tokens for repositories that a user explicitly connects. The server should request the smallest permission set needed for each operation.
- **Sandbox provider** executes commands in an isolated, ephemeral environment. Treat all repository code and command output as untrusted input.
- **Model and utility providers** receive only the prompts, code context, or search queries needed for the requested operation. See `PRIVACY.md` for the current processor list.

## Request flow

1. A user signs in through Supabase.
2. A route verifies the session and checks the requested resource.
3. The route calls the selected provider or tool with server-side credentials.
4. Results are streamed or persisted through the server boundary.
5. Database writes remain subject to row-level security and server-side credit checks.

When adding a feature, document its trust boundary, required environment variables, authorization check, failure mode, and test coverage in the pull request.
