import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  MockAdapter,
  TAGS,
  installWithAdapter,
  loadManifest,
  selectEntries,
  validateManifest,
} from "../scripts/slack-emojis.mjs";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const manifest = loadManifest(join(ROOT, "emojis.json"));
const entries = selectEntries(manifest, "default");
const byName = Object.fromEntries(entries.map((entry) => [entry.name, entry]));

test("manifest schema and Slack constraints", async () => {
  assert.deepEqual(await validateManifest(manifest), []);
  assert.equal(entries.length, 56);
});

test("categories remain curated subsets", () => {
  const sizes = Object.fromEntries([...TAGS].map((tag) => [tag, selectEntries(manifest, tag).length]));
  assert.ok(Object.values(sizes).every((size) => size > 1 && size < 30), JSON.stringify(sizes));
  assert.ok(selectEntries(manifest, "dev").some((entry) => entry.name === "shipit"));
  assert.ok(!selectEntries(manifest, "essential").some((entry) => entry.name === "dumpster_fire"));
});

test("partial existing install skips identical emoji", () => {
  const existing = Object.fromEntries(["shipit", "same", "party_parrot"].map((name) => [name, byName[name].sha256]));
  const result = installWithAdapter(entries, new MockAdapter(existing));
  assert.deepEqual(result.already_installed.sort(), Object.keys(existing).sort());
  assert.ok(!result.added.some((name) => Object.hasOwn(existing, name)));
});

test("name collision never overwrites existing content", () => {
  const adapter = new MockAdapter({ shipit: "0".repeat(64) });
  const result = installWithAdapter(entries, adapter);
  assert.ok(result.collisions.includes("shipit"));
  assert.ok(!adapter.uploads.includes("shipit"));
  assert.equal(adapter.existing.shipit, "0".repeat(64));
});

test("second install is idempotent", () => {
  const adapter = new MockAdapter();
  const first = installWithAdapter(entries, adapter);
  const second = installWithAdapter(entries, adapter);
  assert.equal(first.added.length, 56);
  assert.deepEqual(second.added, []);
  assert.equal(second.already_installed.length, 56);
});

test("eval definitions cover all required scenarios", () => {
  const cases = readFileSync(join(ROOT, "evals", "cases.yaml"), "utf8");
  for (const id of ["vague_default", "explicit_essentials", "developer_set", "partial_existing", "name_collision", "custom_creation", "existing_third_party", "no_enterprise_api", "missing_permission", "huge_pack", "opinionated_default", "idempotency"]) {
    assert.match(cases, new RegExp(`id: ${id}`));
  }
});

test("skill documents safety, fallbacks, and composition", () => {
  const skill = readFileSync(join(ROOT, "SKILL.md"), "utf8");
  for (const phrase of ["slack-gif-creator", "Never delete", "Never ask the user to paste", "browser automation", "admin.emoji.add", "slack-emoji-tools"]) {
    assert.ok(skill.includes(phrase), phrase);
  }
});
