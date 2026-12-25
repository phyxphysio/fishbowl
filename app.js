"use strict";

const KEYS = { settings: "fishbowl.settings", game: "fishbowl.game" };
const MIN_PLAYERS = 4;
const MAX_SLIP = 40;
const IS_LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);

// ── Storage ───────────────────────────────────────────────────────────────────

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* play on, unsaved */ }
}

const settings = {
  scale: 1, theme: "dark", speak: false, sound: true,
  players: [], teamCount: 2, perPlayer: 4, seconds: 60,
  ...load(KEYS.settings, {}),
};
function saveSettings() { save(KEYS.settings, settings); applySettings(); }

function applySettings() {
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.style.setProperty("--scale", String(settings.scale));
  document.querySelector('meta[name="theme-color"]').content =
    getComputedStyle(root).getPropertyValue("--bg").trim() || "#111111";
}

let g = load(KEYS.game, null);
function saveGame() { save(KEYS.game, g); }

// ── DOM helpers (text only, never innerHTML) ──────────────────────────────────

function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const app = document.getElementById("app");
const live = document.getElementById("live");

let announceTimer = 0;
function announce(msg) {
  clearTimeout(announceTimer);
  live.textContent = "";
  announceTimer = setTimeout(() => { live.textContent = msg; }, 50);
}
function hush() { clearTimeout(announceTimer); live.textContent = ""; }

// Replace the screen, then move focus to its heading so screen readers start there.
function show(...nodes) {
  app.replaceChildren(...nodes.flat().filter(Boolean));
  const h1 = app.querySelector("h1");
  if (h1) {
    h1.setAttribute("tabindex", "-1");
    h1.focus({ preventScroll: true });
  }
  window.scrollTo(0, 0);
}

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

function button(label, onclick, cls) { return h("button", { type: "button", class: cls, onclick }, label); }
function backButton() { return button("‹ Home", () => go("#/"), "back"); }
function count(n, word) { return `${n} ${word}${n === 1 ? "" : "s"}`; }

// Two taps for anything that throws away the game.
function confirmButton(label, sure, onconfirm) {
  let armed = false;
  const b = button(label, () => {
    if (armed) return onconfirm();
    armed = true;
    b.textContent = sure;
    announce(sure);
  });
  return b;
}

// A row of buttons where exactly one is chosen.
function choice(legend, options, get, set) {
  const row = h("div", { class: "row" });
  options.forEach(([value, label]) => {
    const b = button(label, () => {
      set(value);
      for (const x of row.children) x.setAttribute("aria-pressed", String(x === b));
    });
    b.setAttribute("aria-pressed", String(get() === value));
    row.append(b);
  });
  return h("fieldset", {}, h("legend", {}, legend), row);
}

// Ignore taps for a moment, so a tap meant for the old screen doesn't hit the new one.
let guardUntil = 0;
function guard(ms) { guardUntil = performance.now() + ms; }
document.addEventListener("click", (e) => {
  if (performance.now() < guardUntil) { e.preventDefault(); e.stopPropagation(); }
}, true);

// ── Sound, vibration, keeping the screen awake ────────────────────────────────

let audio = null;
function wakeAudio() {
  // Phones only allow sound that starts from a tap.
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state !== "running") audio.resume();
  } catch (_) { audio = null; }
}
function beep(freq, secs, delay = 0, type = "sine") {
  if (!settings.sound || !audio) return;
  const t = audio.currentTime + delay;
  const osc = audio.createOscillator();
  const vol = audio.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  vol.gain.setValueAtTime(0.35, t);
  vol.gain.exponentialRampToValueAtTime(0.001, t + secs);
  osc.connect(vol).connect(audio.destination);
  osc.start(t);
  osc.stop(t + secs);
}
function buzz(pattern) { if (navigator.vibrate) navigator.vibrate(pattern); }
function buzzer() {
  [0, 0.3, 0.6].forEach((d) => beep(220, 0.28, d, "square"));
  buzz([300, 100, 300]);
}

let wakeLock = null;
async function keepAwake() {
  try {
    const lock = await navigator.wakeLock.request("screen");
    if (ticker) wakeLock = lock; else lock.release();
  } catch (_) { /* not supported: the turn just pauses if the phone locks */ }
}
function letSleep() { if (wakeLock) { wakeLock.release(); wakeLock = null; } }

// ── Router ────────────────────────────────────────────────────────────────────

function route() {
  pauseClock();
  hush();
  const page = location.hash.replace(/^#\/?/, "");
  if (page === "settings") return renderSettings();
  if (page === "players") return renderPlayers();
  if (page === "teams" && settings.players.length >= MIN_PLAYERS) return renderTeams();
  if (page === "play" && g) return renderGame();
  renderHome();
}
window.addEventListener("hashchange", route);

function renderGame() {
  ({
    slips: renderHandoff, ready: renderReady, turn: renderPaused,
    review: renderReview, roundEnd: renderRoundEnd, done: renderDone,
  })[g.phase]();
}

// ── Home and rules ────────────────────────────────────────────────────────────

function howTo() {
  return h("details", {},
    h("summary", {}, "How to play"),
    h("ol", {}, [
      "Everyone secretly writes a few slips: people, places, things, anything. They all go in the bowl.",
      "Teams take turns. One player gives clues and their own team guesses as many as they can before time runs out.",
      ...Game.ROUNDS.map((r, i) => `Round ${i + 1}, ${r.name}. ${r.rule}`),
      "The same slips are used in every round, so remember them!",
      "You can skip once per turn. The word goes back in the bowl.",
      "If you empty the bowl with time left, you keep that time and start the next round.",
      "Each word guessed is one point. Most points after three rounds wins.",
    ].map((s) => h("li", {}, s))));
}

function renderHome() {
  const playing = g && g.phase !== "done";
  show(
    h("h1", {}, "Fishbowl"),
    h("p", {}, "Describe it, act it out, then one word. Pass one phone around."),
    playing ? button("Continue game", () => go("#/play"), "primary big") : null,
    playing
      ? confirmButton("New game", "Tap again to drop the current game", () => go("#/players"))
      : button("New game", () => go("#/players"), "primary big"),
    howTo(),
    button("Settings", () => go("#/settings")),
  );
}

// ── Settings ──────────────────────────────────────────────────────────────────

function renderSettings() {
  const size = h("p", { class: "progress", "aria-live": "polite" });
  const setScale = (d) => {
    settings.scale = Math.min(2, Math.max(0.8, Math.round((settings.scale + d) * 10) / 10));
    saveSettings();
    size.textContent = `Text size: ${Math.round(settings.scale * 100)}%`;
  };
  setScale(0);
  const smaller = button("A −", () => setScale(-0.1));
  smaller.setAttribute("aria-label", "Smaller text");
  const bigger = button("A +", () => setScale(0.1));
  bigger.setAttribute("aria-label", "Bigger text");
  const pick = (key) => [() => settings[key], (v) => { settings[key] = v; saveSettings(); }];

  show(
    backButton(),
    h("h1", {}, "Settings"),
    size,
    h("div", { class: "row" }, smaller, bigger),
    choice("Colours", [["dark", "Dark"], ["light", "Light"], ["auto", "Auto"]], ...pick("theme")),
    choice("Timer sounds", [[true, "On"], [false, "Off"]], ...pick("sound")),
    choice("VoiceOver says the secret word", [[false, "Off"], [true, "On"]], ...pick("speak")),
    h("p", { class: "muted" }, "Only turn this on with an earbud in, or everyone will hear the word. Timer sounds will go to the earbud too."),
  );
}

// ── New game: players, then teams ─────────────────────────────────────────────

function renderPlayers(focusInput) {
  const names = settings.players;
  const input = h("input", { type: "text", id: "pname", maxlength: 20, autocomplete: "off", autocapitalize: "words", enterkeyhint: "done" });
  const err = h("p", { class: "error", role: "alert", hidden: true });
  input.addEventListener("input", () => { err.hidden = true; });

  const add = () => {
    const n = Game.normal(input.value);
    if (!n) return true;
    if (names.some((x) => x.toLowerCase() === n.toLowerCase())) {
      err.textContent = `There's already a player called ${n}. Add an initial or nickname.`;
      err.hidden = false;
      return false;
    }
    names.push(n);
    saveSettings();
    return true;
  };

  const list = h("ul", { class: "plain stack" }, names.map((n, i) => {
    const b = button("Remove", () => {
      names.splice(i, 1);
      saveSettings();
      renderPlayers();
      announce(`${n} removed.`);
    }, "remove");
    b.setAttribute("aria-label", `Remove ${n}`);
    return h("li", { class: "person" }, h("span", {}, n), b);
  }));

  show(
    backButton(),
    h("h1", {}, "Who's playing?"),
    h("form", { class: "stack", onsubmit: (e) => {
      e.preventDefault();
      if (!input.value.trim() || !add()) return;
      const n = names[names.length - 1];
      renderPlayers(true);
      announce(`${n} added. ${count(names.length, "player")}.`);
    } },
    h("label", { for: "pname" }, "Player name"), input, err,
    h("button", { type: "submit" }, "Add player")),
    h("h2", {}, count(names.length, "player")),
    list,
    button("Next: teams", () => {
      if (!add()) return;
      if (names.length < MIN_PLAYERS) {
        renderPlayers(true);
        announce(`You need at least ${MIN_PLAYERS} players.`);
        return;
      }
      draftTeams = null;
      go("#/teams");
    }, "primary big"),
    names.length < MIN_PLAYERS ? h("p", { class: "muted" }, `You need at least ${MIN_PLAYERS} players.`) : null,
  );
  if (focusInput) input.focus();
}

let draftTeams = null;
function renderTeams() {
  const names = settings.players;
  if (names.length < 6) settings.teamCount = 2;
  const deal = () => { draftTeams = Game.makeTeams(names.length, settings.teamCount); };
  if (!draftTeams) deal();
  const small = draftTeams.some((t) => t.length < 2);
  const pick = (key) => [() => settings[key], (v) => { settings[key] = v; saveSettings(); }];

  const move = (p, from) => {
    const to = (from + 1) % draftTeams.length;
    draftTeams[from] = draftTeams[from].filter((x) => x !== p);
    draftTeams[to].push(p);
    renderTeams();
    announce(`${names[p]} is now in team ${to + 1}.`);
  };

  show(
    button("‹ Players", () => go("#/players"), "back"),
    h("h1", {}, "Teams"),
    names.length >= 6
      ? choice("How many teams?", [[2, "2"], [3, "3"]], () => settings.teamCount,
        (v) => { settings.teamCount = v; saveSettings(); deal(); renderTeams(); })
      : null,
    h("p", {}, "Tap a name to move them to the other team."),
    draftTeams.map((t, i) => h("section", { class: "stack" },
      h("h2", {}, `Team ${i + 1}`),
      t.map((p) => {
        const b = button(names[p], () => move(p, i));
        b.setAttribute("aria-label", `${names[p]}, team ${i + 1}. Tap to move.`);
        return b;
      }))),
    button("Shuffle teams", () => { deal(); renderTeams(); announce("Teams shuffled."); }),
    h("hr"),
    choice("Slips each", [3, 4, 5, 6].map((n) => [n, String(n)]), ...pick("perPlayer")),
    choice("Seconds per turn", [30, 45, 60, 90].map((n) => [n, String(n)]), ...pick("seconds")),
    small ? h("p", { class: "error" }, "Every team needs at least 2 players.") : null,
    h("button", { type: "button", class: "primary big", disabled: small, onclick: () => {
      g = Game.create({
        players: names.slice(), teams: draftTeams,
        perPlayer: settings.perPlayer, seconds: settings.seconds,
      });
      draftTeams = null;
      saveGame();
      go("#/play");
    } }, "Start writing slips"),
  );
}

// ── Writing slips ─────────────────────────────────────────────────────────────

function renderHandoff() {
  const w = Game.writer(g);
  show(
    backButton(),
    h("h1", {}, `Pass the phone to ${g.players[w]}`),
    h("p", {}, `${g.players[w]} will write ${count(g.perPlayer, "slip")}. Everyone else, no peeking.`),
    button(`I'm ${g.players[w]}`, () => renderWrite(w), "primary big"),
  );
}

function renderWrite(w, notice) {
  const n = g.slips.filter((s) => s.by === w).length + 1;
  const input = h("input", { type: "text", id: "slip", maxlength: MAX_SLIP, autocomplete: "off", autocapitalize: "sentences", enterkeyhint: "next" });
  const err = h("p", { class: "error", role: "alert", hidden: true });
  input.addEventListener("input", () => { err.hidden = true; });

  show(
    h("h1", {}, `${g.players[w]}: slip ${n} of ${g.perPlayer}`),
    notice ? h("p", { class: "muted" }, notice) : null,
    h("form", { class: "stack", onsubmit: (e) => {
      e.preventDefault();
      const text = Game.normal(input.value);
      if (!text) { err.textContent = "Write something first, or tap Give me an idea."; err.hidden = false; return; }
      if (Game.hasSlip(g, text)) {
        err.textContent = "That one's already in the bowl. Try another.";
        err.hidden = false;
        input.select();
        return;
      }
      Game.addSlip(g, w, text);
      saveGame();
      if (g.phase === "slips" && Game.writer(g) === w) return renderWrite(w, "In the bowl.");
      guard(400);
      renderGame();
    } },
    h("label", { for: "slip" }, "A person, place, thing, anything"),
    input, err,
    h("button", { type: "submit", class: "primary big" }, "Put it in the bowl"),
    button("Give me an idea", () => {
      const free = IDEAS.filter((x) => !Game.hasSlip(g, x) && x !== input.value);
      input.value = free[Math.floor(Math.random() * free.length)];
      err.hidden = true;
      // Don't let VoiceOver read a secret slip to the room.
      announce(settings.speak ? input.value : "Idea filled in.");
    })),
  );
  input.focus();
}

// ── Scores ────────────────────────────────────────────────────────────────────

function teamNames(t) { return g.teams[t].map((p) => g.players[p]).join(", "); }

function scoreboard() {
  return h("div", { class: "scores" }, g.teams.map((_, t) => h("div", { class: "score" },
    h("span", { class: "name" }, `Team ${t + 1}`),
    h("span", { class: "num" }, String(Game.total(g, t))))));
}

// ── A turn ────────────────────────────────────────────────────────────────────

function renderReady() {
  const r = Game.ROUNDS[g.round];
  const who = g.players[Game.giver(g)];
  show(
    backButton(),
    h("h1", {}, `Pass the phone to ${who}`),
    h("p", { class: "turn" }, `Team ${g.team + 1} guesses: ${teamNames(g.team)}`),
    h("div", { class: "card" },
      h("h2", {}, `Round ${g.round + 1}: ${r.name}`),
      h("p", {}, r.rule)),
    h("p", { class: "progress" }, `${count(g.carry ? Math.ceil(g.carry) : g.seconds, "second")}. ${count(g.bowl.length, "word")} left in the bowl.`),
    settings.speak ? h("p", { class: "notice" }, "VoiceOver will say the secret words. Check your earbud is in.") : null,
    button("Start the timer", () => {
      Game.startTurn(g);
      saveGame();
      runTurn();
    }, "primary big"),
    scoreboard(),
    h("hr"),
    confirmButton("End game early", "Tap again to end the game", () => {
      g.phase = "done";
      saveGame();
      renderGame();
    }),
  );
}

let ticker = 0;
let deadline = 0;

function pauseClock() {
  if (!ticker) return;
  clearInterval(ticker);
  ticker = 0;
  g.turn.remaining = Math.max(0, (deadline - performance.now()) / 1000);
  saveGame();
  letSleep();
}

function pauseTurn() {
  if (!ticker) return;
  pauseClock();
  hush();
  renderPaused();
}
document.addEventListener("visibilitychange", () => { if (document.hidden) pauseTurn(); });
window.addEventListener("pagehide", pauseTurn);

function renderPaused() {
  show(
    backButton(),
    h("h1", {}, "Paused"),
    h("p", { class: "clock" }, String(Math.ceil(g.turn.remaining))),
    h("p", {}, `seconds left. ${g.players[Game.giver(g)]} is giving clues.`),
    button("Keep going", runTurn, "primary big"),
  );
}

// Make the word as large as it can be without splitting a word across lines.
function fitWord(box, word) {
  let lo = 20, hi = 260;
  while (hi - lo > 1) {
    const mid = (lo + hi) / 2;
    word.style.fontSize = `${mid}px`;
    if (word.scrollWidth <= box.clientWidth && word.offsetHeight <= box.clientHeight) lo = mid;
    else hi = mid;
  }
  word.style.fontSize = `${lo}px`;
}
let refit = null;
window.addEventListener("resize", () => { if (ticker && refit) refit(); });

function runTurn() {
  wakeAudio();
  const r = Game.ROUNDS[g.round];
  const clock = h("p", { class: "clock", role: "timer", "aria-live": "off" });
  const word = h("p", { class: "word", "aria-hidden": settings.speak ? null : "true" });
  const box = h("div", { class: "wordbox" }, word);
  const got = button("Got it", () => {
    Game.gotIt(g);
    beep(880, 0.15);
    buzz(40);
    if (g.phase === "review") {
      guard(700);
      g.turn.remaining = Math.max(0, (deadline - performance.now()) / 1000);
      clearInterval(ticker);
      ticker = 0;
      letSleep();
      saveGame();
      return renderReview();
    }
    next();
  }, "primary huge");
  const skip = button("Skip", () => { Game.skip(g); next(); }, "big");
  const pause = button("Pause", pauseTurn, "big");

  const draw = () => {
    word.textContent = g.slips[g.turn.current].text;
    skip.disabled = !Game.canSkip(g);
    skip.textContent = g.turn.skipUsed ? "Skip used" : "Skip";
    fitWord(box, word);
    if (settings.speak) announce(word.textContent);
  };
  const next = () => {
    guard(350); // stops a double tap from counting two words
    saveGame();
    draw();
    if (!settings.speak) announce("New word.");
  };
  refit = () => fitWord(box, word);

  show(
    h("h1", { class: "sr-only" }, `Go! ${r.name}.${settings.speak ? "" : " The secret word is on screen."}`),
    h("div", { class: "turnbar" }, clock, h("p", { class: "turn", "aria-hidden": "true" }, r.name)),
    box,
    got,
    h("div", { class: "row" }, skip, pause),
  );

  let shown = null;
  const tick = () => {
    const left = Math.max(0, (deadline - performance.now()) / 1000);
    const s = Math.ceil(left);
    if (s === shown) return;
    const first = shown === null;
    shown = s;
    clock.textContent = String(s);
    clock.classList.toggle("low", s <= 10);
    if (s === 0) {
      clearInterval(ticker);
      ticker = 0;
      letSleep();
      hush();
      buzzer();
      g.turn.remaining = 0;
      Game.endTurn(g);
      saveGame();
      guard(900);
      return renderReview();
    }
    if (s <= 10 && !first) beep(s <= 3 ? 990 : 660, 0.12);
    g.turn.remaining = left;
    saveGame();
  };
  deadline = performance.now() + g.turn.remaining * 1000;
  ticker = setInterval(tick, 100);
  tick();
  if (!ticker) return;
  keepAwake();
  draw();
}

// ── After a turn ──────────────────────────────────────────────────────────────

function renderReview() {
  const t = g.turn;
  const cleared = t.current === null;
  const total = h("p", { class: "winner", "aria-live": "polite" });
  const update = () => { total.textContent = `${count(Game.counted(g).length, "point")} for team ${g.team + 1}`; };
  update();

  const toggle = (label, isOn, flip) => {
    const text = () => `${isOn() ? "✓" : "✗"} ${label}`;
    const b = button(text(), () => {
      flip();
      b.setAttribute("aria-pressed", String(isOn()));
      b.textContent = text();
      saveGame();
      update();
    });
    b.setAttribute("aria-pressed", String(isOn()));
    b.setAttribute("aria-label", label); // the state is spoken from aria-pressed
    return b;
  };

  show(
    h("h1", {}, cleared ? "The bowl is empty!" : "Time's up!"),
    total,
    button("Save and carry on", () => {
      Game.confirmTurn(g);
      saveGame();
      guard(400);
      renderGame();
    }, "primary big"),
    t.got.length ? h("h2", {}, "Words you got") : null,
    t.got.length ? h("p", { class: "muted" }, "Tap one to take it off if it shouldn't count.") : null,
    h("div", { class: "stack" }, t.got.map((id) => toggle(g.slips[id].text,
      () => !t.denied.includes(id),
      () => { t.denied = t.denied.includes(id) ? t.denied.filter((x) => x !== id) : [...t.denied, id]; }))),
    cleared ? null : h("h2", {}, "The last word"),
    cleared ? null : h("p", { class: "muted" }, "It stays secret and goes back in the bowl, unless you got it right on the buzzer."),
    cleared ? null : toggle("Got the last word in time", () => t.lastGot, () => { t.lastGot = !t.lastGot; }),
  );
}

function renderRoundEnd() {
  const r = Game.ROUNDS[g.round];
  show(
    h("h1", {}, `End of round ${g.round}`),
    scoreboard(),
    h("div", { class: "card" },
      h("h2", {}, `Next, round ${g.round + 1}: ${r.name}`),
      h("p", {}, r.rule),
      h("p", {}, "All the same words go back in the bowl.")),
    g.carry ? h("p", { class: "notice" }, `${g.players[Game.giver(g)]} keeps going with ${count(Math.ceil(g.carry), "second")} left over.`) : null,
    button(`Start round ${g.round + 1}`, () => { g.phase = "ready"; saveGame(); renderGame(); }, "primary big"),
  );
}

function renderDone() {
  const totals = g.teams.map((_, t) => Game.total(g, t));
  const best = Math.max(...totals);
  const winners = totals.flatMap((s, t) => (s === best ? [t] : []));
  show(
    h("h1", {}, winners.length > 1 ? "It's a tie!" : `Team ${winners[0] + 1} wins!`),
    winners.length === 1 ? h("p", { class: "turn" }, teamNames(winners[0])) : null,
    scoreboard(),
    g.teams.map((_, t) => h("section", { class: "card" },
      h("h2", {}, `Team ${t + 1}: ${teamNames(t)}`),
      h("ul", {}, Game.ROUNDS.map((r, i) => h("li", {}, `${r.name}: ${g.scores[t][i]}`))))),
    button("Play again", () => { draftTeams = null; go("#/players"); }, "primary big"),
    button("Home", () => go("#/")),
  );
}

// ── Start ─────────────────────────────────────────────────────────────────────

applySettings();
if ("serviceWorker" in navigator && !IS_LOCAL) navigator.serviceWorker.register("sw.js").catch(() => {});
route();
