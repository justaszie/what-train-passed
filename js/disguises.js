// Ways of hiding a photo. Each one draws it at a clarity from 0 (hopeless) to 1 (fully clear).
//
// Everything is plain 2D canvas plus one CSS blur. The photos come from another site, so the
// canvas counts as "tainted": it can be drawn to but not read back, and nothing here reads it.

const PHOTO_W = 1200, PHOTO_H = 800;
const mix = (a, b, t) => a + (b - a) * t;
const clamp01 = t => Math.min(1, Math.max(0, t));

function newCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}
function shrink(from, w, h) {
  const c = newCanvas(w, h), x = c.getContext("2d");
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high";
  x.drawImage(from, 0, 0, c.width, c.height);
  return c;
}

// Crops a loaded <img> to 3:2 and builds the shrunken copies the disguises need.
function preparePhoto(img) {
  const full = newCanvas(PHOTO_W, PHOTO_H), x = full.getContext("2d");
  const scale = Math.max(PHOTO_W / img.naturalWidth, PHOTO_H / img.naturalHeight);
  const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
  x.imageSmoothingQuality = "high";
  x.drawImage(img, (PHOTO_W - w) / 2, (PHOTO_H - h) / 2, w, h);

  const halves = [full];                       // for pixels: halved both ways
  while (halves.at(-1).width > 10) halves.push(shrink(halves.at(-1), halves.at(-1).width / 2, halves.at(-1).height / 2));
  const smears = [shrink(full, PHOTO_W / 2, 200)];  // for speed: halved sideways only
  while (smears.at(-1).width > 3) smears.push(shrink(smears.at(-1), smears.at(-1).width / 2, 200));
  return { full, halves, smears };
}

const DISGUISES = {
  fog: {
    name: "Fog", tip: "It lifts as the train gets closer.",
    draw(s, c) {
      s.x.drawImage(s.photo.full, 0, 0, s.w, s.h);
      const px = s.canvas.clientWidth * 0.085 * Math.pow(1 - c, 1.6);
      s.canvas.style.filter = px > 0.3 ? `blur(${px.toFixed(1)}px)` : "";
      s.canvas.style.transform = px > 0.3 ? `scale(${(1 + px * 3.2 / s.canvas.clientWidth).toFixed(3)})` : "";
    },
  },

  pixels: {
    name: "Bad signal", tip: "The picture sharpens in steps.",
    draw(s, c) {
      const steps = [9, 12, 15, 19, 24, 31, 40, 52, 70, 100, 160];
      if (c >= 0.995) return s.x.drawImage(s.photo.full, 0, 0, s.w, s.h);
      const n = steps[Math.min(steps.length - 1, Math.floor(c * steps.length))];
      const source = s.photo.halves.findLast(h => h.width >= n) ?? s.photo.full;
      const tiny = shrink(source, n, n * 2 / 3);
      s.x.imageSmoothingEnabled = false;
      s.x.drawImage(tiny, 0, 0, s.w, s.h);
      s.x.imageSmoothingEnabled = true;
    },
  },

  speed: {
    name: "Full speed", tip: "It is slowing down.",
    draw(s, c) {
      const levels = s.photo.smears, last = levels.length - 1;
      const at = mix(last, 0, Math.pow(c, 1.35)), far = Math.min(last, Math.ceil(at)), near = Math.floor(at);
      s.x.drawImage(levels[far], 0, 0, s.w, s.h);
      s.x.globalAlpha = 1 - (at - near);
      s.x.drawImage(levels[near], 0, 0, s.w, s.h);
      if (c > 0.85) { s.x.globalAlpha = (c - 0.85) / 0.15; s.x.drawImage(s.photo.full, 0, 0, s.w, s.h); }
      s.x.globalAlpha = 1;
    },
  },

  torch: {
    name: "Night", tip: "Move over the picture to point the lamp.",
    draw(s, c, time) {
      s.x.drawImage(s.photo.full, 0, 0, s.w, s.h);
      if (c >= 0.995) return;
      if (!s.pointer) {                         // nobody is steering, so the lamp wanders
        s.lampX = 0.5 + 0.34 * Math.sin(time / 1700); s.lampY = 0.55 + 0.2 * Math.sin(time / 1100);
      } else {
        s.lampX = mix(s.lampX, s.pointer.x, 0.35); s.lampY = mix(s.lampY, s.pointer.y, 0.35);
      }
      const night = s.night ??= newCanvas(s.w, s.h);
      if (night.width !== s.w || night.height !== s.h) { night.width = s.w; night.height = s.h; }
      const n = night.getContext("2d"), r = s.w * (0.075 + 0.2 * c + 1.4 * Math.max(0, c - 0.9) * 10);
      n.globalCompositeOperation = "source-over"; n.clearRect(0, 0, s.w, s.h);
      n.fillStyle = "rgb(5 8 18 / .985)"; n.fillRect(0, 0, s.w, s.h);
      n.globalCompositeOperation = "destination-out";
      const cx = s.lampX * s.w, cy = s.lampY * s.h, beam = n.createRadialGradient(cx, cy, r * 0.45, cx, cy, r);
      beam.addColorStop(0, "rgb(0 0 0 / 1)"); beam.addColorStop(1, "rgb(0 0 0 / 0)");
      n.fillStyle = beam; n.fillRect(cx - r, cy - r, r * 2, r * 2);
      s.x.drawImage(night, 0, 0);
    },
  },

  flaps: {
    name: "Departure board", tip: "The flaps drop one at a time.",
    draw(s, c) {
      const cols = 9, rows = 6, w = s.w / cols, h = s.h / rows, css = getComputedStyle(document.body);
      s.x.drawImage(s.photo.full, 0, 0, s.w, s.h);
      if (c >= 0.995) return;
      const open = c * cols * rows * (c > 0.9 ? 1.12 : 1);
      s.x.fillStyle = s.flapInk ??= css.getPropertyValue("--paint").trim();
      s.flapOrder.forEach((cell, i) => {
        const shut = clamp01(i - open + 1);     // the flap at the front of the queue is mid-drop
        if (!shut) return;
        const x = (cell % cols) * w, y = Math.floor(cell / cols) * h;
        if (shut === 1) { s.x.fillStyle = "#0a0e1a"; s.x.fillRect(x, y, w + 1, h + 1); s.x.fillStyle = s.flapInk; }
        s.x.fillRect(x + 1, y + 1 + (h - 2) * (1 - shut), w - 2, (h - 2) * shut);
      });
      s.x.fillStyle = "rgb(0 0 0 / .28)";
      s.flapOrder.forEach((cell, i) => {
        if (i - open < 0) return;
        s.x.fillRect((cell % cols) * w + 1, (Math.floor(cell / cols) + 0.5) * h - 1, w - 2, 2);
      });
    },
  },

  close: {
    name: "Nose to the glass", tip: "Step back slowly.",
    draw(s, c) {
      const zoom = Math.pow(8, Math.pow(1 - c, 1.1)), w = PHOTO_W / zoom, h = PHOTO_H / zoom;
      const x = Math.min(PHOTO_W - w, Math.max(0, s.focus.x * PHOTO_W - w / 2));
      const y = Math.min(PHOTO_H - h, Math.max(0, s.focus.y * PHOTO_H - h / 2));
      s.x.drawImage(s.photo.full, x, y, w, h, 0, 0, s.w, s.h);
    },
  },
};

class Stage {
  constructor(canvas, box) {
    this.canvas = canvas; this.box = box; this.x = canvas.getContext("2d");
    this.lampX = this.lampY = 0.5;
    const follow = e => {
      const r = box.getBoundingClientRect();
      this.pointer = { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) };
    };
    box.addEventListener("pointermove", follow);
    box.addEventListener("pointerdown", follow);
    box.addEventListener("pointerleave", () => { this.pointer = null; });
    box.addEventListener("contextmenu", e => e.preventDefault());
    new ResizeObserver(() => this.fit()).observe(box);
    this.fit();
  }
  fit() {
    const sharp = Math.min(devicePixelRatio || 1, 2);
    const w = Math.min(PHOTO_W, Math.round(this.box.clientWidth * sharp)) || 600, h = Math.round(w * 2 / 3);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.w = w; this.h = h;
    if (this.photo) this.draw(this.clarity, this.time);
  }
  show(photo, disguise, rand = Math.random) {
    Object.assign(this, { photo, disguise, flapInk: null, clarity: 0, time: 0 });
    this.focus = { x: mix(0.36, 0.64, rand()), y: mix(0.45, 0.62, rand()) };
    // Outer flaps tend to drop first, so the middle of the train stays hidden longest.
    this.flapOrder = [...Array(54).keys()]
      .map(i => ({ i, key: Math.hypot((i % 9) - 4, (Math.floor(i / 9) - 2.5) * 1.3) * 0.5 + rand() * 3 }))
      .sort((a, b) => b.key - a.key).map(o => o.i);
    this.canvas.style.filter = this.canvas.style.transform = "";
    this.box.classList.toggle("torch", disguise === "torch");
  }
  draw(clarity, time = 0) {
    this.clarity = clarity; this.time = time;
    if (!this.photo) return;
    this.x.imageSmoothingQuality = "high";
    if (clarity >= 1) {
      this.canvas.style.filter = this.canvas.style.transform = "";
      this.box.classList.remove("torch");
      this.x.drawImage(this.photo.full, 0, 0, this.w, this.h);
    } else DISGUISES[this.disguise].draw(this, clarity, time);
  }
}
