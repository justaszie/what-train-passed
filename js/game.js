/* ---------- Tuning: change the numbers here to change how the game feels ----------
   All wording lives in js/lang, one file per language. */

const LEVELS = {
  // seconds   time to answer            clarity   how clear the photo is at the start and at the end
  // choices   0 means type the name     tiers     how often famous / known / hard trains come up
  // decoys    how many wrong answers are lookalikes
  easy:   { seconds: 25, choices: 4, decoys: 1, clarity: [0.16, 0.92], times: 1,   tiers: [1, 0.22, 0] },
  medium: { seconds: 20, choices: 4, decoys: 2, clarity: [0.08, 0.8],  times: 1.5, tiers: [0.7, 1, 0.12] },
  hard:   { seconds: 16, choices: 6, decoys: 5, clarity: [0.02, 0.68], times: 2,   tiers: [0.35, 0.9, 1] },
  expert: { seconds: 32, choices: 0, decoys: 3, clarity: [0, 0.8],     times: 3,   tiers: [0.5, 1, 1] },
};
const MODES = { ten: { rounds: 10 }, last: { rounds: Infinity }, daily: { rounds: 8 } };
const WORTH = { most: 1000, least: 200 };        // points for the picture, before multipliers
const FIRST_SIGHTING = 250, FULL_HOUSE = 2000, STREAK_STEP = 0.1, STREAK_CAP = 10;
const LAST_TRAIN_SHRINK = 0.96, LAST_TRAIN_FLOOR = 0.4, LIVES = 3, HOLD_SECONDS = 6;
const DAILY_ONE = Date.UTC(2026, 11, 29);        // the date of daily game number 1
const RANKS = [0, 5000, 15000, 35000, 70000, 120000, 200000, 350000];   // points needed; the names are in js/lang

/* ---------- Helpers ---------- */

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = n => Math.round(n).toLocaleString(lang.locale);
const times = n => "×" + n.toLocaleString(lang.locale, { maximumFractionDigits: 2 });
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
const save = Object.assign({ points: 0, seen: {}, best: {}, recent: [], lastPhoto: {}, daily: null, dailyRun: 0, level: "easy", mode: "ten", muted: false, lang: null },
  (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })());
if (!LEVELS[save.level]) save.level = "easy";
if (!MODES[save.mode]) save.mode = "ten";
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* private window: play on without saving */ } };
const spotted = () => TRAINS.filter(t => save.seen[t.id]).length;
const rankFor = points => RANKS.findLastIndex(need => points >= need);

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
const credit = p => `${lang.photoBy} ${esc(p[2])}, ${p[4] ? `<a href="${esc(p[4])}" target="_blank" rel="noopener">${esc(p[3])}</a>` : esc(p[3])}, <a href="${esc(photoPage(p))}" target="_blank" rel="noopener">${lang.onCommons}</a>`;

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
  $("book-count").textContent = spotted() ? `${spotted()}/${TRAINS.length}` : "";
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
  const mode = lang.modes[save.mode], daily = save.mode === "daily", today = daily && save.daily?.n === dailyNumber() ? save.daily : null;
  const focused = document.activeElement?.dataset?.pick;
  $("side").innerHTML = `
    <div class="modes" role="radiogroup" aria-label="${lang.game}">${Object.keys(MODES).map(id =>
      `<button type="button" role="radio" data-pick="mode:${id}" aria-checked="${id === save.mode}">${lang.modes[id].name}</button>`).join("")}</div>
    <p class="about">${mode.about}</p>
    <div class="levels" role="radiogroup" aria-label="${lang.level}">${Object.entries(LEVELS).map(([id, l]) =>
      `<button type="button" role="radio" data-pick="level:${id}" aria-checked="${id === (daily ? "medium" : save.level)}" ${daily ? "disabled" : ""}><strong>${lang.levels[id].name}</strong><small>${lang.levels[id].note(l.seconds, times(l.times))}</small></button>`).join("")}</div>
    <button type="button" class="go" id="start">${!today ? mode.start : today.log.length < MODES.daily.rounds ? mode.resume : mode.done}</button>`;
  if (focused) document.querySelector(`[data-pick="${focused}"]`)?.focus();

  const r = rankFor(save.points), next = RANKS[r + 1], from = RANKS[r];
  const best = save.best[bestKey()];
  $("foot").innerHTML = `
    <div class="stat"><h2>${lang.ranks[r]}</h2><div class="gauge"><i style="width:${next ? 100 * (save.points - from) / (next - from) : 100}%"></i></div>
      <p>${next ? lang.toNextRank(fmt(next - save.points), lang.ranks[r + 1]) : lang.topRank(fmt(save.points))}</p></div>
    <div class="stat"><h2>${lang.spotted(spotted(), TRAINS.length)}</h2><div class="gauge"><i style="width:${100 * spotted() / TRAINS.length}%"></i></div>
      <p>${lang.spottedNote}</p></div>
    <div class="stat"><h2>${daily ? (save.dailyRun > 1 && save.daily?.n >= dailyNumber() - 1 ? lang.daysRunning(save.dailyRun) : lang.dailyNumber(dailyNumber()))
      : best ? lang.bestScore(fmt(best)) : lang.noBest}</h2>
      <p>${daily ? lang.dailyNote : lang.bestFor(mode.name, lang.levels[save.level].name)}</p></div>`;
}
const bestKey = () => `${save.mode}:${save.level}`;

async function startDemo() {
  const mine = demo = { at: 0, ready: false };
  setLoading(lang.loading); track.set(0);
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
      if (i > 3 && !mine.ready) return setLoading(lang.notLoading);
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
  setLoading(lang.loading); track.set(0); track.hurry(false);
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

function renderMeters() {
  $("meters").innerHTML = `<span>${lang.score} <b>${fmt(G.score)}</b></span><span>${lang.streak} <b>${G.streak}</b> ${G.streak ? `<small>${times(streakTimes(G))}</small>` : ""}</span>`;
}
function renderFoot() {
  const on = G.state === "running", typed = !G.level.choices;
  const tickets = [["half", typed ? (G.shortlist ? lang.fourShown : lang.showFour) : lang.half], ["clue", lang.clueTicket], ["hold", lang.holdTicket]];
  const progress = G.rounds === Infinity
    ? `<div class="lives"><span>${G.log.length ? lang.caught(G.log.filter(l => l.mark !== "wrong").length) : lang.threeMisses}</span>${Array.from({ length: LIVES }, (_, i) => `<i class="${i < G.lives ? "" : "out"}"></i>`).join("")}<span class="sr">${lang.missesLeft(G.lives)}</span></div>`
    : `<ol class="route" aria-label="${lang.progress(Math.min(G.log.length + 1, G.rounds), G.rounds)}">${Array.from({ length: G.rounds }, (_, i) =>
        `<li class="${G.log[i] ? "done " + G.log[i].mark : i === G.log.length ? "now" : ""}"></li>`).join("")}</ol>`;
  $("foot").innerHTML = `<div class="tickets">${tickets.map(([id, label]) =>
    `<button type="button" data-ticket="${id}" ${G.tickets[id] && on ? "" : "disabled"} ${G.tickets[id] ? 'style="text-decoration:none"' : ""}>${label}</button>`).join("")}</div>${progress}`;
}
function renderPlay() {
  renderMeters(); renderFoot();
  const look = lang.disguises[G.now.look], waiting = G.state !== "running", showChoices = G.level.choices || G.shortlist;
  const tip = (!canHover && look.touch) || look.tip;
  const options = showChoices
    ? `<div class="options ${G.now.options.length > 4 ? "six" : ""}" id="options">${G.now.options.map((t, i) =>
        `<button type="button" data-answer="${t.id}" ${waiting ? "disabled" : ""}><kbd>${i + 1}</kbd><span>${esc(nameOf(t))}</span></button>`).join("")}</div>`
    : `<div class="typing"><input id="guess" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" placeholder="${lang.typeHere}"
         role="combobox" aria-expanded="false" aria-controls="matches" aria-autocomplete="list" aria-label="${lang.typeLabel}" ${waiting ? "disabled" : ""}><ul id="matches" role="listbox"></ul></div>`;
  $("side").innerHTML = `
    <p class="worth"><b id="worth">${fmt(worthNow(G))}</b><span id="worth-note">${lang.worth}</span></p>
    <p class="tip"><b>${look.name}.</b> ${tip}</p>
    <p class="clue" id="clue" ${G.clue ? "" : "hidden"}>${G.clue}</p>
    ${options}`;
}
function renderStuck() {
  $("side").innerHTML = `<div class="result" style="display:grid;gap:14px"><h2>${lang.stuckTitle}</h2>
    <p>${lang.stuckText}</p></div>
    <button type="button" class="go" id="retry">${lang.retry}</button>`;
}

function useTicket(id) {
  if (!G || G.state !== "running" || !G.tickets[id]) return;
  G.tickets[id] = false; Sound.wake();
  if (id === "hold") { G.holdLeft = HOLD_SECONDS; $("worth-note").textContent = lang.held; }
  if (id === "clue") {
    G.clue = esc(lang.clue(placeOf(G.now.train.country), G.now.train.year));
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
    sum = [lang.sumPicture(fmt(base)), bonus > 1 && lang.sumStreak(times(bonus)), g.level.times > 1 && lang.sumLevel(times(g.level.times)), first && lang.sumFirst(FIRST_SIGHTING)].filter(Boolean);
    g.streak++; g.longest = Math.max(g.longest, g.streak);
    save.seen[train.id] = (save.seen[train.id] || 0) + 1;
    if (g.streak % 5 === 0) {                     // every fifth in a row wins back a used ticket
      const spent = Object.keys(g.tickets).filter(k => !g.tickets[k]);
      if (spent.length) { g.tickets[spent[Math.floor(Math.random() * spent.length)]] = true; g.refund = true; }
    }
    Sound.right(g.streak);
  } else { g.streak = 0; g.lives--; Sound.wrong(); }
  g.score += entry.points; save.points += entry.points; g.log.push(entry);
  save.recent = [train.id, ...save.recent.filter(x => x !== train.id)].slice(0, 120);
  save.lastPhoto[train.id] = g.now.n;
  if (g.daily) saveDaily(g);                      // saved as you go, so a reload carries on instead of starting over
  store();

  const over = g.log.length >= g.rounds || (g.mode === "last" && g.lives <= 0);
  const verdict = right ? (entry.mark === "right" ? lang.early : lang.right) : id ? lang.wrong(nameOf(byId[id])) : lang.late;
  renderMeters(); renderFoot(); track.hurry(false);
  $("side").innerHTML = `<div class="result" style="display:grid;gap:13px">
      <p class="verdict ${entry.mark}">${esc(verdict)}</p>
      <h2>${esc(nameOf(train))}</h2>
      ${right ? `<p class="sum"><b>+${fmt(entry.points)}</b> <span>${sum.join(", ")}</span></p>` : ""}
      ${g.refund ? `<p>${lang.ticketBack}</p>` : ""}
      ${detail(train)}
      <p class="credit">${credit(train.photos[g.now.n])}</p>
    </div>
    <button type="button" class="go" id="next">${over ? lang.seeResult : lang.next}</button>`;
  g.refund = false; g.over = over;
  say(lang.announce(verdict, nameOf(train), right && fmt(entry.points)));
  setTimeout(() => $("next")?.focus({ preventScroll: true }), 350);  // long enough not to swallow the key that answered
}
const detail = t => `<dl class="facts"><dt>${lang.from}</dt><dd>${esc(placeOf(t.country))}</dd><dt>${lang.firstRan}</dt><dd>${t.year}</dd>${t.speed ? `<dt>${lang.topSpeed}</dt><dd>${esc(speedOf(t))}</dd>` : ""}</dl><p>${esc(factOf(t))}</p>`;
const say = text => { $("say").textContent = text; };

/* ---------- The clock ---------- */

let before = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - before) / 1000); before = now;   // the cap pauses the game while the tab is hidden
  if (G?.state === "running") {
    const g = G;
    if (g.holdLeft > 0) { g.holdLeft -= dt; g.held += dt; if (g.holdLeft <= 0) $("worth-note").textContent = lang.worth; }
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
  const result = { mode: g.mode, levelId: g.levelId, log: g.log, longest: g.longest, n: g.daily, news: [] };   // news: which line of text, and its number
  if (g.rounds !== Infinity && g.log.every(l => l.mark !== "wrong")) {
    g.score += FULL_HOUSE; save.points += FULL_HOUSE; result.news.push(["fullHouse", FULL_HOUSE]);
  }
  result.score = g.score;
  if (g.daily) save.daily = { ...save.daily, score: g.score };
  else {
    const key = `${g.mode}:${g.levelId}`, old = save.best[key] || 0;
    if (g.score > old) { save.best[key] = g.score; if (old) result.news.push(["newBest", old]); }
    else result.news.push(["yourBest", old]);
  }
  if (rankFor(save.points) > g.rankBefore) result.news.push(["promoted", rankFor(save.points)]);
  store(); Sound.arrive(); showEnd(result);
}
let shown = null;                                 // the result on screen, kept so it can be redrawn in another language
function showEnd(r) {
  shown = r;
  demo?.done?.(); demo = null; G = null;
  setLevel(r.levelId); setView("end");
  const got = r.log.filter(l => l.mark !== "wrong").length, daily = r.mode === "daily";
  $("end").innerHTML = `<div class="band"><div class="wrap final">
    <div><h2>${daily ? lang.dailyNumber(r.n) : `${lang.modes[r.mode].name}, ${lang.levels[r.levelId].name}`}</h2>
      <p class="total">${fmt(r.score)}</p>
      <p>${lang.named(got, r.log.length, r.longest > 2 && r.longest)}</p>
      ${(r.news || []).map(([key, n]) => `<p class="news">${lang[key](key === "promoted" ? lang.ranks[n] : fmt(n))}</p>`).join("")}
      ${daily && save.dailyRun > 1 ? `<p class="news">${lang.daysRunning(save.dailyRun)}</p>` : ""}
      <div class="actions">${daily ? "" : `<button type="button" class="go" id="again">${lang.again}</button>`}
        <button type="button" class="go ${daily ? "" : "second"}" id="share">${lang.copy}</button>
        <button type="button" class="go second" id="to-home">${daily ? lang.playOther : lang.changeGame}</button></div></div>
    <ol class="log">${r.log.map(l => `<li><i class="${l.mark}"></i><button type="button" data-card="${l.id}" data-n="${l.n}">${esc(nameOf(byId[l.id]))}</button><b>${l.points ? "+" + fmt(l.points) : "0"}</b>
      ${l.mark === "wrong" ? `<small>${l.guess ? esc(lang.youSaid(nameOf(byId[l.guess]))) : lang.outOfTime}</small>` : l.mark === "late" ? `<small>${lang.secondHalf}</small>` : ""}</li>`).join("")}</ol>
  </div></div><div class="wrap foot"></div>`;
  $("share").onclick = () => share(r);
  $("again")?.addEventListener("click", start);
  $("to-home").onclick = home;
  say(`${lang.points(fmt(r.score))}. ${lang.named(got, r.log.length)}`);
}
async function share(r) {
  const marks = r.log.map(l => ({ right: "🟩", late: "🟨", wrong: "🟥" })[l.mark]).join("");
  const title = r.mode === "daily" ? lang.dailyNumber(r.n) : `${lang.modes[r.mode].name}, ${lang.levels[r.levelId].name}`;
  const text = `${lang.title} ${title}\n${marks}\n${lang.points(fmt(r.score))}${location.protocol.startsWith("http") ? "\n" + location.origin + location.pathname : ""}`;
  const button = $("share");
  try { await navigator.clipboard.writeText(text); button.textContent = lang.copied; }
  catch {
    const area = Object.assign(document.createElement("textarea"), { value: text }); document.body.append(area); area.select();
    button.textContent = document.execCommand("copy") ? lang.copied : lang.copyBlocked; area.remove();
  }
  setTimeout(() => { if (button.isConnected) button.textContent = lang.copy; }, 1800);
}

/* ---------- Logbook ---------- */

function showBook() {
  demo?.done?.(); demo = null; G = null;
  setView("book");
  const regions = [...new Set(TRAINS.map(t => t.region))].sort((a, b) => TRAINS.filter(t => t.region === b).length - TRAINS.filter(t => t.region === a).length);
  $("book").innerHTML = `<div class="wrap sheet"><h2>${lang.logbook}</h2>
    <p>${spotted() ? lang.bookStatus(spotted(), TRAINS.length) : lang.bookEmpty}</p>
    <div class="lists">${regions.map(r => { const list = TRAINS.filter(t => t.region === r).sort((a, b) => nameOf(a).localeCompare(nameOf(b), lang.locale, { numeric: true }));
      return `<section><h3>${placeOf(r)}<span>${list.filter(t => save.seen[t.id]).length}/${list.length}</span></h3><ul>${list.map(t =>
        `<li>${save.seen[t.id] ? `<button type="button" data-card="${t.id}">${esc(nameOf(t))}</button>` : `<span>${esc(nameOf(t))}</span>`}</li>`).join("")}</ul></section>`; }).join("")}</div>
    <p class="erase"><button type="button" class="quiet" id="erase">${lang.erase}</button></p></div>`;
  let sure = false;
  $("erase").onclick = e => {
    if (!sure) { sure = true; e.target.textContent = lang.eraseSure; return; }
    Object.assign(save, { points: 0, seen: {}, best: {}, recent: [], lastPhoto: {}, daily: null, dailyRun: 0 }); store(); showBook();
  };
}
function showCard(id, n) {
  const t = byId[id], k = n ?? save.lastPhoto[id] ?? 0, p = t.photos[k] ?? t.photos[0], count = save.seen[id];
  $("card").innerHTML = `<img src="${esc(photoUrls(t, t.photos[k] ? k : 0)[0])}" alt="${esc(nameOf(t))}"><div class="result"><h2>${esc(nameOf(t))}</h2>${detail(t)}
    ${count ? `<p>${lang.timesSpotted(count)}</p>` : ""}<p class="credit">${credit(p)}</p>
    <button type="button" class="go" id="close-card">${lang.close}</button></div>`;
  $("card").showModal();
}

/* ---------- Typing the answer (Driver level) ---------- */

let matches = [], chosen = 0;
// Names from every language count, so "canard" and "duck" both find the Talgo 350.
const searchText = Object.fromEntries(TRAINS.map(t => [t.id, plain([t.name, t.aka, ...Object.values(LANGUAGES).flatMap(l => [l.trains?.[t.id]?.name, l.trains?.[t.id]?.aka])].filter(Boolean).join(" "))]));
function search(text) {
  const words = plain(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return TRAINS.map(t => {
    const hay = searchText[t.id];
    if (!words.every(w => hay.includes(w))) return null;
    return { t, s: words.reduce((s, w) => s + (new RegExp("(^|[^a-z0-9])" + w.replace(/[^a-z0-9]/g, "\\$&")).test(hay) ? 2 : 0), 0) + (plain(nameOf(t)).startsWith(words[0]) ? 1 : 0) };
  }).filter(Boolean).sort((a, b) => b.s - a.s || nameOf(a.t).localeCompare(nameOf(b.t), lang.locale, { numeric: true })).slice(0, 6).map(m => m.t);
}
function renderMatches() {
  $("matches").innerHTML = matches.map((t, i) => `<li role="option" id="m${i}" data-answer="${t.id}" aria-selected="${i === chosen}">${esc(nameOf(t))}</li>`).join("");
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
const showMute = () => { $("mute").textContent = save.muted ? lang.soundOff : lang.soundOn; $("mute").setAttribute("aria-pressed", String(save.muted)); };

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

function setLanguage(id) {
  Lang.use(id); showMute();
  if (!$("loading").classList.contains("off")) setLoading(lang.loading);
  if (view === "home") renderHome();
  else if (view === "book") showBook();
  else if (view === "end") showEnd(shown);
}
$("language").innerHTML = Object.entries(LANGUAGES).map(([id, l]) => `<option value="${id}" lang="${id}">${l.name}</option>`).join("");
$("language").onchange = e => { save.lang = e.target.value; store(); setLanguage(save.lang); };

Sound.muted = save.muted;
Lang.use(Lang.guess(save.lang)); $("language").value = lang.id; showMute();
home();
requestAnimationFrame(t => { before = t; frame(t); });
