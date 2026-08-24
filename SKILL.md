---
name: slack-emojis
description: Curate, prepare, and safely install useful custom Slack emoji. Use whenever a user asks to improve Slack emoji, install essential/default/dev/work/party/meme emoji, add an existing emoji or emoji pack, bulk-upload custom emoji, or add a newly created Slack emoji. Make vague requests such as "make our Slack emojis better" actionable without presenting pack menus or requiring the user to research sources, names, formats, or Slack upload methods.
---

# Slack Emojis

Turn vague intent into a small, useful, duplicate-safe install. Read `emojis.json` for the curated catalog and use `scripts/slack-emojis.mjs` for validation, selection, download, and deterministic planning.

## Workflow

1. Interpret an unqualified request as the `default` set. Do not ask the user to choose a pack.
2. Map focused requests to tags: `essential`, `dev`, `work`, `party`, or `meme`. Combine tags only when the request combines them.
3. Inspect existing custom emoji when possible. Prefer `slack-emoji-tools list --format json`; `emoji.list` with an `emoji:read` token is also valid.
4. Select only missing names. Treat every occupied canonical name as protected. If content hashes are available, report identical content as already installed and different content as a collision. Without a trustworthy hash comparison, report an unverified name collision and skip it.
5. Run the helper's `prepare` command to download pinned assets, verify SHA-256, and emit Slack-compatible filenames.
6. Install with the best available route below. Never pass an auto-suffix/rename flag for curated installs.
7. Re-list or otherwise verify the result, then report added, already present, collisions, and failures separately.

```bash
node scripts/slack-emojis.mjs plan --category default --existing existing.json
node scripts/slack-emojis.mjs prepare --category default --existing existing.json --output prepared
```

If reliable existing metadata is unavailable, prepare the requested set and let `slack-emoji-tools upload` perform its own same-image and conflict checks. It does not overwrite name conflicts when `--auto-suffix` is omitted.

## Installation order

Choose automatically; do not explain the choices unless blocked.

1. Use Slack's official `admin.emoji.add` only when an Enterprise Grid org-level admin token with the required scope is already available. Use the pinned public asset URL and canonical manifest name. This API is not a normal-workspace solution.
2. Otherwise prefer the maintained `slack-emoji-tools` CLI. Install it when ordinary package installation is authorized, run its setup only if needed, then use `list` and `upload`. Never ask the user to paste a Slack session cookie into chat; let the CLI's local setup prompt collect it.
3. If the CLI is unavailable or fails because Slack changed an undocumented endpoint, use browser automation in the user's authenticated Slack session: open the workspace's Customize > Emoji page, inspect/search canonical names, and upload missing prepared files one at a time. This is the preferred fallback over obsolete form-scraping scripts.
4. Treat `emojipacks` or Neutral Face Emoji Tools as compatibility fallbacks only when already installed and working. Do not require them by default.

If Slack requires login, permission, or admin approval, prepare and summarize everything first, then request only the blocked action. Never claim an upload succeeded without verification.

## Specific existing emoji

Search the manifest first, including descriptions and tags. For an absent item, search maintained public collections such as Cult of the Party Parrot, permissively licensed repository collections, and Slackmojis as discovery only. Verify the original source and license before downloading; a Slackmojis listing alone is not license evidence. Prefer pinned repository files or releases over scraped/CDN URLs.

Normalize the requested name to lowercase ASCII with underscores; preserve a widely recognized name such as `shipit` or `party_parrot`. Avoid built-in Slack names. Before preparing an asset, enforce Slack's upload constraints: PNG, JPEG, or GIF; at most 128×128, under 128 KB, and at most 50 GIF frames. These checks prevent predictable upload failures; resize, optimize, or exclude a noncompliant asset while retaining its attribution metadata. Check both name and content duplicates where practical.

## New custom emoji

Do not create or animate the asset in this skill. Invoke Anthropic's `slack-gif-creator` skill when the requested emoji does not already exist, then resume this workflow with its Slack-compatible output. If `slack-gif-creator` is unavailable, state that this dependency is missing and stop before creation; do not recreate its functionality.

## Safety

- Add only by default. Never delete, rename, replace, or overwrite existing emoji without an explicit request.
- Skip every name collision. Do not invent a suffix unless the user explicitly asks for a renamed alternative.
- Honor explicit large-pack requests after warning once about scope; retain duplicate checks and rate limiting. Do not substitute the curated default.
- Keep credentials in the chosen tool's local credential flow or environment. Never echo tokens or cookies.
- Keep default installs idempotent: a second run uploads zero emoji.

## Helper commands

Run from the skill directory:

```bash
node scripts/slack-emojis.mjs validate
node scripts/slack-emojis.mjs validate --live
node scripts/slack-emojis.mjs plan --category dev --existing existing.json
node scripts/slack-emojis.mjs prepare --category essential --output prepared
node scripts/slack-emojis.mjs install --category default --output prepared
```

`install` calls `slack-emoji-tools upload` without auto-suffixing. Use `plan` with fixtures or a mocked adapter for safe evaluations.
