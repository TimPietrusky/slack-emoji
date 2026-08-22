#!/usr/bin/env node

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST_PATH = join(ROOT, "emojis.json");
const NAME_RE = /^[a-z0-9][a-z0-9_]{0,63}$/;
const FORMATS = { png: ".png", jpeg: ".jpg", gif: ".gif" };
export const TAGS = new Set(["essential", "dev", "work", "party", "meme"]);

export function loadManifest(path = MANIFEST_PATH) {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function assetUrl(manifest, emoji) {
  return manifest.sources[emoji.source].raw_base + emoji.path;
}

export function selectEntries(manifest, category) {
  if (category === "default") return manifest.emojis;
  if (!TAGS.has(category)) {
    throw new Error(`unknown category ${JSON.stringify(category)}; choose default or ${[...TAGS].sort().join(", ")}`);
  }
  return manifest.emojis.filter((entry) => entry.tags.includes(category));
}

export function readExisting(path) {
  if (!path) return {};
  const text = readFileSync(path, "utf8").trim();
  if (!text) return {};
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return Object.fromEntries(text.split(/\r?\n/).map((line) => line.trim().replace(/^:|:$/g, "")).filter(Boolean).map((name) => [name, null]));
  }
  if (value && !Array.isArray(value) && typeof value === "object" && value.emoji) value = value.emoji;
  if (Array.isArray(value)) {
    return Object.fromEntries(value.flatMap((item) => {
      if (typeof item === "string") return [[item.replace(/^:|:$/g, ""), null]];
      if (item?.name) return [[String(item.name).replace(/^:|:$/g, ""), item.sha256 ?? null]];
      return [];
    }));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([name, metadata]) => [
      name.replace(/^:|:$/g, ""),
      metadata && typeof metadata === "object" ? metadata.sha256 ?? null : null,
    ]));
  }
  throw new Error("existing emoji must be newline names, a JSON map, or a JSON list");
}

export function decide(entries, existing) {
  const result = { add: [], already_installed: [], collisions: [] };
  for (const entry of entries) {
    if (!Object.hasOwn(existing, entry.name)) result.add.push(entry);
    else if (existing[entry.name] === entry.sha256) result.already_installed.push(entry.name);
    else result.collisions.push(entry.name);
  }
  return result;
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

async function fetchAsset(url, maxBytes, timeoutMs = 30_000) {
  const response = await fetch(url, {
    headers: { "user-agent": "slack-emojis-skill/1" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length > maxBytes) throw new Error(`asset exceeds ${maxBytes} bytes`);
  return data;
}

export async function validateManifest(manifest, { live = false } = {}) {
  const errors = [];
  const entries = manifest.emojis ?? [];
  const limits = manifest.limits ?? {};
  const names = entries.map((entry) => entry.name);
  if (entries.length < 30 || entries.length > 50) errors.push(`default set must contain 30-50 emoji; found ${entries.length}`);
  if (new Set(names).size !== names.length) errors.push("manifest contains duplicate emoji names");

  for (const [sourceId, source] of Object.entries(manifest.sources ?? {})) {
    if (!source.repository || !/^[0-9a-f]{40}$/.test(source.revision ?? "")) errors.push(`source ${sourceId}: missing repository or pinned 40-character revision`);
    if (!source.raw_base?.startsWith("https://")) errors.push(`source ${sourceId}: raw_base must be HTTPS`);
    if (!["id", "url", "attribution"].every((key) => source.license?.[key])) errors.push(`source ${sourceId}: incomplete license metadata`);
  }

  const hashes = new Set();
  for (const entry of entries) {
    const spec = entry.spec ?? {};
    if (!NAME_RE.test(entry.name ?? "")) errors.push(`${JSON.stringify(entry.name)}: invalid Slack name`);
    if (!entry.description || !manifest.sources?.[entry.source]) errors.push(`${entry.name}: missing description or valid source`);
    if (!entry.tags?.length || !entry.tags.every((tag) => TAGS.has(tag))) errors.push(`${entry.name}: invalid or empty tags`);
    if (!/^[0-9a-f]{64}$/.test(entry.sha256 ?? "")) errors.push(`${entry.name}: invalid SHA-256`);
    if (hashes.has(entry.sha256)) errors.push(`${entry.name}: duplicate asset content`);
    hashes.add(entry.sha256);
    if (!FORMATS[spec.format]) errors.push(`${entry.name}: unsupported format`);
    if (spec.bytes > limits.max_bytes) errors.push(`${entry.name}: oversized asset`);
    if (spec.width > limits.max_width || spec.height > limits.max_height) errors.push(`${entry.name}: dimensions exceed Slack limit`);
    if (spec.format === "gif" && spec.frames > limits.max_gif_frames) errors.push(`${entry.name}: too many GIF frames`);
  }
  for (const tag of TAGS) {
    if (!entries.some((entry) => entry.tags?.includes(tag))) errors.push(`category ${tag} is empty`);
  }

  if (live) {
    await mapLimit(entries, 6, async (entry) => {
      try {
        const data = await fetchAsset(assetUrl(manifest, entry), limits.max_bytes);
        if (createHash("sha256").update(data).digest("hex") !== entry.sha256) errors.push(`${entry.name}: live asset SHA-256 mismatch`);
        if (data.length !== entry.spec.bytes) errors.push(`${entry.name}: live asset byte count changed`);
      } catch (error) {
        errors.push(`${entry.name}: live asset unavailable: ${error.message}`);
      }
    });
  }
  return errors;
}

async function download(manifest, entry, output) {
  const data = await fetchAsset(assetUrl(manifest, entry), manifest.limits.max_bytes);
  if (createHash("sha256").update(data).digest("hex") !== entry.sha256) throw new Error(`${entry.name}: source hash mismatch`);
  mkdirSync(output, { recursive: true });
  const target = join(output, `${entry.name}${FORMATS[entry.spec.format]}`);
  writeFileSync(target, data);
  return target;
}

export async function prepare(manifest, category, existingPath, output) {
  const errors = await validateManifest(manifest);
  if (errors.length) throw new Error(`invalid manifest:\n${errors.join("\n")}`);
  const plan = decide(selectEntries(manifest, category), readExisting(existingPath));
  const prepared = await mapLimit(plan.add, 6, (entry) => download(manifest, entry, output));
  return { prepared, already_installed: plan.already_installed, collisions: plan.collisions };
}

export class MockAdapter {
  constructor(existing = {}) {
    this.existing = { ...existing };
    this.uploads = [];
  }

  listExistingEmojis() {
    return { ...this.existing };
  }

  uploadEmoji(name, asset) {
    if (Object.hasOwn(this.existing, name)) throw new Error(`refusing to overwrite ${name}`);
    this.existing[name] = asset.sha256;
    this.uploads.push(name);
  }
}

export function installWithAdapter(entries, adapter) {
  const plan = decide(entries, adapter.listExistingEmojis());
  for (const entry of plan.add) adapter.uploadEmoji(entry.name, entry);
  return {
    added: plan.add.map((entry) => entry.name),
    already_installed: plan.already_installed,
    collisions: plan.collisions,
  };
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (!["validate", "plan", "prepare", "install"].includes(command)) throw new Error("usage: slack-emojis.mjs <validate|plan|prepare|install> [options]");
  const args = { command, category: "default", live: false };
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    if (token === "--live") args.live = true;
    else if (["--category", "--existing", "--output"].includes(token)) args[token.slice(2)] = rest[++i];
    else throw new Error(`unknown option ${token}`);
  }
  if (["prepare", "install"].includes(command) && !args.output) throw new Error("--output is required");
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const manifest = loadManifest();
  if (args.command === "validate") {
    const errors = await validateManifest(manifest, { live: args.live });
    if (errors.length) {
      console.error(errors.join("\n"));
      return 1;
    }
    console.log(`ok: ${manifest.emojis.length} emoji; categories: ${[...TAGS].sort().join(", ")}`);
    return 0;
  }
  if (args.command === "plan") {
    const plan = decide(selectEntries(manifest, args.category), readExisting(args.existing));
    console.log(JSON.stringify({ ...plan, add: plan.add.map((entry) => entry.name) }, null, 2));
    return 0;
  }
  const result = await prepare(manifest, args.category, args.existing, resolve(args.output));
  if (args.command === "prepare") {
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }
  const completed = spawnSync("slack-emoji-tools", ["upload", resolve(args.output)], { stdio: "inherit" });
  if (completed.error?.code === "ENOENT") {
    console.error(JSON.stringify({ ...result, installed: false, blocker: "slack-emoji-tools is not installed; use the browser fallback or install the CLI" }, null, 2));
    return 3;
  }
  if (completed.error) throw completed.error;
  return completed.status ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then((code) => { process.exitCode = code; }).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
