// Picks the language and fills in the text. Loaded after the language files themselves.
let lang;

const Lang = {
  // First choice: what the player picked before. Then the browser's own languages. Then English.
  guess(saved) {
    const wanted = [saved, ...(navigator.languages || [navigator.language])].map(l => String(l || "").slice(0, 2).toLowerCase());
    return wanted.find(l => LANGUAGES[l]) || "en";
  },
  // Anything a language file leaves out is taken from English, so a half-finished translation still works.
  fill(base, over) {
    if (over === undefined) return base;
    const isObject = v => v && typeof v === "object" && !Array.isArray(v);
    if (!isObject(base) || !isObject(over)) return over;
    const out = { ...over };
    for (const key in base) out[key] = Lang.fill(base[key], over[key]);
    return out;
  },
  use(id) {
    lang = Lang.fill(LANGUAGES.en, LANGUAGES[id]);
    lang.id = id;
    const root = document.documentElement;
    root.lang = id;
    document.title = lang.title;
    document.querySelector('meta[name="description"]').content = lang.description;
    document.querySelectorAll("[data-text]").forEach(el => { el.textContent = lang[el.dataset.text]; });
    document.querySelectorAll("[data-label]").forEach(el => { el.setAttribute("aria-label", lang[el.dataset.label]); });
    root.dataset.ready = "";                      // the header stays invisible until this point, so it never flashes in the wrong language
  },
};

// Train details in the current language
const nameOf = t => lang.trains?.[t.id]?.name || t.name;
const factOf = t => lang.trains?.[t.id]?.fact || t.fact;
const speedOf = t => lang.trains?.[t.id]?.speed || t.speed;
const placeOf = english => lang.places?.[english] || english;
