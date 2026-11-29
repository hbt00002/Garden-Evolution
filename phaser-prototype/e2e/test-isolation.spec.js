import { test, expect } from "./fixtures.js";

// The Worker limits new games and scores by IP. Every test runs from the same
// machine, so a long run used up the allowance and later tests were refused
// (429) for no fault of theirs. Each test is now a visitor of its own.

const newGame = page => page.request.post("/api/session", { headers: { Origin: new URL(page.url()).origin }, data: {} });

test.describe.serial("one test's games do not count against the next", () => {
  test("a test that starts many games", async ({ page, baseURL }) => {
    await page.goto(baseURL);
    let status = 0;
    for (let i = 0; i < 125 && status !== 429; i++) status = (await newGame(page)).status();
    expect(status, "the Worker's limit is reached").toBe(429);
  });

  test("the next test can still start a game", async ({ page, baseURL }) => {
    await page.goto(baseURL);
    expect((await newGame(page)).status()).toBe(200);
  });
});

// The Worker refuses a game finished faster than a person could play it, so
// tests that send a score used to wait in real time (11-25 s each). The
// sessions they are given are signed as if begun half an hour earlier.
test("a test's game session looks half an hour old", async ({ page, baseURL }) => {
  await page.goto(baseURL);
  const session = await page.evaluate(() => fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then(r => r.json()));
  expect(Date.now() - session.iat).toBeGreaterThan(29 * 60_000);
  expect(Date.now() - session.iat).toBeLessThan(31 * 60_000);
});
