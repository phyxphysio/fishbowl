"use strict";
// Game rules only: no screens, no storage. app.js draws whatever state this produces.

const ROUNDS = [
  { name: "Describe it", rule: "Say anything except the words on the slip." },
  { name: "Act it out", rule: "Actions only. No talking and no sounds." },
  { name: "One word", rule: "Say one word only, then stop." },
];
const MIN_CARRY = 5; // seconds left that are worth carrying into the next round

const Game = {
  ROUNDS,

  shuffle(arr, rand = Math.random) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  },

  // Deals player indexes into teams as evenly as possible.
  makeTeams(playerCount, teamCount, rand) {
    const teams = Array.from({ length: teamCount }, () => []);
    Game.shuffle([...Array(playerCount).keys()], rand).forEach((p, i) => teams[i % teamCount].push(p));
    return teams;
  },

  create({ players, teams, perPlayer, seconds }) {
    return {
      players, teams, perPlayer, seconds,
      phase: "slips", // slips, ready, turn, review, roundEnd, done
      slips: [],      // { text, by }
      bowl: [],       // indexes into slips still to be guessed this round
      round: 0,
      scores: teams.map(() => [0, 0, 0]),
      team: 0,
      next: teams.map(() => 0),
      carry: 0,
      turn: null,
    };
  },

  writer(g) {
    const i = g.players.findIndex((_, p) => g.slips.filter((s) => s.by === p).length < g.perPlayer);
    return i < 0 ? null : i;
  },

  normal(text) { return text.trim().replace(/\s+/g, " "); },

  hasSlip(g, text) {
    const t = Game.normal(text).toLowerCase();
    return g.slips.some((s) => s.text.toLowerCase() === t);
  },

  addSlip(g, by, text) {
    g.slips.push({ text: Game.normal(text), by });
    if (Game.writer(g) === null) {
      g.bowl = g.slips.map((_, i) => i);
      g.phase = "ready";
    }
  },

  giver(g) {
    const team = g.teams[g.team];
    return team[g.next[g.team] % team.length];
  },

  total(g, t) { return g.scores[t].reduce((a, b) => a + b, 0); },

  startTurn(g, rand) {
    g.turn = {
      remaining: g.carry || g.seconds,
      got: [], denied: [], current: null, aside: null, skipUsed: false, lastGot: false,
    };
    g.carry = 0;
    g.phase = "turn";
    Game.draw(g, rand);
  },

  draw(g, rand = Math.random) {
    const t = g.turn;
    const left = g.bowl.filter((i) => !t.got.includes(i));
    // A skipped word only comes back this turn if it's the last one left.
    const pool = left.length > 1 ? left.filter((i) => i !== t.aside) : left;
    t.current = pool.length ? pool[Math.floor(rand() * pool.length)] : null;
  },

  gotIt(g, rand) {
    g.turn.got.push(g.turn.current);
    Game.draw(g, rand);
    if (g.turn.current === null) Game.endTurn(g);
  },

  canSkip(g) {
    return !g.turn.skipUsed && g.bowl.length - g.turn.got.length > 1;
  },

  skip(g, rand) {
    if (!Game.canSkip(g)) return;
    g.turn.skipUsed = true;
    g.turn.aside = g.turn.current;
    Game.draw(g, rand);
  },

  endTurn(g) { g.phase = "review"; },

  counted(g) {
    const t = g.turn;
    const ids = t.got.filter((i) => !t.denied.includes(i));
    if (t.lastGot && t.current !== null) ids.push(t.current);
    return ids;
  },

  confirmTurn(g) {
    const ids = Game.counted(g);
    const cleared = g.turn.current === null;
    const remaining = g.turn.remaining;
    g.scores[g.team][g.round] += ids.length;
    g.bowl = g.bowl.filter((i) => !ids.includes(i));
    g.turn = null;

    if (g.bowl.length === 0) {
      if (g.round === ROUNDS.length - 1) { g.phase = "done"; return; }
      g.round += 1;
      g.bowl = g.slips.map((_, i) => i);
      g.phase = "roundEnd";
      // Emptied the bowl with time left: the same player keeps going next round.
      if (cleared && remaining >= MIN_CARRY) { g.carry = remaining; return; }
    } else {
      g.phase = "ready";
    }
    g.next[g.team] += 1;
    g.team = (g.team + 1) % g.teams.length;
  },
};

if (typeof module !== "undefined") module.exports = Game;
