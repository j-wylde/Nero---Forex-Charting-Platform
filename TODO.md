# TODO

## Next (security follow-ups)
- [ ] Merge `security-fixes`, run `supabase/migrations/0005_security_hardening.sql`, deploy.
- [ ] Run `npm audit` and review the results (never run for this project).
- [ ] Check the CSP in a real browser on the deployed site (console should be clean).
- [ ] Before any shared or imported scripts: replace `'unsafe-inline'` with nonces, and re-review the script sandbox.
- [ ] Server-side alert processing (alerts only fire while a tab is open).

## Product
- See `docs/roadmap.md` for features still to build (community, sharing, PDF reports).
