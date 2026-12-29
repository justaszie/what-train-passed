/* ---------- Tuning: change the numbers here to change how the game feels ---------- */

const LEVELS = {
  // seconds   time to answer            clarity   how clear the photo is at the start and at the end
  // choices   0 means type the name     tiers     how often famous / known / hard trains come up
  // decoys    how many wrong answers are lookalikes
  easy:   { name: "Day tripper", note: "Easy. Famous trains, four choices, 25 seconds.",
            seconds: 25, choices: 4, decoys: 1, clarity: [0.16, 0.92], times: 1,   tiers: [1, 0.22, 0] },
  medium: { name: "Commuter",    note: "Medium. Trickier wrong answers, 20 seconds. Scores ×1.5.",
            seconds: 20, choices: 4, decoys: 2, clarity: [0.08, 0.8],  times: 1.5, tiers: [0.7, 1, 0.12] },
  hard:   { name: "Spotter",     note: "Hard. Six lookalikes, 16 seconds. Scores ×2.",
            seconds: 16, choices: 6, decoys: 5, clarity: [0.02, 0.68], times: 2,   tiers: [0.35, 0.9, 1] },
  expert: { name: "Driver",      note: "Expert. No choices: type the name. Scores ×3.",
            seconds: 32, choices: 0, decoys: 3, clarity: [0, 0.8],     times: 3,   tiers: [0.5, 1, 1] },
};
const MODES = {
  ten:   { name: "Ten trains", rounds: 10, start: "Start ten trains", about: "Ten trains, one score. Beat your best." },
  last:  { name: "Last train", rounds: Infinity, start: "Start last train", about: "Three misses and you’re out. The clock gets shorter every time." },
  daily: { name: "Daily eight", rounds: 8, start: "Start today’s eight", about: "The same eight trains for everyone, once a day, at Commuter level." },
};
const WORTH = { most: 1000, least: 200 };        // points for the picture, before multipliers
const FIRST_SIGHTING = 250, FULL_HOUSE = 2000, STREAK_STEP = 0.1, STREAK_CAP = 10;
const LAST_TRAIN_SHRINK = 0.96, LAST_TRAIN_FLOOR = 0.4, LIVES = 3, HOLD_SECONDS = 6;
const DAILY_ONE = Date.UTC(2026, 11, 29);        // the date of daily game number 1
const RANKS = [
  [0, "Platform loiterer"], [5000, "Flask and sandwiches"], [15000, "Notebook carrier"], [35000, "End-of-platform regular"],
  [70000, "Lineside photographer"], [120000, "Shed basher"], [200000, "Haulage addict"], [350000, "Walking timetable"],
];

/* ---------- Helpers ---------- */

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = n => Math.round(n).toLocaleString("en-GB");
const byId = Object.fromEntries(TRAINS.map(t => [t.id, t]));
const plain = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const canHover = matchMedia("(hover:hover)").matches;

function shuffle(list, rand) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function seeded(seed) {                           // mulberry32: same seed, same game
  return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function dailyNumber() {                          // counts the player's own calendar days
  const d = new Date();
  return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - DAILY_ONE) / 864e5) + 1;
}

/* ---------- Saved progress (this browser only) ---------- */

const KEY = "what-just-passed";
const save = Object.assign({ points: 0, seen: {}, best: {}, recent: [], lastPhoto: {}, daily: null, dailyRun: 0, level: "easy", mode: "ten", muted: false },
  (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })());
if (!LEVELS[save.level]) save.level = "easy";
if (!MODES[save.mode]) save.mode = "ten";
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* private window: play on without saving */ } };
const spotted = () => TRAINS.filter(t => save.seen[t.id]).length;
const rankFor = points => RANKS.findLastIndex(([need]) => points >= need);

/* ---------- Photos ---------- */

const photoPage = p => "https://commons.wikimedia.org/wiki/File:" + encodeURIComponent(p[1].replaceAll(" ", "_"));
function photoUrls(train, n) {
  if (PHOTO_SOURCE === "local") return [`photos/${train.id}-${n}.jpg`];
  const [src, file] = train.photos[n];
  return [src, "https://commons.wikimedia.org/wiki/Special:FilePath/" + encodeURIComponent(file) + "?width=960"];
}
function loadImage(url, wait = 15000) {
  return new Promise((done, fail) => {
    const img = new Image(), timer = setTimeout(() => { img.src = ""; fail(new Error("slow")); }, wait);
    img.onload = () => { clearTimeout(timer); done(img); };
    img.onerror = () => { clearTimeout(timer); fail(new Error("blocked")); };
    img.src = url;
  });
}
async function loadPhoto(train, n) {
  let error;
  for (const url of photoUrls(train, n)) { try { return await loadImage(url); } catch (e) { error = e; } }
  throw error;
}
const credit = p => `Photo by ${esc(p[2])}, ${p[4] ? `<a href="${esc(p[4])}" target="_blank" rel="noopener">${esc(p[3])}</a>` : esc(p[3])}, <a href="${esc(photoPage(p))}" target="_blank" rel="noopener">on Wikimedia Commons</a>`;

/* ---------- Choosing trains and wrong answers ---------- */

function pickTrain(level, used, rand, daily) {
  const weigh = t => {
    let w = level.tiers[t.tier - 1];
    if (!w || used.has(t.id)) return 0;
    if (!daily) {                                 // the daily must not depend on who is playing
      if (save.recent.includes(t.id)) w *= 0.08;
      if (!save.seen[t.id]) w *= 1.6;
    }
    return w;
  };
  let pool = TRAINS.map(t => [t, weigh(t)]).filter(p => p[1]);
  if (!pool.length) { used.clear(); pool = TRAINS.map(t => [t, weigh(t)]).filter(p => p[1]); }
  let at = rand() * pool.reduce((sum, p) => sum + p[1], 0);
  return (pool.find(p => (at -= p[1]) <= 0) ?? pool.at(-1))[0];
}
function likeness(a, b) {
  return (a.like.includes(b.id) ? 6 - a.like.indexOf(b.id) : 0) + (b.like.includes(a.id) ? 2 : 0)
    + (a.kind === b.kind ? 2 : 0) + (a.region === b.region ? 1.5 : 0) + (Math.abs(a.year - b.year) < 12 ? 1 : 0);
}
function pickOptions(train, level, count, rand) {
  const others = TRAINS.filter(t => t !== train).map(t => ({ t, s: likeness(train, t) + rand() * 1.5 })).sort((a, b) => b.s - a.s);
  const close = shuffle(others.slice(0, Math.max(level.decoys + 1, 3)), rand).slice(0, Math.min(level.decoys, count - 1)).map(o => o.t);
  const known = others.map(o => o.t).filter(t => !close.includes(t) && level.tiers[t.tier - 1] >= 0.2);
  // The rest are plausible rather than identical: same sort of train where possible.
  const related = known.filter(t => t.kind === train.kind || Math.abs(t.year - train.year) < 15);
  const rest = shuffle(related.length > 3 ? related : known, rand).slice(0, count - 1 - close.length);
  return shuffle([train, ...close, ...rest], rand);
}

/* ---------- The window: one canvas shared by the home screen and the game ---------- */

const stage = new Stage($("photo"), $("window"));
const track = new Track($("track"));
let G = null;                                     // the game being played, or null
let demo = null;                                  // the train idling on the home screen
let view = "home";

const setLoading = text => { $("loading").textContent = text || ""; $("loading").classList.toggle("off", !text); };
function setView(name) {
  view = document.body.dataset.view = name;
  $("board").hidden = name !== "home" && name !== "play";
  $("end").hidden = name !== "end"; $("book").hidden = name !== "book";
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.body).getPropertyValue("--paint").trim();
  window.scrollTo(0, 0);
}
const setLevel = id => { document.body.dataset.level = id; stage.flapInk = null; };

/* ---------- Home ---------- */

function home() {
  G = null;
  setLevel(save.mode === "daily" ? "medium" : save.level);
  setView("home"); track.hurry(false);
  renderHome(); startDemo();
}
function renderHome() {
  const mode = MODES[save.mode], daily = save.mode === "daily", today = daily && save.daily?.n === dailyNumber() ? save.daily : null;
  const focused = document.activeElement?.dataset?.pick;
  $("book-count").textContent = spotted() ? `${spotted()}/${TRAINS.length}` : "";
  $("side").innerHTML = `
    <div class="modes" role="radiogroup" aria-label="Game">${Object.entries(MODES).map(([id, m]) =>
      `<button type="button" role="radio" data-pick="mode:${id}" aria-checked="${id === save.mode}">${m.name}</button>`).join("")}</div>
    <p class="about">${mode.about}</p>
    <div class="levels" role="radiogroup" aria-label="Level">${Object.entries(LEVELS).map(([id, l]) =>
      `<button type="button" role="radio" data-pick="level:${id}" aria-checked="${id === (daily ? "medium" : save.level)}" ${daily ? "disabled" : ""}><strong>${l.name}</strong><small>${l.note}</small></button>`).join("")}</div>
    <button type="button" class="go" id="start">${!today ? mode.start : today.log.length < MODES.daily.rounds ? "Carry on with today’s eight" : "See today’s result"}</button>`;
  if (focused) document.querySelector(`[data-pick="${focused}"]`)?.focus();

  const r = rankFor(save.points), next = RANKS[r + 1], from = RANKS[r][0];
  const best = save.best[bestKey()];
  $("foot").innerHTML = `
    <div class="stat"><h2>${RANKS[r][1]}</h2><div class="gauge"><i style="width:${next ? 100 * (save.points - from) / (next[0] - from) : 100}%"></i></div>
      <p>${next ? `${fmt(next[0] - save.points)} points to ${next[1]}` : `${fmt(save.points)} points. There is nothing left to prove.`}</p></div>
    <div class="stat"><h2>${spotted()} of ${TRAINS.length} trains spotted</h2><div class="gauge"><i style="width:${100 * spotted() / TRAINS.length}%"></i></div>
      <p>Every train you name goes in your logbook.</p></div>
    <div class="stat"><h2>${daily ? (save.dailyRun > 1 && save.daily?.n >= dailyNumber() - 1 ? `${save.dailyRun} days in a row` : `Daily number ${dailyNumber()}`)
      : best ? `Best score: ${fmt(best)}` : "No best score yet"}</h2>
      <p>${daily ? "A new eight arrives at midnight." : `${mode.name}, ${LEVELS[save.level].name} level.`}</p></div>`;
}
const bestKey = () => `${save.mode}:${save.level}`;

async function startDemo() {
  const mine = demo = { at: 0, ready: false };
  setLoading("Next train approaching"); track.set(0);
  const famous = shuffle(TRAINS.filter(t => t.tier === 1), Math.random), looks = shuffle(Object.keys(DISGUISES).filter(d => d !== "torch"), Math.random);
  for (let i = 0; demo === mine; i++) {
    const train = famous[i % famous.length];
    try {
      const img = await loadPhoto(train, 0);
      if (demo !== mine) return;
      stage.show(preparePhoto(img), looks[i % looks.length]);
      Object.assign(mine, { ready: true, at: 0, train }); setLoading("");
      await new Promise(r => { mine.done = r; });
    } catch {
      if (demo !== mine) return;
      if (i > 3 && !mine.ready) return setLoading("The photos aren’t loading. Check your connection.");
    }
  }
}
const DEMO_SECONDS = 15;

/* ---------- Playing ---------- */

function start() {
  Sound.wake();
  const daily = save.mode === "daily";
  const today = daily && save.daily?.n === dailyNumber() ? save.daily : null;
  if (today && today.log.length >= MODES.daily.rounds) return showEnd(today);
  const levelId = daily ? "medium" : save.level, n = dailyNumber();
  demo?.done?.(); demo = null;
  G = {
    mode: save.mode, levelId, level: LEVELS[levelId], rounds: MODES[save.mode].rounds, daily: daily ? n : 0,
    rand: daily ? seeded(n * 7919 + 17) : Math.random,
    round: 0, score: 0, streak: 0, longest: 0, lives: LIVES, log: [], used: new Set(), queue: [], looks: [], drawn: 0,
    tickets: { half: true, clue: true, hold: true }, rankBefore: rankFor(save.points),
  };
  if (today) {                                    // reloaded half way through: replay the draw up to where you were
    today.log.forEach(() => { drawRound(G); G.drawn++; });
    Object.assign(G, { log: today.log, score: today.score, streak: today.streak, longest: today.longest, tickets: today.tickets });
  }
  setLevel(levelId); setView("play");
  fillQueue(G); nextRound();
}

// Decides everything about one round: which train, which photo, how it is hidden, and the choices.
function drawRound(game) {
  const train = pickTrain(game.level, game.used, game.rand, game.daily); game.used.add(train.id);
  if (!game.looks.length) game.looks = shuffle(Object.keys(DISGUISES), game.rand);
  const seedRand = game.daily ? seeded(Math.floor(game.rand() * 1e9)) : Math.random;
  const n = train.photos.length < 2 ? 0 : game.daily ? Math.floor(seedRand() * train.photos.length) : (save.lastPhoto[train.id] === 0 ? 1 : 0);
  return { train, n, look: game.looks.pop(), rand: seedRand, options: pickOptions(train, game.level, game.level.choices || 4, seedRand) };
}
// Keeps a few rounds ready so their photos load while you are still guessing.
function fillQueue(game) {
  while (game.queue.length < 3 && game.drawn < game.rounds) {
    const next = drawRound(game); game.drawn++;
    next.image = loadPhoto(next.train, next.n); next.image.catch(() => {});
    game.queue.push(next);
  }
}

async function nextRound() {
  const game = G; if (!game) return;
  const round = game.queue.shift();
  const shrinkage = game.mode === "last" ? Math.max(LAST_TRAIN_FLOOR, LAST_TRAIN_SHRINK ** game.log.length) : 1;
  Object.assign(game, { now: round, state: "loading", elapsed: 0, held: 0, holdLeft: 0, limit: game.level.seconds * shrinkage, beat: 0, clue: "", halved: false, shortlist: false });
  fillQueue(game);
  setLoading("Next train approaching"); track.set(0); track.hurry(false);
  renderPlay();

  let img;
  try { img = await round.image; }
  catch {
    if (G !== game || game.now !== round) return;
    game.misfires = (game.misfires || 0) + 1;
    if (game.misfires > 4) { game.state = "stuck"; setLoading(""); return renderStuck(); }
    if (game.daily) { round.image = loadPhoto(round.train, (round.n + 1) % round.train.photos.length); round.image.catch(() => {}); game.queue.unshift(round); }
    else { game.drawn--; fillQueue(game); }     // swap in a different train
    return nextRound();
  }
  if (G !== game || game.now !== round) return;
  game.misfires = 0;
  round.photo = preparePhoto(img);
  stage.show(round.photo, round.look, round.rand);
  stage.draw(game.level.clarity[0], 0);
  setLoading(""); game.state = "running";
  renderPlay();
  if (!game.level.choices) $("guess")?.focus({ preventScroll: true });
}

const worthNow = g => Math.round(mix(WORTH.most, WORTH.least, clamp01(g.elapsed / g.limit)) / 10) * 10;
const streakTimes = g => 1 + Math.min(g.streak, STREAK_CAP) * STREAK_STEP;
const times = n => "×" + String(Math.round(n * 100) / 100);

function renderMeters() {
  $("meters").innerHTML = `<span>Score <b>${fmt(G.score)}</b></span><span>Streak <b>${G.streak}</b> ${G.streak ? `<small>${times(streakTimes(G))}</small>` : ""}</span>`;
}
function renderFoot() {
  const on = G.state === "running", typed = !G.level.choices;
  const tickets = [["half", typed ? (G.shortlist ? "Four choices shown" : "Show me four") : "Halve the choices"], ["clue", "Give me a clue"], ["hold", "Hold the clock"]];
  const progress = G.rounds === Infinity
    ? `<div class="lives"><span>${G.log.length ? `${G.log.filter(l => l.mark !== "wrong").length} caught` : "Three misses allowed"}</span>${Array.from({ length: LIVES }, (_, i) => `<i class="${i < G.lives ? "" : "out"}"></i>`).join("")}<span class="sr">${G.lives} misses left</span></div>`
    : `<ol class="route" aria-label="Train ${Math.min(G.log.length + 1, G.rounds)} of ${G.rounds}">${Array.from({ length: G.rounds }, (_, i) =>
        `<li class="${G.log[i] ? "done " + G.log[i].mark : i === G.log.length ? "now" : ""}"></li>`).join("")}</ol>`;
  $("foot").innerHTML = `<div class="tickets">${tickets.map(([id, label]) =>
    `<button type="button" data-ticket="${id}" ${G.tickets[id] && on ? "" : "disabled"} ${G.tickets[id] ? 'style="text-decoration:none"' : ""}>${label}</button>`).join("")}</div>${progress}`;
}
function renderPlay() {
  renderMeters(); renderFoot();
  const look = DISGUISES[G.now.look], waiting = G.state !== "running", showChoices = G.level.choices || G.shortlist;
  const touchTip = G.now.look === "torch" && !canHover ? "Drag over the picture to point the lamp." : look.tip;
  const options = showChoices
    ? `<div class="options ${G.now.options.length > 4 ? "six" : ""}" id="options">${G.now.options.map((t, i) =>
        `<button type="button" data-answer="${t.id}" ${waiting ? "disabled" : ""}><kbd>${i + 1}</kbd><span>${esc(t.name)}</span></button>`).join("")}</div>`
    : `<div class="typing"><input id="guess" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" placeholder="Name, class number or nickname"
         role="combobox" aria-expanded="false" aria-controls="matches" aria-autocomplete="list" aria-label="Type the name of the train" ${waiting ? "disabled" : ""}><ul id="matches" role="listbox"></ul></div>`;
  $("side").innerHTML = `
    <p class="worth"><b id="worth">${fmt(worthNow(G))}</b><span id="worth-note">points if you’re right</span></p>
    <p class="tip"><b>${look.name}.</b> ${touchTip}</p>
    <p class="clue" id="clue" ${G.clue ? "" : "hidden"}>${G.clue}</p>
    ${options}`;
}
function renderStuck() {
  $("side").innerHTML = `<div class="result" style="display:grid;gap:14px"><h2>The photos aren’t loading</h2>
    <p>They come from Wikimedia Commons. Check your connection, or an ad blocker that may be stopping pictures from other sites.</p></div>
    <button type="button" class="go" id="retry">Try again</button>`;
}

function useTicket(id) {
  if (!G || G.state !== "running" || !G.tickets[id]) return;
  G.tickets[id] = false; Sound.wake();
  if (id === "hold") { G.holdLeft = HOLD_SECONDS; $("worth-note").textContent = "clock held"; }
  if (id === "clue") {
    G.clue = `From ${esc(G.now.train.country)}, first ran in ${G.now.train.year}.`.replace("From UK", "From the UK").replace("From United", "From the United").replace("From Soviet", "From the Soviet").replace("From Netherlands", "From the Netherlands").replace("Canada and United", "Canada and the United");
    $("clue").innerHTML = G.clue; $("clue").hidden = false; say(G.clue);
  }
  if (id === "half") {
    if (!G.level.choices) { G.shortlist = true; renderPlay(); }
    else {
      const wrong = shuffle(G.now.options.filter(t => t !== G.now.train), Math.random).slice(0, G.now.options.length / 2);
      for (const t of wrong) { const b = document.querySelector(`[data-answer="${t.id}"]`); b.disabled = true; b.classList.add("gone"); }
    }
  }
  renderFoot();
}

function answer(id) {
  if (!G || G.state !== "running") return;
  const g = G, train = g.now.train, right = id === train.id, share = clamp01(g.elapsed / g.limit), base = worthNow(g);
  g.state = "answered"; g.revealFrom = stage.clarity; g.revealAt = 0;
  const entry = { id: train.id, n: g.now.n, guess: id, mark: !right ? "wrong" : share < 0.5 ? "right" : "late", points: 0 };
  let sum = [], first = false;
  if (right) {
    const bonus = streakTimes(g);
    first = !save.seen[train.id] && !g.daily;     // daily scores must be comparable between players
    entry.points = Math.round(base * bonus * g.level.times / 10) * 10 + (first ? FIRST_SIGHTING : 0);
    sum = [`${fmt(base)} for the picture`, bonus > 1 && `${times(bonus)} streak`, g.level.times > 1 && `${times(g.level.times)} level`, first && `+${FIRST_SIGHTING} first sighting`].filter(Boolean);
    g.streak++; g.longest = Math.max(g.longest, g.streak);
    save.seen[train.id] = (save.seen[train.id] || 0) + 1;
    if (g.streak % 5 === 0) {                     // every fifth in a row wins back a used ticket
      const spent = Object.keys(g.tickets).filter(k => !g.tickets[k]);
      if (spent.length) { g.tickets[spent[Math.floor(Math.random() * spent.length)]] = true; g.refund = true; }
    }
    Sound.right(g.streak);
  } else { g.streak = 0; g.lives--; Sound.wrong(); }
  g.score += entry.points; save.points += entry.points; g.log.push(entry);
  save.recent = [train.id, ...save.recent.filter(x => x !== train.id)].slice(0, 45);
  save.lastPhoto[train.id] = g.now.n;
  if (g.daily) saveDaily(g);                      // saved as you go, so a reload carries on instead of starting over
  store();

  const over = g.log.length >= g.rounds || (g.mode === "last" && g.lives <= 0);
  const verdict = right ? (entry.mark === "right" ? "Right, and early" : "Right") : id ? `No, not the ${byId[id].name}` : "Too late, it’s gone";
  renderMeters(); renderFoot(); track.hurry(false);
  $("side").innerHTML = `<div class="result" style="display:grid;gap:13px">
      <p class="verdict ${entry.mark}">${esc(verdict)}</p>
      <h2>${esc(train.name)}</h2>
      ${right ? `<p class="sum"><b>+${fmt(entry.points)}</b> <span>${sum.join(", ")}</span></p>` : ""}
      ${g.refund ? "<p><strong>Five in a row.</strong> You get a used ticket back.</p>" : ""}
      ${detail(train)}
      <p class="credit">${credit(train.photos[g.now.n])}</p>
    </div>
    <button type="button" class="go" id="next">${over ? "See your result" : "Next train"}</button>`;
  g.refund = false; g.over = over;
  say(`${verdict}. It was the ${train.name}. ${right ? fmt(entry.points) + " points." : ""}`);
  setTimeout(() => $("next")?.focus({ preventScroll: true }), 350);  // long enough not to swallow the key that answered
}
const detail = t => `<dl class="facts"><dt>From</dt><dd>${esc(t.country)}</dd><dt>First ran</dt><dd>${t.year}</dd>${t.speed ? `<dt>Top speed</dt><dd>${esc(t.speed)}</dd>` : ""}</dl><p>${esc(t.fact)}</p>`;
const say = text => { $("say").textContent = text; };

/* ---------- The clock ---------- */

let before = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - before) / 1000); before = now;   // the cap pauses the game while the tab is hidden
  if (G?.state === "running") {
    const g = G;
    if (g.holdLeft > 0) { g.holdLeft -= dt; g.held += dt; if (g.holdLeft <= 0) $("worth-note").textContent = "points if you’re right"; }
    else g.elapsed += dt;
    const t = g.elapsed / g.limit, seen = clamp01((g.elapsed + g.held) / g.limit), left = g.limit - g.elapsed;
    stage.draw(mix(g.level.clarity[0], g.level.clarity[1], Math.pow(seen, 1.15)), now);
    track.set(t); track.hurry(left < 5);
    const worth = fmt(worthNow(g)); if ($("worth").textContent !== worth) $("worth").textContent = worth;
    if (left < 5 && g.holdLeft <= 0 && (g.beat -= dt) <= 0) { Sound.joint(); g.beat = left > 2 ? 0.8 : 0.45; }
    if (t >= 1) answer(null);
  } else if (G?.state === "answered" && stage.clarity < 1) {
    G.revealAt += dt / 0.55;
    stage.draw(G.revealAt >= 1 ? 1 : mix(G.revealFrom, 1, 1 - (1 - G.revealAt) ** 2), now);
  } else if (view === "home" && demo?.ready) {
    demo.at += dt; const t = demo.at / DEMO_SECONDS;
    if (t < 0.8) stage.draw(Math.pow(t / 0.8, 1.2) * 0.98, now); else if (stage.clarity < 1) stage.draw(1);
    track.set(t);
    if (t >= 1) { demo.at = 0; demo.done?.(); demo.ready = false; }
  }
}

/* ---------- Results ---------- */

function saveDaily(g) {
  const last = save.daily;
  if (last?.n !== g.daily) save.dailyRun = last?.n === g.daily - 1 ? save.dailyRun + 1 : 1;
  save.daily = { n: g.daily, score: g.score, log: g.log, mode: "daily", levelId: "medium", longest: g.longest, streak: g.streak, tickets: g.tickets };
}
function finish() {
  const g = G; G = null;
  const result = { mode: g.mode, levelId: g.levelId, log: g.log, longest: g.longest, n: g.daily, news: [] };
  if (g.rounds !== Infinity && g.log.every(l => l.mark !== "wrong")) {
    g.score += FULL_HOUSE; save.points += FULL_HOUSE; result.news.push(`Every train named: ${fmt(FULL_HOUSE)} bonus points.`);
  }
  result.score = g.score;
  if (g.daily) save.daily = { ...save.daily, score: g.score };
  else {
    const key = `${g.mode}:${g.levelId}`, old = save.best[key] || 0;
    if (g.score > old) { save.best[key] = g.score; if (old) result.news.push(`A new best, up from ${fmt(old)}.`); }
    else result.news.push(`Your best is ${fmt(old)}.`);
  }
  if (rankFor(save.points) > g.rankBefore) result.news.push(`Promoted to ${RANKS[rankFor(save.points)][1]}.`);
  store(); Sound.arrive(); showEnd(result);
}
function showEnd(r) {
  demo?.done?.(); demo = null; G = null;
  setLevel(r.levelId); setView("end");
  const got = r.log.filter(l => l.mark !== "wrong").length, daily = r.mode === "daily";
  $("end").innerHTML = `<div class="band"><div class="wrap final">
    <div><h2>${daily ? `Daily number ${r.n}` : `${MODES[r.mode].name}, ${LEVELS[r.levelId].name}`}</h2>
      <p class="total">${fmt(r.score)}</p>
      <p>You named ${got} of ${r.log.length}${r.longest > 2 ? `, with ${r.longest} in a row` : ""}.</p>
      ${(r.news || []).map(n => `<p class="news">${n}</p>`).join("")}
      ${daily && save.dailyRun > 1 ? `<p class="news">${save.dailyRun} days in a row.</p>` : ""}
      <div class="actions">${daily ? "" : `<button type="button" class="go" id="again">Play again</button>`}
        <button type="button" class="go ${daily ? "" : "second"}" id="share">Copy result</button>
        <button type="button" class="go second" id="to-home">${daily ? "Play something else" : "Change game or level"}</button></div></div>
    <ol class="log">${r.log.map(l => `<li><i class="${l.mark}"></i><button type="button" data-card="${l.id}" data-n="${l.n}">${esc(byId[l.id]?.name)}</button><b>${l.points ? "+" + fmt(l.points) : "0"}</b>
      ${l.mark === "wrong" ? `<small>${l.guess ? `You said ${esc(byId[l.guess]?.name)}` : "Ran out of time"}</small>` : l.mark === "late" ? "<small>Named in the second half</small>" : ""}</li>`).join("")}</ol>
  </div></div><div class="wrap foot"></div>`;
  $("share").onclick = () => share(r);
  $("again")?.addEventListener("click", start);
  $("to-home").onclick = home;
  say(`Finished with ${fmt(r.score)} points. You named ${got} of ${r.log.length}.`);
}
async function share(r) {
  const marks = r.log.map(l => ({ right: "🟩", late: "🟨", wrong: "🟥" })[l.mark]).join("");
  const title = r.mode === "daily" ? `Daily ${r.n}` : `${MODES[r.mode].name}, ${LEVELS[r.levelId].name}`;
  const text = `What just passed? ${title}\n${marks}\n${fmt(r.score)} points${location.protocol.startsWith("http") ? "\n" + location.origin + location.pathname : ""}`;
  const button = $("share");
  try { await navigator.clipboard.writeText(text); button.textContent = "Copied"; }
  catch {
    const area = Object.assign(document.createElement("textarea"), { value: text }); document.body.append(area); area.select();
    button.textContent = document.execCommand("copy") ? "Copied" : "Copying is blocked here"; area.remove();
  }
  setTimeout(() => { if (button.isConnected) button.textContent = "Copy result"; }, 1800);
}

/* ---------- Logbook ---------- */

function showBook() {
  demo?.done?.(); demo = null; G = null;
  setView("book");
  const regions = [...new Set(TRAINS.map(t => t.region))].sort((a, b) => TRAINS.filter(t => t.region === b).length - TRAINS.filter(t => t.region === a).length);
  $("book").innerHTML = `<div class="wrap sheet"><h2>Logbook</h2>
    <p>${spotted() ? `${spotted()} of ${TRAINS.length} spotted. Pick an underlined train to see it again.` : "Nothing spotted yet. Name a train in any game and it gets underlined here."}</p>
    <div class="lists">${regions.map(r => { const list = TRAINS.filter(t => t.region === r).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
      return `<section><h3>${r}<span>${list.filter(t => save.seen[t.id]).length}/${list.length}</span></h3><ul>${list.map(t =>
        `<li>${save.seen[t.id] ? `<button type="button" data-card="${t.id}">${esc(t.name)}</button>` : `<span>${esc(t.name)}</span>`}</li>`).join("")}</ul></section>`; }).join("")}</div>
    <p class="erase"><button type="button" class="quiet" id="erase">Erase my progress</button></p></div>`;
  let sure = false;
  $("erase").onclick = e => {
    if (!sure) { sure = true; e.target.textContent = "Press again to erase everything"; return; }
    Object.assign(save, { points: 0, seen: {}, best: {}, recent: [], lastPhoto: {}, daily: null, dailyRun: 0 }); store(); showBook();
  };
}
function showCard(id, n) {
  const t = byId[id], k = n ?? save.lastPhoto[id] ?? 0, p = t.photos[k] ?? t.photos[0], count = save.seen[id];
  $("card").innerHTML = `<img src="${esc(photoUrls(t, t.photos[k] ? k : 0)[0])}" alt="${esc(t.name)}"><div class="result"><h2>${esc(t.name)}</h2>${detail(t)}
    ${count ? `<p>You have spotted it ${count === 1 ? "once" : count === 2 ? "twice" : count + " times"}.</p>` : ""}<p class="credit">${credit(p)}</p>
    <button type="button" class="go" id="close-card">Close</button></div>`;
  $("card").showModal();
}

/* ---------- Typing the answer (Driver level) ---------- */

let matches = [], chosen = 0;
const searchText = Object.fromEntries(TRAINS.map(t => [t.id, plain(`${t.name} ${t.aka}`)]));
function search(text) {
  const words = plain(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return TRAINS.map(t => {
    const hay = searchText[t.id];
    if (!words.every(w => hay.includes(w))) return null;
    return { t, s: words.reduce((s, w) => s + (new RegExp("(^|[^a-z0-9])" + w.replace(/[^a-z0-9]/g, "\\$&")).test(hay) ? 2 : 0), 0) + (plain(t.name).startsWith(words[0]) ? 1 : 0) };
  }).filter(Boolean).sort((a, b) => b.s - a.s || a.t.name.localeCompare(b.t.name)).slice(0, 6).map(m => m.t);
}
function renderMatches() {
  $("matches").innerHTML = matches.map((t, i) => `<li role="option" id="m${i}" data-answer="${t.id}" aria-selected="${i === chosen}">${esc(t.name)}</li>`).join("");
  $("guess").setAttribute("aria-expanded", String(!!matches.length));
  $("guess").setAttribute("aria-activedescendant", matches.length ? "m" + chosen : "");
}

/* ---------- Input ---------- */

document.addEventListener("click", e => {
  const el = e.target.closest("button,[data-answer]"); if (!el || el.disabled) return;
  const { pick, answer: guess, ticket, card, n } = el.dataset;
  if (pick) {
    const [what, id] = pick.split(":"); save[what] = id; store();
    setLevel(save.mode === "daily" ? "medium" : save.level); renderHome();
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.body).getPropertyValue("--paint").trim();
  } else if (guess) answer(guess);
  else if (ticket) useTicket(ticket);
  else if (card) showCard(card, n === undefined ? undefined : +n);
  else if (el.id === "start") start();
  else if (el.id === "next") G?.over ? finish() : nextRound();
  else if (el.id === "retry") { G.misfires = 0; G.queue = [G.now, ...G.queue]; for (const q of G.queue) { q.image = loadPhoto(q.train, q.n); q.image.catch(() => {}); } nextRound(); }
  else if (el.id === "close-card") $("card").close();
});
$("card").addEventListener("click", e => { if (e.target === $("card")) $("card").close(); });
$("home-link").onclick = $("leave").onclick = home;
$("book-link").onclick = () => view === "book" ? home() : showBook();
$("mute").onclick = () => { save.muted = Sound.muted = !save.muted; store(); showMute(); Sound.wake(); Sound.right(); };
const showMute = () => { $("mute").textContent = save.muted ? "Sound off" : "Sound on"; $("mute").setAttribute("aria-pressed", String(save.muted)); };

document.addEventListener("input", e => { if (e.target.id === "guess") { matches = search(e.target.value); chosen = 0; renderMatches(); } });
document.addEventListener("keydown", e => {
  if (e.ctrlKey || e.metaKey || e.altKey || $("card").open) return;
  if (e.target.id === "guess") {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (matches.length) { chosen = (chosen + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length; renderMatches(); } }
    else if (e.key === "Enter" && matches[chosen]) { e.preventDefault(); answer(matches[chosen].id); }
    return;
  }
  if (e.target.getAttribute?.("role") === "radio" && e.key.startsWith("Arrow")) {   // arrows move within a group of choices
    const group = [...e.target.parentElement.children].filter(b => !b.disabled), step = /Down|Right/.test(e.key) ? 1 : -1;
    e.preventDefault(); const to = group[(group.indexOf(e.target) + step + group.length) % group.length]; to.focus(); to.click(); return;
  }
  if (view === "play" && G?.state === "running" && /^[1-6]$/.test(e.key)) {
    const b = document.querySelectorAll("#options button")[e.key - 1]; if (b && !b.disabled) answer(b.dataset.answer);
  }
});

Sound.muted = save.muted; showMute();
home();
requestAnimationFrame(t => { before = t; frame(t); });
