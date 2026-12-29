import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
function loadHelper(name) {
  const match = html.match(new RegExp("function " + name + "\\([^\\n]*\\}"));
  assert.ok(match, name + " helper must exist in index.html");
  return vm.runInNewContext("(" + match[0] + ")");
}
const escapeHTML = loadHelper("escapeHTML");
const safeCssColor = loadHelper("safeCssColor");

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
  assert.match(html, /escapeHTML\\(world\\.name\\)/);
  assert.match(html, /escapeHTML\\(world\\.description\\)/);
  assert.match(html, /escapeHTML\\(entry\\.targetStars\\)/);
  assert.match(html, /escapeHTML\\(a\\.name\\)/);
  assert.match(html, /escapeHTML\\(a\\.desc\\)/);
  assert.match(html, /safeCssColor\\(world\\.accent\\)/);
  assert.match(html, /safeCssColor\\(s\\.color\\)/);
  assert.match(html, /escapeHTML\\(label\\)/);
});
