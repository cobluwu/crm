# Frontend rules
- Use design tokens from docs/architecture.md section 7 via CSS variables; no hardcoded colors.
- Compose from `components/ui` primitives (Radix underneath). Every interactive element is keyboard accessible.
- Every list/page has loading, empty, and error states.
- Server state via TanStack Query; no ad-hoc fetch in components. Optimistic updates must roll back on error.
- Keep components small; no file over ~250 lines without good reason.
