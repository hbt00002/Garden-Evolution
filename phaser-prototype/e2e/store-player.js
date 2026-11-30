// A simple, decent player for the store pictures: it plays real games with the
// game's own rules (src/game-core.js), so every board, score and world it
// reaches is one a person could reach too. It looks two moves ahead, averaging
// over where the next tile may land (2 or 4), and keeps its plants in a snake
// along one corner.
import { createGame, applyMove, slide, CELLS } from "../src/game-core.js";

const DIRS = ["up", "left", "right", "down"];
// Bigger plants want to sit higher in this snake, from the top-left corner.
const SNAKE = [15, 14, 13, 12, 8, 9, 10, 11, 7, 6, 5, 4, 0, 1, 2, 3].map(rank => 4 ** (rank / 3));

const value = board => {
  let total = 0, empty = 0;
  for (let i = 0; i < CELLS; i++) { total += board[i] * SNAKE[i]; if (!board[i]) empty++; }
  return total + empty * 40 * Math.max(...board);
};

// The best a move can expect, `depth` moves deep.
const expect = (board, depth) => {
  const empties = [];
  for (let i = 0; i < CELLS; i++) if (!board[i]) empties.push(i);
  if (!empties.length) return value(board);
  let sum = 0;
  for (const i of empties) for (const [tile, chance] of [[2, .9], [4, .1]]) {
    board[i] = tile;
    sum += chance * best(board, depth - 1).score;
    board[i] = 0;
  }
  return sum / empties.length;
};
const best = (board, depth) => {
  let pick = { dir: null, score: depth > 0 ? -Infinity : value(board) };
  if (depth <= 0) return pick;
  for (const dir of DIRS) {
    const next = board.slice();
    if (!slide(next, dir).moved) continue;
    const score = expect(next, depth);
    if (score > pick.score) pick = { dir, score };
  }
  return pick.dir ? pick : { dir: null, score: value(board) };
};

// Plays from `seed` until `stop(game)` says so (or the game ends). Returns the game.
// It reaches the sakura (2048) in about a thousand moves; the moon tree is beyond it.
export function playUntil(seed, stop) {
  const game = createGame(seed);
  while (!game.over && !stop(game)) {
    const { dir } = best(game.board, 2);
    if (!dir || !applyMove(game, dir)) break;
  }
  return game;
}
