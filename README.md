# slack-emojis

An opinionated agent skill that installs a small, useful, duplicate-safe set of custom Slack emoji.

```text
make our Slack emojis better
```

Install after publishing:

```bash
npx skills add TimPietrusky/slack-emoji
```

The default pack is the complete curated custom-emoji collection. It also supports smaller `essential`, `dev`, `work`, `party`, and `meme` subsets, existing third-party emoji, safe upload fallbacks, and custom creation through Anthropic's `slack-gif-creator` skill. Slack's built-in emoji are not part of the pack.

```bash
npm test
npm run validate:live
```

Assets retain their original licenses and attribution in [`emojis.json`](./emojis.json).
