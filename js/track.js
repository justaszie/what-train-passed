// The clock: a small train runs one lap around the photo, and time is up when it reaches the buffers.
class Track {
  constructor(svg) {
    this.svg = svg; this.t = 0;
    svg.innerHTML = `
      <defs><mask id="ahead" maskUnits="userSpaceOnUse"><path fill="none" stroke="#fff" stroke-width="26"/></mask></defs>
      <g opacity=".3" class="bed"></g>
      <g mask="url(#ahead)" class="live"></g>
      <path class="stop start"/><path class="stop finish"/>
      <g class="cars"></g>`;
    const rails = `
      <path fill="none" stroke="currentColor" stroke-width="16" stroke-dasharray="3 8"/>
      <path fill="none" stroke="currentColor" stroke-width="10"/>
      <path fill="none" style="stroke:var(--band)" stroke-width="6"/>
      <path fill="none" stroke="currentColor" stroke-width="6" stroke-dasharray="3 8" opacity=".75"/>`;
    svg.querySelector(".bed").innerHTML = svg.querySelector(".live").innerHTML = rails;
    this.mask = svg.querySelector("mask"); this.ahead = svg.querySelector("mask path");
    this.lines = svg.querySelectorAll(".bed path,.live path,mask path");
    new ResizeObserver(() => this.layout()).observe(svg);
    this.layout();
  }
  layout() {
    const w = this.svg.clientWidth, h = this.svg.clientHeight;
    if (!w || !h) return;
    const small = w < 480, m = small ? 10 : 13, r = small ? 24 : 32, gap = small ? 34 : 44;
    this.svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    for (const k of ["x", "y"]) this.mask.setAttribute(k, -20);
    this.mask.setAttribute("width", w + 40); this.mask.setAttribute("height", h + 40);
    // Open at the top-left corner: the line starts along the top and ends coming up the left side.
    const d = `M${m + gap} ${m}H${w - m - r}a${r} ${r} 0 0 1 ${r} ${r}V${h - m - r}a${r} ${r} 0 0 1 ${-r} ${r}H${m + r}a${r} ${r} 0 0 1 ${-r} ${-r}V${m + gap}`;
    this.lines.forEach(p => p.setAttribute("d", d));
    this.path = this.ahead; this.length = this.path.getTotalLength();
    this.svg.querySelector(".start").setAttribute("d", `M${m + gap - 5} ${m - 7}v14`);
    this.svg.querySelector(".finish").setAttribute("d", `M${m - 7} ${m + gap - 5}h14`);
    this.car = small ? 22 : 28; this.wide = small ? 11 : 13;
    const L = this.car, W = this.wide;
    this.svg.querySelector(".cars").innerHTML = [0, 1, 2, 3].map(i => i
      ? `<g><rect class="car" x="${-L / 2}" y="${-W / 2}" width="${L}" height="${W}" rx="2.5"/></g>`
      : `<g><path class="car cab" d="M${-L / 2} ${-W / 2}h${L * 0.55}c${L * 0.3} 0 ${L * 0.45} ${W * 0.25} ${L * 0.45} ${W / 2}s${-L * 0.15} ${W / 2} ${-L * 0.45} ${W / 2}h${-L * 0.55}z"/><rect class="glass" x="${L * 0.1}" y="${-W * 0.28}" width="${L * 0.14}" height="${W * 0.56}" rx="1.5"/></g>`).reverse().join("");
    this.cars = [...this.svg.querySelectorAll(".cars g")].reverse();
    this.set(this.t);
  }
  // t runs from 0 (just left) to 1 (at the buffers)
  set(t) {
    this.t = t;
    if (!this.path) return;
    const step = this.car + 3, train = step * 4 + 2, head = mix(train, this.length - 6, clamp01(t));
    this.ahead.setAttribute("stroke-dasharray", `0 ${head} ${this.length}`);
    this.cars.forEach((g, i) => {
      const mid = head - step * i - this.car / 2;
      const a = this.path.getPointAtLength(mid - this.car * 0.35), b = this.path.getPointAtLength(mid + this.car * 0.35);
      const turn = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
      g.setAttribute("transform", `translate(${(a.x + b.x) / 2} ${(a.y + b.y) / 2}) rotate(${turn})`);
    });
  }
  hurry(on) { this.svg.classList.toggle("hurry", on); }
}
