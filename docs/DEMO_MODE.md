# Demo Mode

Demo Mode provides a safe product tour without requiring Supabase, GitHub App credentials, model API keys, Daytona, or payment configuration.

## Run locally

```bash
npm ci
npm run dev
```

Open [http://localhost:3000/demo](http://localhost:3000/demo). Development exposes the route automatically.

## Enable on a production preview

Set this server-side environment variable before starting the app:

```bash
DEMO_MODE=true
```

The production route is disabled unless this value is exactly `true`. The demo route does not create a session, call a provider, read a database, or accept repository changes. All metrics and assistant responses come from local fixture data.

## What Demo Mode proves

- The product layout and maintainer dashboard can be explored without account setup.
- Issue triage, pull-request review, and release-readiness examples are understandable before connecting services.
- A reviewer can inspect the repository source after using the demo.

Demo Mode is a product tour. It does not represent live repository state and must not be used to make production maintenance decisions.
