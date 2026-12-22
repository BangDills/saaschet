# Contributing to Celiuz AI

Thank you for helping improve Celiuz AI. The project is an early-stage open-source application, so focused bug fixes, documentation improvements, security reports, and small features are welcome.

## Before opening an issue

- Search existing issues and pull requests first.
- Include the commit, browser, operating system, Node.js version, and deployment method when they matter.
- Never include API keys, service-role credentials, private repository contents, or personal data in an issue.

## Local development

```bash
npm ci
cp .env.example .env.local
# Fill only the variables needed for the area you are working on.
npm run dev
```

The repository provides checks that do not need production credentials.

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

## Pull requests

1. Create a focused branch from `main`.
2. Explain the user-facing problem and the chosen solution.
3. Add or update self-checks when behavior changes.
4. Update documentation and `.env.example` when configuration changes.
5. Run the checks above and include the results in the pull request.
6. Keep secrets and generated build output out of commits.

The maintainer may ask for a smaller scope or a follow-up pull request when that makes review safer.

## Database changes

Add a new, ordered SQL migration in `supabase/migrations/`. Do not edit an already-applied migration. Document required environment variables and any manual rollout step in the pull request.

## Code style

Use the existing TypeScript, Next.js, and Tailwind patterns. Prefer small modules with explicit server/client boundaries. Validate authorization at the server boundary and preserve row-level security for user data.

## Review and conduct

All contributors are expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md). For security-sensitive issues, use the process in [SECURITY.md](SECURITY.md) instead of opening a public issue.
