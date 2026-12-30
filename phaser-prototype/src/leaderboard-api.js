// Talking to the leaderboard endpoints: one request helper with a timeout and a
// check that the answer really is JSON (an ad blocker or a proxy can answer with
// a web page instead), and a client that keeps each board for 30 seconds.

import { apiUrl } from "./endpoint.js";
import { dayKey } from "./daily.js";

const CACHE_MS = 30_000;
const TIMEOUT_MS = 10_000;

export async function leaderboardRequest(options = {}, path = "/api/leaderboard") {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const requestOptions = { ...options, signal: controller.signal };
    const response = await fetch(apiUrl(path), requestOptions);
    const type = response.headers.get("content-type") || "";
    if (!type.includes("application/json")) {
      throw new Error("Leaderboard is temporarily unavailable.");
    }
    return response;
  } finally { clearTimeout(timeout); }
}

// today(): the player's date, whose board today's garden shows.
export function createLeaderboardApi({ now = () => Date.now(), today = () => dayKey(now()) } = {}) {
  let cache = {};

  // Today's garden is a board per date: at midnight the old one is not kept.
  const query = period => (period === "daily" ? `period=daily&day=${today()}` : `period=${period}`);
  const isFresh = period => {
    const cached = cache[period];
    return Boolean(cached && now() - cached.time < CACHE_MS && cached.query === query(period));
  };

  async function board(period) {
    if (isFresh(period)) return cache[period].entries;
    const asked = query(period);
    const path = period === "all" ? "/api/leaderboard" : `/api/leaderboard?${asked}`;
    const response = await leaderboardRequest({ headers: { accept: "application/json" } }, path);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error("leaderboard_load_failed");
    const entries = Array.isArray(data.entries) ? data.entries : [];
    cache[period] = { time: now(), entries, query: asked };
    return entries;
  }

  // Never cached, and a failure only hides the rank card: the list still works.
  async function me(period, deviceId) {
    const response = await leaderboardRequest(
      { headers: { accept: "application/json" } },
      `/api/leaderboard/me?${query(period)}&device=${encodeURIComponent(deviceId)}`
    );
    if (!response.ok) throw new Error("rank_load_failed");
    return response.json();
  }

  // Tell the server a name should not be on the board. It answers the same
  // whatever happens to the name; only a refusal (too many reports) throws.
  async function report(name) {
    const response = await leaderboardRequest({
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ name })
    }, "/api/report");
    if (!response.ok) throw new Error("report_failed");
  }

  return {
    board,
    me,
    report,
    isFresh,
    forget: period => { delete cache[period]; },
    forgetAll: () => { cache = {}; }
  };
}
