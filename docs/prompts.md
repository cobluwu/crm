# Prompts to paste into Antigravity (one at a time)

Use **Planning mode**. Approve the plan before the agent writes code.
After each step: review the diff, run the app, commit, then move on.

---
## Prompt 1A — Scaffold
Read AGENTS.md, docs/architecture.md and docs/milestone-1.md. Do **Step 1A only**.
First give me an implementation plan and wait for my approval. I'm on Windows 11 with PowerShell and
Docker Desktop, so make every script cross-platform. Don't implement Prisma models, auth, or any UI
beyond a health-status page. When finished, report lint/typecheck/test results, files changed,
and a suggested commit message.

## Prompt 1B — Database + RLS
Do **Step 1B only** from docs/milestone-1.md, following docs/architecture.md section 1 and 2 exactly.
Plan first. Pay special attention to: separate owner/app roles, FORCE ROW LEVEL SECURITY, fail-closed
policies, and the withWorkspace helper. Explain the policies for `workspaces` and `workspace_members`
clearly so I can review them. Write the isolation tests against a real Postgres.

## Prompt 1C — Auth and workspaces
Do **Step 1C only**. Plan first. Follow docs/architecture.md section 4 and 5. Include tests for every
role's permissions and for auth edge cases (wrong password, expired session, reused invite token,
member trying admin actions, user from workspace A hitting workspace B routes).

## Prompt 1D — App shell
Do **Step 1D only**. Plan first. Use the design tokens in docs/architecture.md section 7. Build the
primitives in components/ui first, then the shell. It should feel calm, dense, and fast like Twenty,
without copying its code or assets. Verify in the browser: light/dark, keyboard navigation, Cmd/Ctrl+K.

## Prompt 1E — People & Companies
Do **Step 1E only**. Plan first, and split the work into API first, then UI. Table behavior details
are in docs/architecture.md section 6. Verify in the browser that inline editing, filters, sorting,
custom fields, and the record side panel all work, and that a second workspace never sees the first
workspace's data.

---
## Review prompt (use after any step)
Review the changes from this step against AGENTS.md. List anything that violates a rule, any missing
tests, any security concerns, and anything you claimed was done but didn't actually verify.
