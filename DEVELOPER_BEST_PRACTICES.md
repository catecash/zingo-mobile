# Developer best practices: zingo-mobile

Read [Catecash developer best practices](https://github.com/catecash/.github/blob/main/docs/DEVELOPER_BEST_PRACTICES.md) first. Ask the coding agent for the full task list, review and split vague tasks into atomic leaves, and execute the approved dependency tree. For any build or test, instruct the agent to start it without active monitoring. The developer will prompt a result check; that check reports only passed, failed, or still running and triggers no follow-up action.

## Project checks

`yarn typecheck`, `yarn lint:check`, and `yarn test`; run platform and visual checks for affected UI.

## Review and release

Keep backend binding changes and UI changes separately reviewable. Test recovery and network switching for wallet changes.

Follow this repository's upstream contribution and security policies. Coordinate Catecash-specific integration changes in the Catecash fork or consuming repository.

## Naming

Follow [AGENTS.md](AGENTS.md), [DESIGN.md](DESIGN.md), and ESLint. Use `PascalCase` for React components and types, `camelCase` for values and functions, and established names for screens, native modules, and translation keys. Keep the Binding Layer and UI boundaries intact.

Use the shared [repository naming conventions](https://github.com/catecash/.github/blob/main/docs/REPOSITORY_NAMING.md). The shared naming document will be expanded as new conventions are defined. Read local `AGENTS.md` and `CONTRIBUTING.md` when present before editing.
