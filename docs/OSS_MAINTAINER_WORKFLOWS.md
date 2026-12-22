# OSS maintainer workflows

Celiuz AI can be used as a maintainer workspace for a public or private GitHub repository. Connect a repository in Agent Mode, then ask for one focused operation at a time. The agent can inspect the backlog and review queue, read the relevant code, prepare a branch, run checks in a sandbox, and open a pull request for maintainer review.

## Triage the issue backlog

Example prompt

> List the open issues, group them by labels and age, identify duplicates or reports that need more information, and draft a short triage summary. Do not close or modify issues.

Agent Mode uses the read-only issue listing before making a summary. It returns issue links, authors, labels, body excerpts, and update timestamps so the maintainer can verify each recommendation.

## Review the pull-request queue

Example prompt

> List the open pull requests. Identify stale reviews, draft PRs, and PRs that touch authentication or repository write access. Then inspect the two highest-risk PRs and propose review comments. Do not merge anything.

The pull-request listing includes branches, labels, authors, body excerpts, and update timestamps. Code changes still require an explicit repository connection and the normal branch and pull-request workflow.

## Prepare a release

Example prompt

> Check the current changelog, package version, CI workflow, open issues, and open pull requests. Tell me whether this repository is ready for a release. If it is not ready, list the blocking evidence and create a focused fix branch only after I approve the changes.

## Safe operating practice

- Start with read-only triage and review.
- Ask the agent to link every issue or PR behind a recommendation.
- Keep merge and deployment decisions with a human maintainer.
- Do not paste tokens or private credentials into issues, prompts, or logs.
- Review generated code and pull requests before merging.
