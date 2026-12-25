"use strict";
const test = require("node:test");
const assert = require("node:assert");
const G = require("../game.js");

function ready(n = 4, per = 2) {
  const g = G.create({ players: Array.from({ length: n }, (_, i) => `P${i}`), teams: [[0, 1], [2, 3]], perPlayer: per, seconds: 60 });
  while (G.writer(g) !== null) G.addSlip(g, G.writer(g), `word ${g.slips.length}`);
  return g;
}

test("teams are even and include everyone once", () => {
  const t = G.makeTeams(7, 3);
  assert.deepEqual(t.map((x) => x.length), [3, 2, 2]);
  assert.deepEqual(t.flat().sort(), [0, 1, 2, 3, 4, 5, 6]);
});

test("each player writes their share, then the game is ready", () => {
  const g = ready();
  assert.equal(g.phase, "ready");
  assert.equal(g.bowl.length, 8);
  assert.ok(G.hasSlip(g, "  WORD   0 "));
});

test("one skip per turn, and the skipped word comes back only when it is last", () => {
  const g = ready();
  G.startTurn(g);
  const skipped = g.turn.current;
  G.skip(g);
  assert.notEqual(g.turn.current, skipped);
  assert.equal(G.canSkip(g), false);
  for (let i = 0; i < 7; i++) { assert.notEqual(g.turn.current, skipped); G.gotIt(g); }
  assert.equal(g.turn.current, skipped);
  G.gotIt(g);
  assert.equal(g.phase, "review");
});

test("cannot skip the only word left", () => {
  const g = ready();
  G.startTurn(g);
  for (let i = 0; i < 7; i++) G.gotIt(g);
  assert.equal(G.canSkip(g), false);
});

test("time up: guessed words score, the current one stays in the bowl", () => {
  const g = ready();
  G.startTurn(g); G.gotIt(g); G.gotIt(g);
  g.turn.remaining = 0;
  G.endTurn(g); G.confirmTurn(g);
  assert.equal(g.scores[0][0], 2);
  assert.equal(g.bowl.length, 6);
  assert.equal(g.team, 1);
  assert.equal(G.giver(g), 2);
});

test("review can remove a word and add the last-second one", () => {
  const g = ready();
  G.startTurn(g); G.gotIt(g); G.gotIt(g);
  G.endTurn(g);
  g.turn.denied.push(g.turn.got[0]);
  g.turn.lastGot = true;
  const last = g.turn.current;
  G.confirmTurn(g);
  assert.equal(g.scores[0][0], 2);
  assert.ok(!g.bowl.includes(last));
});

test("clearing the bowl carries leftover time to the same player", () => {
  const g = ready();
  G.startTurn(g);
  g.turn.remaining = 22;
  while (g.phase === "turn") G.gotIt(g);
  G.confirmTurn(g);
  assert.equal(g.phase, "roundEnd");
  assert.equal(g.round, 1);
  assert.equal(g.bowl.length, 8);
  assert.equal(G.giver(g), 0);
  G.startTurn(g);
  assert.equal(g.turn.remaining, 22);
});

test("full games always finish with every word scored in every round", () => {
  for (let k = 0; k < 200; k++) {
    const g = ready(4, 3);
    let turns = 0;
    while (g.phase !== "done") {
      assert.ok(++turns < 1000);
      G.startTurn(g);
      const goal = Math.floor(Math.random() * 6);
      for (let i = 0; i < goal && g.phase === "turn"; i++) {
        if (Math.random() < 0.3) G.skip(g);
        G.gotIt(g);
      }
      if (g.phase === "turn") { g.turn.remaining = 0; G.endTurn(g); }
      G.confirmTurn(g);
    }
    for (const r of [0, 1, 2]) assert.equal(g.scores[0][r] + g.scores[1][r], 12);
  }
});
