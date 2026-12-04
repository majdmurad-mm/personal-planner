/* Planner UI helpers (the new visual language): the icon set and small HTML builders for the shared components
   in components.css. Plain strings, no framework, so any page (and any shadow root) can use them.

   PPUI.icon(name, label?)      a 1.5 px line drawing; names below. With a label it is announced, otherwise hidden.
   PPUI.crop()                  the four corner crop marks for a .pp-crop element
   PPUI.door(o)                 a door card:  { href|attrs, num:"01", name, icon, summary }
   PPUI.stat(o)                 a stat tile:  { label, value, unit, date, old, avg, button, attrs, title }
   PPUI.rule(label)             a section rule with a dotted line
   PPUI.ramp()                  the accent ramp in five solid steps (legends)
   PPUI.status(kind, label?)    a status badge: pain (filled dot), watch (ring), recovering (half), medical (square), cleared (check)
   PPUI.frame(label, html)      a section frame with its label in the top-left corner
   PPUI.esc(text)               HTML-escape */
(function (root) {
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  /* Drawings: geometric, thin lines, no fills. Section icons use a 48 grid, UI icons a 24 grid. */
  var D = {
    // Training: a lever diagram (beam on a fulcrum, a load on one end, the effort arrow on the other)
    training: [48, '<path d="M6 40h36"/><path d="M24 40l-5-9h10z"/><path d="M5 27.5l38-7"/><circle cx="10.5" cy="21" r="5"/><path d="M39.5 9v9"/><path d="M36.5 15l3 3 3-3"/><path d="M24 31v-6.5"/>'],
    // Rest: moon phases as nested arcs
    rest: [48, '<circle cx="24" cy="24" r="17"/><path d="M24 7a17 17 0 0 1 0 34a11 17 0 0 0 0-34z"/><path d="M24 7a5 17 0 0 0 0 34"/><path d="M33 9.8a11 11 0 0 1 0 28.4"/>'],
    // Food: a plate, a circle split into three macro segments of different size (a divided plate)
    food: [48, '<circle cx="24" cy="24" r="17"/><circle cx="24" cy="24" r="12"/><path d="M12.4 27h23.2"/><path d="M27 27V12.4"/>'],
    // Medical: a cross made of crossing lines
    medical: [48, '<path d="M19 7v34"/><path d="M29 7v34"/><path d="M7 19h34"/><path d="M7 29h34"/><rect x="19" y="19" width="10" height="10"/>'],
    // Measurements: a dial with ticks and a needle
    measure: [48, '<path d="M8 32a16 16 0 0 1 32 0"/><path d="M8 32h32"/><path d="M12.7 20.7l2.1 2.1"/><path d="M24 16v3"/><path d="M35.3 20.7l-2.1 2.1"/><path d="M24 32l7-9"/><circle cx="24" cy="32" r="2"/><path d="M8 38h32"/>'],
    // Body (Health): a figure built from a circle and lines
    body: [48, '<circle cx="24" cy="10" r="4.5"/><path d="M24 15v15"/><path d="M14 20h20"/><path d="M24 30l-6 12"/><path d="M24 30l6 12"/>'],
    // UI
    refresh: [24, '<path d="M19 12a7 7 0 1 1-2.05-4.95"/><path d="M19 4.5V8h-3.5"/>'],
    search: [24, '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>'],
    plus: [24, '<path d="M12 5v14M5 12h14"/>'],
    minus: [24, '<path d="M5 12h14"/>'],
    caret: [24, '<path d="M7 10l5 5 5-5"/>'],
    back: [24, '<path d="M14 6l-6 6 6 6"/>'],
    close: [24, '<path d="M6 6l12 12M18 6L6 18"/>'],
    layers: [24, '<path d="M12 4l8 4-8 4-8-4z"/><path d="M4 12l8 4 8-4"/><path d="M4 16l8 4 8-4"/>'],
    pin: [24, '<circle cx="12" cy="10" r="3"/><path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z"/>']
  };
  function icon(name, label) {
    var d = D[name]; if (!d) return "";
    return '<svg class="pp-icon pp-i-' + name + '" viewBox="0 0 ' + d[0] + " " + d[0] + '"' + (label ? ' role="img" aria-label="' + esc(label) + '"' : ' aria-hidden="true" focusable="false"') + ">" + d[1] + "</svg>";
  }
  function crop() { return '<i class="pp-cm tl" aria-hidden="true"></i><i class="pp-cm tr" aria-hidden="true"></i><i class="pp-cm bl" aria-hidden="true"></i><i class="pp-cm br" aria-hidden="true"></i>'; }
  /* number first (Dec): with o.figure the key figure is the largest thing on the card, the icon small in an engraved
     frame beside it, and o.summary the line under it. o.figureHTML may carry markup (for example blurrable amounts). */
  function door(o) {
    var tag = o.href ? "a" : "button", at = o.href ? ' href="' + esc(o.href) + '"' : ' type="button"';
    if (o.figure != null || o.figureHTML != null) return "<" + tag + ' class="pp-door pp-door-num"' + at + (o.attrs || "") + ">" +
      '<span class="pp-door-h"><b>' + esc(o.num) + "</b><span>" + esc(o.name) + "</span></span>" +
      '<span class="pp-door-b"><span class="pp-door-f pp-crop sm">' + crop() + icon(o.icon) + '</span><span class="pp-door-fig">' + (o.figureHTML != null ? o.figureHTML : esc(o.figure)) + '<small class="pp-door-sub2" aria-hidden="true">' + (o.summaryHTML != null ? o.summaryHTML : esc(o.summary || "")) + "</small></span></span>" +
      '<span class="pp-door-s">' + (o.summaryHTML != null ? o.summaryHTML : esc(o.summary || "")) + "</span></" + tag + ">";
    return "<" + tag + ' class="pp-door"' + at + (o.attrs || "") + ">" +
      '<span class="pp-door-h"><b>' + esc(o.num) + "</b><span>" + esc(o.name) + "</span></span>" +
      '<span class="pp-door-i"><span class="pp-door-f pp-crop">' + crop() + icon(o.icon) + "</span></span>" +
      '<span class="pp-door-s">' + esc(o.summary || "") + "</span></" + tag + ">";
  }
  function stat(o) {
    var tag = o.button ? "button" : "div", v = o.value == null ? "—" : esc(o.value);
    var d = o.date ? '<span class="pp-stat-d' + (o.old ? " old" : "") + '">· ' + esc(o.date) + (o.old ? ", old" : "") + "</span>" : "";
    return "<" + tag + ' class="pp-stat"' + (o.button ? ' type="button"' : "") + (o.attrs || "") + (o.title ? ' title="' + esc(o.title) + '"' : "") + ">" +
      '<span class="pp-lead"><span class="pp-label">' + esc(o.label) + "</span><i></i></span>" +
      '<span class="pp-stat-v"><span>' + v + "</span>" + (o.value != null && o.unit ? "<small>" + esc(o.unit) + "</small>" : "") + d + "</span>" +
      '<span class="pp-stat-a">' + (o.avg != null ? "30-day avg " + esc(o.avg) : "No 30-day average yet") + "</span></" + tag + ">";
  }
  function rule(label) { return '<p class="pp-rule"><span>' + esc(label) + "</span></p>"; }
  function ramp() { return '<span class="pp-ramp" aria-hidden="true">' + [0, 25, 50, 75, 100].map(function (p) { return '<i style="--p:' + p + '%"></i>'; }).join("") + "</span>"; }
  /* status badge: an outlined circle with the shape inside (pain dot, watch ring, recovering half, medical square, cleared check) */
  var ST = { pain: '<circle cx="5" cy="5" r="3.2" fill="currentColor"/>', watch: '<circle cx="5" cy="5" r="2.9" fill="none" stroke="currentColor" stroke-width="1.6"/>',
    recovering: '<circle cx="5" cy="5" r="3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5 2a3 3 0 0 1 0 6z" fill="currentColor"/>',
    medical: '<rect x="2" y="2" width="6" height="6" fill="currentColor"/>', cleared: '<path d="M2 5.2l2 2 4-4.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' };
  function status(kind, label) { return '<span class="pp-st ' + esc(kind) + '"' + (label ? ' role="img" aria-label="' + esc(label) + '"' : ' aria-hidden="true"') + '><svg viewBox="0 0 10 10" aria-hidden="true">' + (ST[kind] || ST.watch) + "</svg></span>"; }
  function frame(label, inner, attrs) { return '<section class="pp-frame"' + (attrs || "") + '><span class="pp-frame-l">' + esc(label) + "</span>" + inner + "</section>"; }
  var api = { icon: icon, icons: Object.keys(D), crop: crop, door: door, stat: stat, rule: rule, ramp: ramp, status: status, frame: frame, esc: esc };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.PPUI = api;
})(typeof self !== "undefined" ? self : this);
