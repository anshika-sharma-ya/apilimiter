# Install the APILimiter skills

The skills run the CLI with `npx -y apilimiter-cli`, so Node.js 20+ must be installed.

> **Status:** `apilimiter-cli` is not on npm yet. Until it is, the skills will report that the CLI is missing.

Skills: `add-rate-limit`, `api-audit`, `load-test`, `rate-limit-guard` (in [`skills/`](skills/)).

## Claude Code (CLI or the desktop app's Code tab)

Send these as two separate prompts:

```
/plugin marketplace add anshika-sharma-ya/apilimiter
```
```
/plugin install apilimiter@apilimiter
```

## Codex

```bash
codex plugin marketplace add anshika-sharma-ya/apilimiter
codex plugin add apilimiter@apilimiter
```

## Antigravity

```bash
agy plugin install https://github.com/anshika-sharma-ya/apilimiter
```

## Any other agent that reads Agent Skills

Copy the folders in [`skills/`](skills/) into the agent's skills folder, or point the agent at a `SKILL.md` and ask it to install it as a skill.

Install steps follow the same layout as other published multi-agent plugins; they have not yet been run end-to-end in each tool for this plugin.
