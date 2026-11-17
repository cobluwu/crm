# Testing rules
- API tests run against a real Postgres (docker), not mocks, for anything touching RLS or queries.
- Test the unhappy paths: unauthorized, forbidden, validation errors, cross-tenant access.
- Never delete or loosen a failing test to get green; fix the underlying issue or ask me.
- Report actual command output summaries; if tests weren't run, say so.
