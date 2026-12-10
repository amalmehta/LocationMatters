import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SPRITES } from "../app/data.js";
import { DISTRICTS } from "./districts.mjs";

const appDir = fileURLToPath(new URL("../app/", import.meta.url));
const FREE = /^(cc[ -]?by(-sa)?( \d\.\d)?|cc0|public domain|pd\b|cc[ -]?zero)/i;

// Some neighborhoods have no usable freely licensed photo on Commons; they render without one.
// Keep this below 5% of all neighborhoods.
const MIN_COVERAGE = 0.95;

test("every photo is freely licensed and credited, and nearly every neighborhood has one", () => {
  const missing = [];
  for (const [metro, list] of Object.entries(DISTRICTS)) {
    for (const d of list) {
      if (!d.photo) { missing.push(`${metro}/${d.id}`); continue; }
      const sprite = SPRITES[metro];
      assert.ok(sprite && existsSync(appDir + sprite.sheet), `${metro} sprite sheet exists`);
      assert.ok(Number.isInteger(d.photo.i) && d.photo.i < sprite.cols * sprite.rows, `${metro}/${d.id} tile index in range`);
      assert.match(d.photo.license, FREE, `${metro}/${d.id} license "${d.photo.license}"`);
      assert.ok(d.photo.artist && d.photo.page.startsWith("https://commons.wikimedia.org/"), `${metro}/${d.id} credit`);
    }
  }
  for (const [metro, s] of Object.entries(SPRITES)) {
    const used = DISTRICTS[metro].filter((d) => d.photo).map((d) => d.photo.i);
    assert.equal(new Set(used).size, used.length, `${metro} tiles are unique`);
  }
  const total = Object.values(DISTRICTS).reduce((a, l) => a + l.length, 0);
  const covered = total - missing.length;
  assert.ok(covered / total >= MIN_COVERAGE, `only ${covered} of ${total} have photos; missing: ${missing.join(", ")}`);
});
