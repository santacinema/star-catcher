import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const game = readFileSync(new URL("../../game.js", import.meta.url), "utf8");
function loadHelper(name, nextName) {
  const start = game.indexOf("function " + name);
  const end = game.indexOf("function " + nextName, start);
  assert.ok(start >= 0 && end > start, name + " helper must exist in game.js");
  return vm.runInNewContext("(" + game.slice(start, end).trim() + ")");
}
const escapeHTML = loadHelper("escapeHTML", "safeCssColor");
const safeCssColor = loadHelper("safeCssColor", "renderAchievements");

test("HTML text and attribute metacharacters are escaped", () => {
  assert.equal(escapeHTML("<img src=x onerror=alert(1)>"), "&lt;img src=x onerror=alert(1)&gt;");
  assert.equal(escapeHTML('" onmouseover="alert(1)'), "&quot; onmouseover=&quot;alert(1)");
  assert.equal(escapeHTML("O'Reilly & friends"), "O&#39;Reilly &amp; friends");
});

test("CSS colors accept expected literals and reject CSS injection", () => {
  assert.equal(safeCssColor("#16b8a6"), "#16b8a6");
  assert.equal(safeCssColor("rgba(1, 2, 3, .5)"), "rgba(1, 2, 3, .5)");
  assert.equal(safeCssColor("red; background:url(javascript:alert(1))"), "transparent");
  assert.equal(safeCssColor("</style><script>alert(1)</script>"), "transparent");
});

test("all dynamic HTML templates escape catalog/user-facing text", () => {
  for (const expression of [
    "escapeHTML(world.name)",
    "escapeHTML(world.description)",
    "escapeHTML(entry.targetStars)",
    "escapeHTML(a.name)",
    "escapeHTML(a.desc)",
    "safeCssColor(world.accent)",
    "safeCssColor(s.color)",
    "escapeHTML(label)"
  ]) {
    assert.ok(game.includes(expression), "game.js must contain " + expression);
  }
});
