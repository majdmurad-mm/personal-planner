/* The planner's area colours: the single source of truth.
   shared/areas.css is generated from this table (node shared/build-areas.js); edit the colours here.
     yellow  money: a deeper, golden yellow (Finance, Money). The old key "task" is the same colour, kept for old pages.
     yellow  admin: a lighter, softer yellow (Maintenance, Admin, Home; V2.9.2, was purple). Two yellows on purpose:
             Money and Admin sit side by side on Home, in legends and on the Life timeline, and the shade tells them apart.
     orange  work               (Career)
     green   health only        (Health)
     purple  knowledge & growth (Growth, incl. concerts and culture)
     blue    people & communication (Relationships)
     purple  spirit             (V2.9.6: the Spirit pillar is purple everywhere: music, mood, experiences)
     grey    time               (V2.9.6: places on the day timelines)
     white   Sol                (with a grey ink/outline in light mode so it stays visible)
   Pages use the CSS variables --area-<key>, --area-<key>-soft, --area-<key>-text (and --area-sol-line /
   --area-sol-ink). Canvas and WebGL code that needs real values uses PPAreas.color().
   V2.9.2: the pillar colours (A.PILLAR, CSS --pillar-<key>) and the Life timeline row tints (A.ROW_TINT) live here too. */
(function (root) {
  var A = {
    KEYS: ["task", "money", "admin", "work", "health", "growth", "people", "spirit", "time", "sol", "none"],
    NAME: { task: "Money", money: "Money", admin: "Admin", work: "Work", health: "Health", growth: "Growth & knowledge", people: "People", spirit: "Spirit", time: "Places", sol: "Sol", none: "No area" },
    // planner area (as stored) → colour key; the friendlier page names are accepted too
    KEY: { Finance: "money", Maintenance: "admin", Career: "work", Health: "health", Growth: "growth", Relationships: "people", Sol: "sol",
      Money: "money", Home: "admin", Admin: "admin", Planner: "admin", Work: "work", Learning: "growth", Self: "growth", People: "people", Life: "sol", Spirit: "spirit", Skills: "growth", Time: "work",
      money: "money", admin: "admin", planner: "admin" },
    light: {
      task:   { c: "#B08300", soft: "#F0E3C2", text: "#7A5B00" },
      money:  { c: "#B08300", soft: "#F0E3C2", text: "#7A5B00" },
      admin:  { c: "#C7AE3A", soft: "#F3EED3", text: "#6B5D12" },
      work:   { c: "#BB4100", soft: "#F1DCCD", text: "#A83A00" },
      health: { c: "#00793D", soft: "#D3E5D7", text: "#00733A" },
      growth: { c: "#6331A0", soft: "#E3D9E7", text: "#6331A0" },
      people: { c: "#007AC5", soft: "#D3E5EC", text: "#0068A7" },
      spirit: { c: "#7A4CC2", soft: "#E9E1F5", text: "#5E35A0" },
      time:   { c: "#8A8378", soft: "#EBE8E3", text: "#5A544B" },
      sol:    { c: "#FFFFFF", soft: "#FFFFFF", text: "#3F3A33", line: "#9A9286", ink: "#6B6B6B" },
      none:   { c: "#8A8378", soft: "#EBE8E3", text: "#5A544B" },
    },
    dark: {
      task:   { c: "#E9B52C", soft: "#4D3F22", text: "#EDC24F" },
      money:  { c: "#E9B52C", soft: "#4D3F22", text: "#EDC24F" },
      admin:  { c: "#F0DD8A", soft: "#45422C", text: "#F0DD8A" },
      work:   { c: "#E4744B", soft: "#4A3126", text: "#E88966" },
      health: { c: "#5CCB89", soft: "#2E4233", text: "#5CCB89" },
      growth: { c: "#9E6CC6", soft: "#3C2F3F", text: "#B691D4" },
      people: { c: "#63B9FE", soft: "#303F4A", text: "#63B9FE" },
      spirit: { c: "#B79AF2", soft: "#3A3148", text: "#C9B3F5" },
      time:   { c: "#B5B0A8", soft: "#383530", text: "#D8D1C5" },
      sol:    { c: "#F4F1EA", soft: "#3A3732", text: "#F4F1EA", line: "transparent", ink: "#FFFFFF" },
      none:   { c: "#9A9286", soft: "#383530", text: "#D8D1C5" },
    },
    // People groups: shades of the people blue only (no green/orange/yellow, which mean health/work/money)
    peopleShades: { light: ["#007AC5", "#0A5E96", "#3B95D6", "#5F86B3", "#1C4F7A", "#6CA9D9", "#2D6FA3", "#8AA9C9"], dark: ["#63B9FE", "#3D93DA", "#9AD1FF", "#7FA6D6", "#2F78B8", "#B9DDFB", "#5C8FC2", "#A6BED8"] },
    /* V2.9.2: the pillar colours, one per pillar key (PPPillars), for lines, dots and strips (CSS --pillar-<key>).
       Money and Admin are the two yellows above; Time and Place is the warm amber of the Time page. */
    PILLAR: {
      light: { health: "#00793D", money: "#B08300", time: "#C26A0A", work: "#9E3A00", people: "#007AC5", spirit: "#7A4CC2", admin: "#C7AE3A", skills: "#6331A0", none: "#8A877E" },
      dark:  { health: "#5CCB89", money: "#E9B52C", time: "#F2A24A", work: "#E4744B", people: "#63B9FE", spirit: "#B79AF2", admin: "#F0DD8A", skills: "#B691D4", none: "#8F949B" },
    },
    /* V2.9.2: Life timeline row tints: a very light band behind each row (alpha ROW_ALPHA), in its pillar colour.
       Places a light neutral grey, Study and work orange, People blue, Health green, Spirit purple, Money golden yellow. */
    ROW_TINT: {
      light: { places: "#8A8378", study: "#D9661F", people: "#007AC5", health: "#00793D", spirit: "#7A4CC2", money: "#C99A06" },
      dark:  { places: "#B5B0A8", study: "#E4744B", people: "#63B9FE", health: "#5CCB89", spirit: "#B79AF2", money: "#E9B52C" },
    },
    ROW_ALPHA: { light: 0.06, dark: 0.08 },
  };
  A.keyOf = function (area) { return (area && A.KEY[area]) || (A.KEYS.indexOf(area) >= 0 ? area : "none"); };
  A.color = function (area, theme, part) { var k = A.keyOf(area), t = A[theme === "dark" ? "dark" : "light"][k] || A.light.none; return t[part || "c"] || t.c; };
  A.cssVar = function (area, part) { return "var(--area-" + A.keyOf(area) + (part && part !== "c" ? "-" + part : "") + ")"; };
  A.peopleShade = function (i, theme) { var s = A.peopleShades[theme === "dark" ? "dark" : "light"]; return s[((i % s.length) + s.length) % s.length]; };
  A.pillar = function (key, theme) { var t = A.PILLAR[theme === "dark" ? "dark" : "light"]; key = key === "planner" ? "admin" : key; return t[key] || t.none; };
  A.rowTint = function (row, theme) { var t = A.ROW_TINT[theme === "dark" ? "dark" : "light"]; return t[row] || t.places; };
  A.css = function () {
    var block = function (t) { return A.KEYS.map(function (k) { var v = A[t][k]; return "--area-" + k + ":" + v.c + ";--area-" + k + "-soft:" + v.soft + ";--area-" + k + "-text:" + v.text + ";" + (v.line ? "--area-" + k + "-line:" + v.line + ";" : "") + (v.ink ? "--area-" + k + "-ink:" + v.ink + ";" : ""); }).join("\n  "); };
    var pil = function (t) { return Object.keys(A.PILLAR[t]).map(function (k) { return "--pillar-" + k + ":" + A.PILLAR[t][k] + ";"; }).join(""); };
    var alias = "--area-planner:var(--area-admin);--area-planner-soft:var(--area-admin-soft);--area-planner-text:var(--area-admin-text);";
    return "/* GENERATED from shared/areas.js by shared/build-areas.js. Do not edit here. */\n" +
      ":root,:host,[data-theme=\"light\"]{\n  " + block("light") + "\n  " + alias + "   /* old name, kept as an alias */\n  " + pil("light") + "\n}\n[data-theme=\"dark\"]{\n  " + block("dark") + "\n  " + alias + "\n  " + pil("dark") + "\n}\n";
  };
  if (typeof module !== "undefined" && module.exports) module.exports = A;
  root.PPAreas = A;
})(typeof globalThis !== "undefined" ? globalThis : this);
