/* PPColour: small colour helpers shared by the pages (browser) and the connector (Deno), so a colour said by voice
   ("make it a darker orange") is read the same way everywhere. Pure functions, no DOM.
     parse(nameOrHex)          "#c2560a", "c2560a", "#c50", "orange", "dark orange" → "#rrggbb", else null
     shades(baseHex, n, spread) n shades of one colour, darkest first (spread: the lightness span, 0..1, default 0.34)
     readableText(hex)         "#ffffff" or a near-black ink, whichever reads better on that colour (WCAG contrast)
     tint(hex, alpha)          "rgba(r,g,b,alpha)"
     adjust(hex, "darker" | "lighter", step?)  one step darker or lighter (step: lightness, default 0.1) */
(function (g) {
  var C = {};
  var INK = "#1f1a14";
  var NAMES = {
    orange: "#e07020", "dark orange": "#b4500a", "light orange": "#f5a25c", "burnt orange": "#c2560a", "deep orange": "#a3441a", "pale orange": "#f8c9a0",
    amber: "#d08a10", brick: "#8a3a22", terracotta: "#b4533a", copper: "#94582c", rust: "#a3441a", tangerine: "#f08a24", apricot: "#f3b27a", peach: "#f6c7a1", coral: "#e8705a", sand: "#d8b98a",
    yellow: "#e0c030", "dark yellow": "#a18c0b", "light yellow": "#f3e08a", "pale yellow": "#f6eab0", gold: "#c9a227", golden: "#c9a227", mustard: "#c4a020", lemon: "#f0dc50", ochre: "#b8860b", honey: "#d9a640", butter: "#efdc8f", cream: "#f2e6c4",
    red: "#c62f1e", "dark red": "#8a1f14", crimson: "#b0202e", maroon: "#7a2030", pink: "#e07aa0", rose: "#d06a80",
    green: "#2e8b4a", "dark green": "#00793d", "light green": "#8fd0a0", olive: "#7a7a20", teal: "#1a8a8a", mint: "#9ad8bf",
    blue: "#007ac5", "dark blue": "#0a4f8a", "light blue": "#7ab8e8", navy: "#1c2f5a", sky: "#63b9fe", turquoise: "#30b0b8",
    purple: "#6331a0", violet: "#7a4cc2", lavender: "#b8a0d8", plum: "#7a3a70",
    brown: "#7a5030", "dark brown": "#4e3220", "light brown": "#b08a60", tan: "#c8a878", beige: "#e0d0b0",
    grey: "#8a8378", gray: "#8a8378", "dark grey": "#4a4640", "light grey": "#c8c4bc", black: "#1f1a14", white: "#ffffff", slate: "#5a6470"
  };
  C.NAMES = NAMES;
  var clamp = function (x, a, b) { return Math.max(a, Math.min(b, x)); };
  var hex2 = function (n) { var s = Math.round(clamp(n, 0, 255)).toString(16); return s.length < 2 ? "0" + s : s; };
  C.parse = function (v) {
    if (v == null) return null;
    var s = String(v).trim().toLowerCase().replace(/\s+/g, " ");
    if (!s) return null;
    var m = /^#?([0-9a-f]{6})$/.exec(s); if (m) return "#" + m[1];
    m = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s); if (m) return "#" + m[1] + m[1] + m[2] + m[2] + m[3] + m[3];
    s = s.replace(/^(a|an|the)\s+/, "").replace(/\s+(colou?r|shade|tone)$/, "").replace(/-/g, " ");
    if (NAMES[s]) return NAMES[s];
    // "darker orange", "a lighter yellow", "deeper gold": the named colour, one step moved
    m = /^(darker|deeper|lighter|paler|brighter)\s+(.+)$/.exec(s);
    if (m && NAMES[m[2]]) return C.adjust(NAMES[m[2]], /darker|deeper/.test(m[1]) ? "darker" : "lighter");
    m = /^(very\s+)?(dark|light|pale|deep)\s+(.+)$/.exec(s);
    if (m && NAMES[m[3]]) return C.adjust(NAMES[m[3]], /dark|deep/.test(m[2]) ? "darker" : "lighter", m[1] ? 0.2 : 0.12);
    return null;
  };
  C.rgb = function (hex) { var h = C.parse(hex); if (!h) return null; return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; };
  C.hex = function (r, gg, b) { return "#" + hex2(r) + hex2(gg) + hex2(b); };
  C.toHsl = function (hex) {
    var c = C.rgb(hex); if (!c) return null; var r = c[0] / 255, gg = c[1] / 255, b = c[2] / 255, mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), l = (mx + mn) / 2, h = 0, s = 0, d = mx - mn;
    if (d) { s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (gg - b) / d + (gg < b ? 6 : 0) : mx === gg ? (b - r) / d + 2 : (r - gg) / d + 4; h *= 60; }
    return [h, s, l];
  };
  C.fromHsl = function (h, s, l) {
    h = ((h % 360) + 360) % 360; s = clamp(s, 0, 1); l = clamp(l, 0, 1);
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    var f = function (t) { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return C.hex(f(h / 360 + 1 / 3) * 255, f(h / 360) * 255, f(h / 360 - 1 / 3) * 255);
  };
  C.adjust = function (hex, dir, step) {
    var x = C.toHsl(hex); if (!x) return null; var d = step == null ? 0.1 : +step;
    return C.fromHsl(x[0], x[1], clamp(x[2] + (dir === "darker" ? -d : d), 0.08, 0.94));
  };
  C.shades = function (base, n, spread) {
    var x = C.toHsl(base); n = Math.max(0, n | 0); if (!x || !n) return [];
    if (n === 1) return [C.parse(base)];
    var sp = spread == null ? 0.34 : +spread, lo = clamp(x[2] - sp / 2, 0.16, 0.86), hi = clamp(lo + sp, lo, 0.9), out = [];
    if (hi - lo < sp) lo = clamp(hi - sp, 0.12, lo);
    for (var i = 0; i < n; i++) { var t = i / (n - 1); out.push(C.fromHsl(x[0] + (t - 0.5) * 10, clamp(x[1] * (1 - 0.15 * t), 0, 1), lo + (hi - lo) * t)); }
    return out;
  };
  var lum = function (hex) { var c = C.rgb(hex).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  C.contrast = function (a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  C.readableText = function (hex) { if (!C.parse(hex)) return INK; return C.contrast(hex, "#ffffff") >= C.contrast(hex, INK) ? "#ffffff" : INK; };
  C.tint = function (hex, alpha) { var c = C.rgb(hex); if (!c) return "transparent"; return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + (alpha == null ? 0.15 : alpha) + ")"; };
  /* V2.9.2 (Life timeline): the planner's own named colours, education sub-types and a few helpers for replies.
     "light orange" is the school orange (#f2b05e), so a spoken name lands on the same colour as the sub-type default. */
  var MORE = { "light orange": "#f2b05e", "soft orange": "#f2b05e", "school orange": "#f2b05e", "soft purple": "#8b6fd6", "university purple": "#8b6fd6", "light purple": "#a48be0",
    "admin yellow": "#c7ae3a", "soft yellow": "#e8d27a", "golden yellow": "#b08300", "money yellow": "#b08300", "deep yellow": "#b08300",
    cyan: "#0097a7", aqua: "#1ba9b5", indigo: "#3f3da8", magenta: "#b0228c", salmon: "#e8826a", lilac: "#b08fd0", emerald: "#1e9a63", forest: "#2f5d34", sage: "#87a878", khaki: "#a39a5b",
    burgundy: "#7a1f3d", charcoal: "#36393d", silver: "#a6a6a6", cobalt: "#2349a8", "sky blue": "#63b9fe", "navy blue": "#1c2f5a", "teal blue": "#1a6f8a" };
  Object.keys(MORE).forEach(function (k) { NAMES[k] = MORE[k]; });
  C.SUBTYPE = { school: "#f2b05e", university: "#8b6fd6", course: "#3a9e95" };
  C.SUBTYPE_ALIAS = { school: "school", schools: "school", kindergarten: "school", kindergartens: "school", nursery: "school", "primary school": "school", "high school": "school", gymnasium: "school",
    university: "university", universities: "university", uni: "university", college: "university", degree: "university", course: "course", courses: "course", training: "course", certificate: "course" };
  C.subtype = function (s) { return C.SUBTYPE_ALIAS[String(s || "").trim().toLowerCase()] || null; };
  C.names = function () { return Object.keys(NAMES); };
  // the nearest known name, for replies ("#f2b05e" -> "light orange")
  C.describe = function (hex) {
    var c = C.rgb(hex); if (!c) return null; var best = null, bd = 1e9;
    Object.keys(NAMES).forEach(function (k) { var y = C.rgb(NAMES[k]), d = (c[0] - y[0]) * (c[0] - y[0]) + (c[1] - y[1]) * (c[1] - y[1]) + (c[2] - y[2]) * (c[2] - y[2]); if (d < bd) { bd = d; best = k; } });
    return best;
  };
  g.PPColour = C;
  if (typeof module !== "undefined" && module.exports) module.exports = C;
})(typeof globalThis !== "undefined" ? globalThis : this);
