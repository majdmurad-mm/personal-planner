/* Work icons (Planner V2 · Work redesign): thin-line geometric drawings on a 48 grid, in the style of the Health
   cards, goal badges, the Work palette, and the icon picker. Plain strings, no framework.
   PPWorkIcons.icon(key, label?)          an icon by key (see KEYS)
   PPWorkIcons.badge(goal, urls)          a goal's badge: its uploaded image, its icon key, or an automatic monogram
   PPWorkIcons.projectIcon(project, urls) a project's icon: uploaded image, key, or the default
   PPWorkIcons.colourOf(goal, i)          a goal's identity colour (its own, else the palette in order)
   PPWorkIcons.picker(kind, id, current)  the picker's HTML (icon grid, upload, reset)
   Names of real goals or projects never appear here: which icon a project has is stored with the project. */
(function (g) {
  var I = g.PPWorkIcons = {};
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  /* The Work palette: orange family, clearly apart, none of the other pillars' colours (green, yellow, blue, purple,
     white). Red is kept for overdue marks. Light and dark versions; the dark one is lighter for a slate ground. */
  I.PALETTE = [
    { key: "orange", name: "Work orange", light: "#C2560A", dark: "#F08A3E" },
    { key: "brick", name: "Deep brick", light: "#8A3A22", dark: "#D2805F" },
    { key: "terracotta", name: "Terracotta", light: "#B4533A", dark: "#E58B70" },
    { key: "amber", name: "Amber", light: "#A86A00", dark: "#EBA43C" },
    { key: "copper", name: "Copper", light: "#94582C", dark: "#D9975F" },
    { key: "rust", name: "Rust", light: "#A3441A", dark: "#E77B4C" }
  ];
  I.colourOf = function (goal, i) { if (goal && /^#[0-9a-f]{6}$/i.test(goal.colour || "")) return goal.colour; return I.PALETTE[(i || 0) % I.PALETTE.length].light; };
  /* the dark-mode partner of a stored colour: the palette's own when it is one of them, else a lighter mix */
  I.darkOf = function (hex) { var p = I.PALETTE.filter(function (x) { return x.light.toLowerCase() === String(hex).toLowerCase(); })[0]; return p ? p.dark : "color-mix(in srgb," + hex + " 62%, #ffffff)"; };

  var D = {
    // a ticket with a perforation
    ticket: '<path d="M7 15h34v6a3.5 3.5 0 0 0 0 7v6H7v-6a3.5 3.5 0 0 0 0-7z"/><path d="M30 16v3M30 22.5v3M30 29v3"/><path d="M13 21h11M13 27h7"/>',
    // a signal wave over a line
    signal: '<path d="M6 38h36"/><circle cx="24" cy="29" r="2.2"/><path d="M24 31.5V38"/><path d="M18.3 23.3a8 8 0 0 1 11.4 0"/><path d="M13.6 18.6a14.6 14.6 0 0 1 20.8 0"/><path d="M9 14a21 21 0 0 1 30 0"/>',
    // a map section with a compass point
    mapsect: '<path d="M6 12l11-4 14 4 11-4v28l-11 4-14-4-11 4z"/><path d="M17 8v28M31 12v28"/><path d="M24 17l2.5 6.5L24 30l-2.5-6.5z"/><path d="M24 17v-3"/>',
    // two lines merging into one
    merge: '<path d="M6 13c11 0 12 11 19 11h17"/><path d="M6 35c11 0 12-11 19-11"/><path d="M37 19l5 5-5 5"/>',
    // an arrow entering a frame
    enter: '<path d="M22 8h18v32H22"/><path d="M6 24h23"/><path d="M23 18l6 6-6 6"/>',
    // a city grid
    citygrid: '<rect x="7" y="7" width="34" height="34" rx="1"/><path d="M7 19h34M7 30h34M18 7v34M30 7v34"/><path d="M7 41L41 7" stroke-dasharray="2 3"/><rect x="21" y="22" width="6" height="5"/>',
    // a browser frame with contour lines
    browser: '<rect x="6" y="9" width="36" height="30" rx="1.5"/><path d="M6 16h36"/><path d="M10 12.5h.5M13.5 12.5h.5M17 12.5h.5"/><path d="M11 29c5-6 9 1 14-3s8-1 12 0"/><path d="M11 34c6-4 12 1 25-2"/><path d="M16 24c4-3 7 0 11-2"/>',
    // a parcel outline with a pin
    parcel: '<path d="M7 20l15-9 18 6-5 21-21 3z" stroke-dasharray="0"/><path d="M24 15c-3.3 0-6 2.6-6 5.9 0 4.4 6 10.1 6 10.1s6-5.7 6-10.1c0-3.3-2.7-5.9-6-5.9z"/><circle cx="24" cy="21" r="2"/>',
    // stacked layers
    layers: '<path d="M24 8l17 8-17 8-17-8z"/><path d="M7 24l17 8 17-8"/><path d="M7 32l17 8 17-8"/>',
    briefcase: '<rect x="7" y="15" width="34" height="24" rx="1.5"/><path d="M18 15v-4h12v4"/><path d="M7 25h34"/><path d="M22 25v3h4v-3"/>',
    flag: '<path d="M12 42V7"/><path d="M12 9h24l-5 7 5 7H12"/>',
    chart: '<path d="M8 40h32"/><path d="M12 40V28M20 40V18M28 40V23M36 40V10"/>',
    doc: '<path d="M12 6h17l7 7v29H12z"/><path d="M29 6v7h7"/><path d="M17 22h14M17 28h14M17 34h9"/>',
    code: '<path d="M17 15l-9 9 9 9"/><path d="M31 15l9 9-9 9"/><path d="M27 11l-6 26"/>',
    people: '<circle cx="18" cy="17" r="5"/><circle cx="32" cy="19" r="4"/><path d="M8 38c1-7 5-11 10-11s9 4 10 11"/><path d="M28 30c1.5-2 3-3 4-3 4 0 7 3 8 9"/>',
    globe: '<circle cx="24" cy="24" r="16"/><path d="M8 24h32"/><path d="M24 8c5 5 7 10 7 16s-2 11-7 16c-5-5-7-10-7-16s2-11 7-16z"/>',
    gear: '<circle cx="24" cy="24" r="6"/><path d="M24 7v6M24 35v6M7 24h6M35 24h6M12 12l4.2 4.2M31.8 31.8L36 36M12 36l4.2-4.2M31.8 16.2L36 12"/>',
    star: '<path d="M24 7l5 11 12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1z"/>',
    box: '<path d="M24 7l16 8v18l-16 8-16-8V15z"/><path d="M8 15l16 8 16-8M24 23v18"/>',
    pen: '<path d="M32 8l8 8-22 22-10 2 2-10z"/><path d="M28 12l8 8"/>',
    // Planner (admin projects): a steering wheel, a house with a key, a floor plan, stacked sheets
    wheel: '<circle cx="24" cy="24" r="17"/><circle cx="24" cy="24" r="4"/><path d="M7.5 21c5-2 11-2.5 16.5-2.5S35.5 19 40.5 21M20.5 27l-6 12.5M27.5 27l6 12.5"/>',
    housekey: '<path d="M6 22L22 9l16 13"/><path d="M10 19v20h14"/><circle cx="33" cy="31" r="4.5"/><path d="M33 35.5V43M33 39.5h3.5M33 42h2.5"/>',
    floorplan: '<rect x="7" y="8" width="34" height="32" rx="1"/><path d="M7 22h13M26 8v10M26 24v16M26 30h15M20 22v6"/><path d="M33 24a7 7 0 0 0-7-7" opacity=".7"/>',
    sheets: '<path d="M14 12h20v28H14z"/><path d="M18 8h20v28"/><path d="M10 16v28h20" opacity=".7"/><path d="M18 20h12M18 26h12M18 32h8"/>',
    // the ArdForm Geo mark, a PLACEHOLDER in its spirit: a parcel grid with one parcel lifted, over contour lines.
    // Upload the real logo in the picker (it is stored in the private work-icons bucket) to replace it.
    ardform: '<path d="M6 34l18 9 18-9-18-9z"/><path d="M15 29.5l18 9M33 29.5l-18 9"/><path d="M24 16l9 4.5-9 4.5-9-4.5z"/><path d="M15 20.5v4l9 4.5 9-4.5v-4"/><path d="M24 25v4"/><path d="M6 13c6-3 10 1 18-1s12-4 18-1" opacity=".7"/><path d="M8 8c5-2 9 1 16 0s11-3 16-1" opacity=".5"/>'
  };
  I.KEYS = ["ticket", "signal", "mapsect", "merge", "enter", "citygrid", "browser", "parcel", "layers", "briefcase", "flag", "chart", "doc", "code", "people", "globe", "gear", "star", "box", "pen", "wheel", "housekey", "floorplan", "sheets", "ardform"];
  I.NAMES = { wheel: "Steering wheel", housekey: "House with a key", floorplan: "Floor plan", sheets: "Stacked sheets", ticket: "Ticket", signal: "Signal over a line", mapsect: "Map section", merge: "Lines merging", enter: "Arrow into a frame", citygrid: "City grid", browser: "Browser with contours", parcel: "Parcel with a pin", layers: "Stacked layers", briefcase: "Briefcase", flag: "Flag", chart: "Chart", doc: "Document", code: "Code", people: "People", globe: "Globe", gear: "Gear", star: "Star", box: "Box", pen: "Pen", ardform: "ArdForm Geo mark (placeholder)" };
  I.icon = function (key, label) {
    var d = D[key] || D.briefcase;
    return '<svg class="wi" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"' + (label ? ' role="img" aria-label="' + esc(label) + '"' : ' aria-hidden="true" focusable="false"') + ">" + d + "</svg>";
  };
  /* the monogram of a goal: the first letter of what follows a colon (the organisation), else of its first word;
     two words without a colon give two letters */
  I.monogram = function (title) {
    var t = String(title || "?").trim(), part = t.indexOf(":") >= 0 ? t.slice(t.indexOf(":") + 1).trim() : t, words = part.split(/[\s\-_/]+/).filter(Boolean);
    var m = t.indexOf(":") >= 0 || words.length < 2 ? (words[0] || "?").charAt(0) : words[0].charAt(0) + words[1].charAt(0);
    return m.toUpperCase();
  };
  var img = function (src, label) { return '<img class="wi wimg" src="' + esc(src) + '" alt="' + esc(label || "") + '">'; };
  I.badge = function (goal, urls) {
    var v = goal.map_icon || "";
    if (/^upload:/.test(v) && urls && urls[v.slice(7)]) return img(urls[v.slice(7)], goal.title + " badge");
    if (D[v]) return I.icon(v);
    return '<svg class="wi wmono" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="19" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="24" cy="24" r="15" fill="none" stroke="currentColor" stroke-width=".8" opacity=".55"/><text x="24" y="24" text-anchor="middle" dominant-baseline="central" fill="currentColor">' + esc(I.monogram(goal.title)) + "</text></svg>";
  };
  I.projectIcon = function (p, urls) {
    var v = p.map_icon || "";
    if (/^upload:/.test(v) && urls && urls[v.slice(7)]) return img(urls[v.slice(7)], p.title + " icon");
    return I.icon(D[v] ? v : "briefcase");
  };
  I.picker = function (kind, id, current) {
    return '<div class="wpick" role="dialog" aria-label="Choose an icon"><div class="wpick-grid" role="group" aria-label="Icons">' + I.KEYS.filter(function (k) { return kind === "goal" || k !== "ardform"; }).map(function (k) {
      return '<button type="button" class="wpick-i" data-pick-icon="' + k + '" data-pick-kind="' + esc(kind) + '" data-pick-id="' + esc(id) + '" aria-pressed="' + (current === k) + '" title="' + esc(I.NAMES[k]) + '" aria-label="' + esc(I.NAMES[k]) + '">' + I.icon(k) + "</button>";
    }).join("") + '</div><div class="wpick-row"><label class="pp-btn br sm wpick-up">Upload SVG or PNG<input type="file" accept="image/svg+xml,image/png" data-pick-upload="' + esc(kind) + '" data-pick-id="' + esc(id) + '"></label>' +
      '<button type="button" class="pp-btn br sm" data-pick-icon="" data-pick-kind="' + esc(kind) + '" data-pick-id="' + esc(id) + '">' + (kind === "goal" ? "Use the monogram" : "Use the default") + '</button><button type="button" class="pp-btn quiet sm" data-act="close-picker">Close</button></div><p class="wpick-note">Up to 512 KB. Uploaded images stay private to you.</p></div>';
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
