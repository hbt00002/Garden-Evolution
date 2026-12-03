import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The stores link to these two pages, and Apple and Google read them before a
// release: they name the developer and give one address that is answered.
const page = name => readFileSync(new URL(`../public/${name}.html`, import.meta.url), "utf8");
const listing = readFileSync(new URL("../store/listing.md", import.meta.url), "utf8");
const contact = listing.match(/\*\*Contact email:\*\* (\S+)/)[1];

for (const name of ["privacy", "support"]) {
  test(`the ${name} page names the developer and the store listing's contact address`, () => {
    const html = page(name);
    assert.match(html, /Hasan Berat Türe/);
    assert.ok(html.includes(`mailto:${contact}`), contact);
    assert.doesNotMatch(html, /mailto:(?!gardenevolution@outlook\.com)/, "one address only");
  });
}

test("the privacy and support pages link to each other, in English and Turkish", () => {
  assert.match(page("privacy"), /href="\/support"/);
  assert.match(page("support"), /href="\/privacy"/);
  for (const name of ["privacy", "support"]) assert.match(page(name), /id="tr" lang="tr"/);
});

test("the store listing points to both pages", () => {
  assert.match(listing, /Privacy policy URL:\*\* https:\/\/play\.gardenevolution\.workers\.dev\/privacy/);
  assert.match(listing, /Support URL:\*\* https:\/\/play\.gardenevolution\.workers\.dev\/support/);
});

test("the privacy policy promises what the nightly cleanup does", () => {
  const worker = readFileSync(new URL("../cloudflare/worker.js", import.meta.url), "utf8");
  const days = name => Number(worker.match(new RegExp(String.raw`const ${name} = (\d+) \* 24`))[1]);
  const html = page("privacy");
  for (const name of ["REPORT_RETENTION_MS", "FLAG_RETENTION_MS", "ERROR_RETENTION_MS", "SCORE_LOG_RETENTION_MS"]) {
    assert.ok(html.includes(`${days(name)} days`) && html.includes(`${days(name)} gün`), `${name}: ${days(name)} days`);
  }
});
