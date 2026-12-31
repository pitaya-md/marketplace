# Pitaya Marketplace

Guidance for coding agents and people who work here. `CLAUDE.md` only imports this file. The format of
the list and the commands are in `README.md`.

## Rules

- `main` has only code. The list lives on the branch `catalog`, and only the robot writes there.
- What comes from an issue or a release is data. Never run it, and never put it in a command line or in
  a `${{ }}` of a `run` step: pass it through `env` or a file.
- Never use `pull_request_target`. A workflow that reads what other people sent has no permission to
  write and no secret. Another job writes, and only takes a result that `scripts/item.ts` accepts.
- Installed apps read `catalog.json` and `blocks.json`. Add fields freely, but a change that an older app
  cannot read needs a new `format` and a new file name.
- The names of `scripts/permissions.ts` are those of `PLUGIN_PERMISSIONS` in `@pitaya.md/api`. Change them
  together.
- Pin every action to a commit, with its version in a comment.
- Write tests only for critical behavior: who owns an id, what gets published, and what is blocked.
- No comments in code, unless a constraint is not obvious.

## Branches, Commits, and Pull Requests

- Commit subjects and pull request titles follow
  [Conventional Commits](https://www.conventionalcommits.org/), in English: `feat(sync): ...`,
  `fix: ...`, `docs: ...`, `chore(deps): ...`.
- Branches use the same types: `<type>/<short-description>`, such as `fix/empty-search-results`. Never
  name one after a thread, a session, or an agent.
- Fill in every section of `.github/pull_request_template.md`.
