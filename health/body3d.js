/* Health › Body in 3D: a real anatomy model you can turn, zoom and open layer by layer.

   PPBody3D.supported()                → false without WebGL, on a weak device, or with ?body2d in the address
   PPBody3D.mount(el, opts) → viewer   (or null when not supported: the page then shows the 2D figure)
     opts.base      folder with the layer files (<layer>.glb) and parts.json
     opts.theme     'light' | 'dark'
     opts.layers    the layers offered, in order (default: PPBody3D.LAYERS)
     opts.start     the layers switched on at the start (default: the first one)
     opts.onSelect(part | null, point)  part = { node, name, layer, side, center }; point = [x,y,z] where it was clicked, or null
     opts.onMarker(marker)             a marker was clicked (the marker object passed to setMarkers)
     opts.onParts()                    the part list (parts.json) has loaded
     opts.onLayers(state)              a layer was switched or its opacity changed
     opts.paint     { layer: { node: { color: '#rrggbb' }, '*': { color } } }   colours for parts; '*' = every other part of that layer
   viewer.el (move it into the page after each repaint; the WebGL canvas survives), viewer.select(node),
   viewer.fly(nodes), viewer.goToNode(node), viewer.setPaint(paint), viewer.setMarkers([{ id, node, point, onCenter, color, label }]),
   viewer.setLegend(html), viewer.part(node) / viewer.nodeOf(name) → part info, viewer.setTheme(t), viewer.search(text),
   viewer.destroy()

   The controls sit on the canvas edges, in the planner's shared UI (shared/ui/components.css: bracket buttons,
   chips, a pressed-in search field): search across the top, the views top right, zoom bottom right, the layer chips
   bottom left (the small arrow, or a long press on the chip, opens that layer's opacity slider), and one legend line
   inside the bottom edge with the credit.

   Layers: muscles, skeleton and organs are all on at the start; muscles and organs at 50 % opacity, skeleton at 100 %.

   Camera (improvements, Dec): a three-quarter FRONT view, a little above eye level (12° over, turned 30°), framed so the
   body fills most of the height. It sways slowly between the front and the side (never showing the back unasked:
   ±30° around the three-quarter angle, one sway in 40 s). The first drag, zoom, click, key or view button stops it for
   good; Reset brings back the swaying three-quarter view. Pointing at the body only pauses it while the pointer is
   there. Reduced motion: a still three-quarter view, no sway.
   Nothing turns while the page is hidden or the viewer is off screen.

   Pins: each marker is drawn twice, a solid dot that the body hides when it is behind it, and a faint dot on top,
   so a pin on the far side of the body shows only faintly and never through the front. A pin without its own point
   sits on the part's surface, facing front (or back for parts behind the body's midline).

   Models: Z-Anatomy, after BodyParts3D (CC BY-SA 4.0). See LICENSES.md. The viewer opens on muscles and skeleton;
   organs load when switched on. Nothing is
   drawn while the page is hidden or the viewer is off screen, and with reduced motion the camera jumps instead of
   flying. */
(function () {
  var P_BASE_HEX, SELF_SRC = (document.currentScript && document.currentScript.src) || "";
  var THREE_URL = "https://cdn.jsdelivr.net/npm/three@0.160.0/";
  var NAMES = { outer: "Outer body", muscles: "Muscles", skeleton: "Skeleton", organs: "Organs" };
  /* a matte, neutral finish like an architect's study model: plaster muscles (soft grey in dark mode), bone-white
     skeleton, organs in muted tones; training load is painted over the muscles as a ramp to Health green */
  var BASE_COLOR = { light: { outer: 0xC9A68C, muscles: 0xE4DFD4, skeleton: 0xF3EDDF, organs: 0xBFA69B }, dark: { outer: 0xB89580, muscles: 0x9C9A95, skeleton: 0xD8D1C0, organs: 0x8E7D77 } };
  P_BASE_HEX = BASE_COLOR;
  var ROUGH = { outer: 0.9, muscles: 0.92, skeleton: 0.85, organs: 0.9 };
  var HIGHLIGHT = { light: 0x00793D, dark: 0x5CCB89 };          // Health green: a selected part fills with it and glows a little
  var SELECTED = { light: 0x00793D, dark: 0x5CCB89 };
  /* start: all three layers on; muscles and organs half see-through so the skeleton shows through them */
  var DEFAULT_OPACITY = { outer: 1, muscles: 0.5, skeleton: 1, organs: 0.5 };
  var TURN_MS = 45000, RESUME_MS = 5000, ELEV = 12 * Math.PI / 180, AZIM = 30 * Math.PI / 180;   // 12° above, 30° round: three-quarter front
  var SWAY_MS = 40000, SWAY = 30 * Math.PI / 180, FILL = 0.6, FILL_SMALL = 1.3, LIFT_SMALL = 0.26;   // one sway in 40 s, ±30°; FILL: camera distance against the body's height (smaller = bigger body)
  /* GLTFLoader cleans node names the way three.js PropertyBinding does: spaces → _, and . : / [ ] dropped */
  function key(n) { return String(n).replace(/\s/g, "_").replace(/[\[\]\.:\/]/g, ""); }
  // what people type → parts (matched against clear names); "left"/"right" in the text narrows to one side
  var WORDS = [
    [/lower back|low back|lumbar/, /vertebra l[1-5]\b|intervertebral disc l|lumborum|lumbar|multifidus/],
    [/upper back/, /vertebra t\d|trapezius|rhomboid/], [/\bneck\b/, /vertebra c\d|sternocleidomastoid|scalene/],
    [/\bspine\b|backbone/, /vertebra|sacrum|coccyx/], [/\bknee/, /patella|knee|meniscus|cruciate|patellar/],
    [/shoulder/, /deltoid|scapula|clavicle|rotator|supraspinatus|infraspinatus|humerus/], [/\bhip/, /hip bone|gluteus|iliopsoas|femur/],
    [/elbow/, /ulna|humerus|biceps brachii|triceps brachii|brachialis/], [/wrist/, /carpal|scaphoid|lunate|radius/], [/\bhand\b/, /metacarpal|phalanx of hand|lumbrical of hand|thenar/],
    [/ankle/, /talus|calcaneus|fibula|tibia/], [/\bfoot\b|\bfeet\b/, /tarsal|metatarsal|calcaneus|phalanx of foot/], [/chest/, /pectoralis|sternum|rib/],
    [/\bjaw\b/, /mandible|masseter|temporalis/], [/\bhead\b|skull/, /skull|cranium|frontal bone|parietal bone|occipital bone/],
    [/stomach|belly|tummy/, /stomach|rectus abdominis/], [/\bheart\b/, /heart|ventricle|atrium/], [/lung/, /lung/], [/liver/, /liver/],
    [/thigh/, /quadriceps|rectus femoris|vastus|hamstring|biceps femoris|femur/], [/calf|calves/, /gastrocnemius|soleus/], [/glute|butt/, /gluteus/],
    [/\babs?\b|abdomen/, /rectus abdominis|oblique|transversus abdominis/], [/bicep/, /biceps brachii/], [/tricep/, /triceps brachii/]
  ];
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var reduced = function () { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };
  var icon = function (n) { return window.PPUI ? window.PPUI.icon(n) : ({ plus: "+", minus: "−", caret: "▾", search: "" }[n] || ""); };
  var lib = null;
  function loadLib() {
    if (lib) return lib;
    lib = Promise.all([import(THREE_URL + "build/three.module.js")]).then(function (m) {
      var THREE = m[0];
      return Promise.all([import(THREE_URL + "examples/jsm/loaders/GLTFLoader.js"), import(THREE_URL + "examples/jsm/loaders/DRACOLoader.js"), import(THREE_URL + "examples/jsm/controls/OrbitControls.js")])
        .then(function (a) { return { THREE: THREE, GLTFLoader: a[0].GLTFLoader, DRACOLoader: a[1].DRACOLoader, OrbitControls: a[2].OrbitControls }; });
    });
    lib.catch(function () { lib = null; });
    return lib;
  }
  var P = window.PPBody3D = {};
  P.LAYERS = ["muscles", "skeleton", "organs"];          // the outer body (MakeHuman) is archived: tools/anatomy/archive
  P.START = ["muscles", "skeleton", "organs"];
  /* the plain colours, for pages that paint parts (the load ramp starts here) */
  P.baseColor = function (layer, theme) { var c = P_BASE_HEX[theme === "dark" ? "dark" : "light"][layer]; return c == null ? null : "#" + ("00000" + c.toString(16)).slice(-6); };
  /* V2.9.2: recovery colours for a viewer outside the Health page (Home's small body). It reads the owner's workouts
     and sets of the last 7 days through the given Supabase client (RLS: own rows), runs the same recovery model as
     the Health page's Recovery view (PPHealthScore.recovery in supabase/functions/_shared/healthscore.js) and paints
     the muscles: worked today red, recovering amber, fresh green; muscles not trained in 7 days keep the plain model
     colour. Without a client, data or the helper scripts it leaves the body neutral. Resolves true when it painted.
     PPBody3D.recoveryPaint(viewer, { sb, today, theme, userId?, at? })
     V2.9.3: at (ms) paints the body as it was at that moment (Home's chosen day: the end of a past day); with at given,
     a body with nothing to paint is cleared back to the plain colours, so an earlier day's paint never stays. */
  var REC_STOPS = { light: ["#3E9E58", "#E2B12A", "#C9402E"], dark: ["#5CCB89", "#EBC34B", "#EE6B56"] };   // the page's LOAD_STOPS
  function hexMix(a, b, t) { var q = function (h, i) { return parseInt(h.slice(1 + i * 2, 3 + i * 2), 16); }; return "#" + [0, 1, 2].map(function (i) { return ("0" + Math.round(q(a, i) + (q(b, i) - q(a, i)) * t).toString(16)).slice(-2); }).join(""); }
  P.recoveryColor = function (r, theme) { var c = REC_STOPS[theme === "dark" ? "dark" : "light"]; return r.state === "today" ? c[2] : r.state === "recovering" ? hexMix(c[1], c[2], Math.max(0, Math.min(1, r.fatigue || 0)) * 0.55) : c[0]; };
  /* the built-in exercise → muscles fallback (a copy of EX in health/model.js; exercise_muscle_map rows win) */
  var EX_FALLBACK = { "incline chest press": ["chest", ["shoulders", "triceps"]], "chest press": ["chest", ["triceps", "shoulders"]], "lat pulldown": ["lats", ["biceps"]], "shoulder press": ["shoulders", ["triceps"]], "leg press": ["quads", ["glutes", "hamstrings"]],
    "bicep curl": ["biceps", []], "ab crunch": ["abs", []], "crunch": ["abs", []], "seated row": ["lats", ["biceps", "rear"]], "lateral raise": ["shoulders", []], "leg curl": ["hamstrings", []], "triceps extension": ["triceps", []],
    "back extension": ["lower_back", ["glutes"]], "reverse butterfly": ["rear", ["traps"]], "reverse fly": ["rear", ["traps"]], "butterfly": ["chest", []], "pec deck": ["chest", []], "leg extension": ["quads", []], "hip thrust": ["glutes", ["hamstrings"]],
    "rowing machine": ["lats", ["lower_back", "quads", "hamstrings", "glutes", "biceps"]], "rowing": ["lats", ["lower_back", "quads", "hamstrings", "glutes", "biceps"]], "swimming": ["shoulders", ["lats", "lower_back", "abs", "obliques"]] };
  function needScript(globalName, rel) {
    if (window[globalName]) return Promise.resolve(true);
    var src; try { src = new URL(rel, SELF_SRC || location.href).href; } catch (e) { return Promise.resolve(false); }
    return new Promise(function (res) { var sc = document.createElement("script"); sc.src = src; sc.onload = function () { res(!!window[globalName]); }; sc.onerror = function () { res(false); }; document.head.appendChild(sc); });
  }
  /* V2.9.7: the muscle groups a set of workouts trained (Home lists them under the body). Same exercise → muscles
     table as the recovery colours: exercise_muscle_map rows win over the built-in names. Warm-up sets do not count.
     → { main: ["Chest", …], also: ["Triceps", …] } (also = helpers that are not already in main) */
  var MUSCLE_NAMES = { chest: "Chest", shoulders: "Shoulders", rear: "Rear delts", traps: "Traps", lats: "Lats", lower_back: "Lower back", biceps: "Biceps", triceps: "Triceps", forearms: "Forearms", abs: "Abs", obliques: "Obliques", quads: "Quads", hamstrings: "Hamstrings", glutes: "Glutes", adductors: "Adductors", calves: "Calves" };
  P.trainedMuscles = function (sb, ids) {
    var none = { main: [], also: [] }, rows = function (r) { return r && !r.error && r.data ? r.data : []; };
    if (!sb || !sb.from || !ids || !ids.length) return Promise.resolve(none);
    return Promise.all([sb.from("workout_sets").select("workout_id,exercise_index,exercise,set_type").in("workout_id", ids).is("superseded_at", null).then(rows, function () { return []; }),
      sb.from("exercise_muscle_map").select("exercise_key,primary_muscle,secondary_muscles").then(rows, function () { return []; })]).then(function (r) {
      var map = {}; r[1].forEach(function (m) { map[String(m.exercise_key).toLowerCase()] = [m.primary_muscle, m.secondary_muscles || []]; });
      var EX = (window.PPH && window.PPH.EX) || EX_FALLBACK, EXK = Object.keys(EX), main = [], also = [], seen = {};
      var musclesOf = function (name) { var k = String(name || "").toLowerCase().trim(); if (map[k]) return map[k]; for (var j = 0; j < EXK.length; j++) if (k.indexOf(EXK[j]) >= 0) return EX[EXK[j]]; return null; };
      r[0].filter(function (x) { return x.set_type !== "warmup"; }).sort(function (a, b) { return (a.exercise_index || 0) - (b.exercise_index || 0); }).forEach(function (x) {
        var k = x.workout_id + "#" + x.exercise_index; if (seen[k]) return; seen[k] = 1; var m = musclesOf(x.exercise); if (!m || !m[0] || m[0] === "none") return;
        if (main.indexOf(m[0]) < 0) main.push(m[0]); (m[1] || []).forEach(function (y) { if (also.indexOf(y) < 0) also.push(y); });
      });
      var nm = function (k) { return MUSCLE_NAMES[k] || String(k).replace(/_/g, " "); };
      return { main: main.map(nm), also: also.filter(function (y) { return main.indexOf(y) < 0; }).map(nm) };
    }, function () { return none; });
  };
  P.recoveryPaint = function (v, ctx) {
    ctx = ctx || {}; var sb = ctx.sb, theme = ctx.theme === "dark" ? "dark" : "light";
    if (!v || !sb || !sb.from) return Promise.resolve(false);
    var now = ctx.at != null && !isNaN(+ctx.at) ? +ctx.at : Date.now(), today = ctx.today ? new Date(String(ctx.today).slice(0, 10) + "T12:00:00") : new Date(now);
    var from = new Date(today.getTime() - 7 * 864e5), fromIso = from.getFullYear() + "-" + ("0" + (from.getMonth() + 1)).slice(-2) + "-" + ("0" + from.getDate()).slice(-2);
    var mine = function (q) { return ctx.userId ? q.eq("user_id", ctx.userId) : q; }, rows = function (r) { return r && !r.error && r.data ? r.data : []; };
    return Promise.all([needScript("PPMuscleParts", "../shared/muscle_parts.js"), needScript("PPHealthScore", "../supabase/functions/_shared/healthscore.js"),
      mine(sb.from("workouts").select("id,date,started_at,duration_minutes")).is("archived_at", null).gte("date", fromIso).then(rows, function () { return []; }),
      mine(sb.from("exercise_muscle_map").select("exercise_key,primary_muscle,secondary_muscles")).then(rows, function () { return []; })])
      .then(function (r) {
        var MP = window.PPMuscleParts, HS = window.PPHealthScore, ws = r[2], map = {};
        var clear = function () { if (ctx.at != null && v.setPaint) v.setPaint({}); return false; };
        if (ctx.today) ws = ws.filter(function (w) { return String(w.date).slice(0, 10) <= String(ctx.today).slice(0, 10); });
        if (!MP || !HS || !HS.recovery || !ws.length) return clear();
        r[3].forEach(function (m) { map[String(m.exercise_key).toLowerCase()] = [m.primary_muscle, m.secondary_muscles || []]; });
        var EX = (window.PPH && window.PPH.EX) || EX_FALLBACK, EXK = Object.keys(EX);
        var musclesOf = function (name) { var k = String(name || "").toLowerCase().trim(); if (map[k]) return map[k]; for (var j = 0; j < EXK.length; j++) if (k.indexOf(EXK[j]) >= 0) return EX[EXK[j]]; return null; };
        return sb.from("workout_sets").select("workout_id,exercise_index,exercise,set_type").in("workout_id", ws.map(function (w) { return w.id; })).is("superseded_at", null).then(function (sr) {
          var sets = rows(sr), byW = {}, hits = [];
          sets.forEach(function (x) { if (x.set_type === "warmup") return; var k = x.workout_id + "#" + x.exercise_index; (byW[k] = byW[k] || { w: x.workout_id, name: x.exercise, n: 0 }).n++; });
          var wById = {}; ws.forEach(function (w) { wById[w.id] = w; });
          Object.keys(byW).forEach(function (k) {
            var e = byW[k], w = wById[e.w]; if (!w) return; var m = musclesOf(e.name); if (!m || !m[0] || m[0] === "none") return;
            var d = String(w.date).slice(0, 10).split("-"), at = (w.started_at ? new Date(w.started_at).getTime() : new Date(+d[0], +d[1] - 1, +d[2], 18).getTime()) + (+w.duration_minutes || 0) * 6e4;
            if (now - at > 7 * 864e5 || at > now) return;
            hits.push({ muscle: m[0], sets: e.n, at: at }); (m[1] || []).forEach(function (x) { hits.push({ muscle: x, sets: e.n * 0.5, at: at }); });
          });
          if (!hits.length) return clear();
          var rec = HS.recovery(hits, now), paint = { muscles: {} }, any = false;
          Object.keys(MP.GROUPS).forEach(function (g) { var rc = rec[g]; if (!rc) return; MP.partsOf(g).forEach(function (x) { var node = v.nodeOf && v.nodeOf(x.name); if (node) { any = true; paint.muscles[node] = { color: P.recoveryColor(rc, theme), glow: rc.state === "fresh" ? 0.15 : Math.max(0.3, rc.fatigue || 0) * (x.weight < 1 ? 0.6 : 1) }; } }); });
          if (any && v.setPaint) v.setPaint(paint); else clear();
          return any;
        }, function () { return false; });
      }, function () { return false; });
  };
  P.supported = function () {
    try {
      if (/[?&#]body2d\b/.test(location.search + location.hash)) return false;
      var c = document.createElement("canvas"), gl = c.getContext("webgl2") || c.getContext("webgl");
      if (!gl) return false;
      var cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 4;
      return !(cores <= 2 && mem <= 2);                  // a very weak device gets the 2D figure
    } catch (e) { return false; }
  };
  /* Layout over the canvas. Colours come from the shared tokens (--ui-*), with plain fallbacks. */
  var CSS = ".b3{position:relative;height:100%;min-height:0}" +
    /* no box: the body stands on the page itself (transparent canvas, no background, border, corner or shadow) */
    ".b3-stage{position:relative;height:100%;min-height:240px;overflow:hidden;border:0;border-radius:0;background:transparent;box-shadow:none;touch-action:none}" +
    ".b3-stage canvas{position:absolute;inset:0;display:block;width:100%;height:100%;outline:none;background:transparent;border:0;border-radius:0}" +
    ".b3-stage canvas:focus-visible{outline:2px dashed var(--ui-accent,#00793D);outline-offset:-4px}" +   /* keyboard focus only */
    ".b3-wait{position:absolute;inset:0;display:grid;place-items:center;color:var(--ui-muted,#58564F);font:400 13px/1.4 var(--ui-mono,monospace);pointer-events:none}" +
    ".b3-top{position:absolute;left:8px;right:8px;top:8px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:6px;pointer-events:none}" +
    ".b3-top>*{pointer-events:auto}" +
    ".b3-find{position:relative;flex:0 1 300px;min-width:170px}" +
    ".b3-find .pp-icon{position:absolute;left:9px;top:9px;width:16px;height:16px;color:var(--ui-muted,#58564F);pointer-events:none}" +
    ".b3-find input{padding-left:31px;min-height:34px;font-size:13.5px;background:var(--ui-sunk,#E7E3DA)}" +
    ".b3-res{position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:6;list-style:none;margin:0;padding:4px;background:var(--ui-card,#fff);border:1px solid var(--ui-line-strong,rgba(0,0,0,.4));border-radius:var(--ui-radius,4px);max-height:260px;overflow:auto;box-shadow:var(--ui-lift)}" +
    ".b3-res button{display:flex;justify-content:space-between;gap:10px;width:100%;text-align:left;border:0;background:none;color:var(--ui-ink,#1B1B19);padding:7px 8px;border-radius:2px;min-height:34px;font:400 13.5px/1.3 var(--ui-mono,monospace);cursor:pointer}" +
    ".b3-res button:hover,.b3-res button[aria-selected=true]{background:var(--ui-accent-soft,#D3E5D7)}.b3-res small{color:var(--ui-muted,#58564F);font-size:12px;text-transform:uppercase;letter-spacing:.05em}" +
    ".b3-views{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:4px}" +
    ".b3-zoom{position:absolute;right:8px;bottom:calc(var(--b3-lh,30px) + 8px);display:grid;gap:4px}" +
    ".b3-layers{position:absolute;left:8px;bottom:calc(var(--b3-lh,30px) + 8px);display:flex;flex-wrap:wrap;gap:6px;max-width:calc(100% - 64px)}" +
    ".b3-lc{position:relative;display:inline-flex}" +
    ".b3-lc .pp-chip{border-radius:var(--ui-radius,4px) 0 0 var(--ui-radius,4px)}" +
    ".b3-lc .b3-more{border-radius:0 var(--ui-radius,4px) var(--ui-radius,4px) 0;border-left:0;padding:2px 3px}" +
    ".b3-lc .b3-more .pp-icon{width:14px;height:14px}" +
    ".b3-st{font-size:12px;opacity:.85}" +
    ".b3-pop{position:absolute;left:0;bottom:calc(100% + 6px);z-index:7;display:grid;gap:6px;min-width:190px;padding:8px 10px;background:var(--ui-card,#fff);border:1px solid var(--ui-line-strong,rgba(0,0,0,.4));border-radius:var(--ui-radius,4px);box-shadow:var(--ui-lift);font:500 12px/1.3 var(--ui-mono,monospace);text-transform:uppercase;letter-spacing:.06em;color:var(--ui-muted,#58564F)}" +
    ".b3-pop label{display:grid;gap:6px}.b3-pop input{width:100%;accent-color:var(--ui-accent,#00793D)}.b3-pop b{color:var(--ui-ink,#1B1B19);font-weight:500}" +
    ".b3-legend{position:absolute;left:0;right:0;bottom:0;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:2px 14px;min-height:30px;padding:5px 8px;border:0;background:transparent;font:400 12px/1.35 var(--ui-mono,monospace);color:var(--ui-muted,#58564F)}" +
    ".b3-legend-main{display:flex;flex-wrap:wrap;align-items:center;gap:2px 14px;min-width:0}.b3-legend-main>span{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}" +
    ".b3-credit{white-space:nowrap}.b3-credit a{color:inherit}" +
    ".b3-tip{position:absolute;z-index:8;pointer-events:none;background:var(--ui-ink,#1B1B19);color:var(--ui-paper,#F1EEE7);font:400 12.5px/1.3 var(--ui-mono,monospace);padding:4px 8px;border-radius:2px;white-space:nowrap;transform:translate(-50%,-130%)}" +
    "@media (max-width:640px){.b3-views .pp-btn{padding:2px 6px}.b3-find{flex-basis:100%}.b3-credit{white-space:normal}}";

  P.mount = function (el, opts) {
    if (!P.supported()) return null;
    opts = opts || {};
    var base = String(opts.base || "").replace(/\/?$/, "/"), theme = opts.theme === "dark" ? "dark" : "light";
    var LAYERS = (opts.layers || P.LAYERS).slice(), START = (opts.start || P.START.filter(function (l) { return LAYERS.indexOf(l) >= 0; })).slice();
    var root = document.createElement("div"); root.className = "b3";
    root.innerHTML = "<style>" + CSS + "</style>" +
      '<div class="b3-stage"><canvas tabindex="0" aria-label="3D body. Drag to turn, scroll or pinch to zoom. Arrow keys turn, plus and minus zoom. Click a part to open it."></canvas><div class="b3-wait" role="status">Loading the 3D body…</div>' +
      '<div class="b3-top"><div class="b3-find">' + icon("search") + '<input class="pp-input" type="search" placeholder="Find a part: lower back, left knee…" aria-label="Find a part of the body" autocomplete="off"><ul class="b3-res" role="listbox" hidden></ul></div>' +
      '<div class="b3-views" role="group" aria-label="View">' + [["front", "Front"], ["back", "Back"], ["left", "Left"], ["right", "Right"], ["reset", "Reset"]].map(function (v) { return '<button type="button" class="pp-btn br sm" data-v="' + v[0] + '"' + (v[0] === "reset" ? ' title="Reset the view"' : "") + ">" + v[1] + "</button>"; }).join("") + "</div></div>" +
      '<div class="b3-layers" role="group" aria-label="Layers">' + LAYERS.map(function (l) {
        return '<span class="b3-lc" data-l="' + l + '"><button type="button" class="pp-chip" data-layer="' + l + '" aria-pressed="' + (START.indexOf(l) >= 0) + '">' + NAMES[l] + '<span class="b3-st"></span></button>' +
          '<button type="button" class="pp-chip b3-more" data-more="' + l + '" aria-expanded="false" aria-label="' + NAMES[l] + ' opacity" title="' + NAMES[l] + ' opacity">' + icon("caret") + "</button>" +
          '<div class="b3-pop" hidden><label>' + NAMES[l] + ' opacity <b class="b3-opv">' + Math.round(DEFAULT_OPACITY[l] * 100) + ' %</b><input type="range" min="0" max="100" value="' + Math.round(DEFAULT_OPACITY[l] * 100) + '" data-op="' + l + '" aria-label="' + NAMES[l] + ' opacity"></label></div></span>';
      }).join("") + "</div>" +
      '<div class="b3-zoom" role="group" aria-label="Zoom"><button type="button" class="pp-btn icon sm" data-z="in" aria-label="Zoom in" title="Zoom in">' + icon("plus") + '</button><button type="button" class="pp-btn icon sm" data-z="out" aria-label="Zoom out" title="Zoom out">' + icon("minus") + "</button></div>" +
      '<div class="b3-tip" hidden></div>' +
      '<div class="b3-legend"><span class="b3-legend-main"></span><span class="b3-credit">Z-Anatomy, after BodyParts3D · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a></span></div></div>';
    el.appendChild(root);
    var $ = function (q) { return root.querySelector(q); }, canvas = $("canvas"), stage = $(".b3-stage"), wait = $(".b3-wait"), tip = $(".b3-tip");
    var V = { el: root, ready: false, layers: {}, parts: null, byName: {}, byNode: {}, sel: null, paint: opts.paint || {}, markers: [], dead: false };
    var T, renderer, scene, cam, controls, mats = {}, hl, markers = null, needs = true, visible = true, raf = 0, fly = null, home = null;
    /* the slow turn: off with reduced motion; held by a chosen view; paused for 5 s after any interaction */
    var ROT = { on: !reduced(), held: false, until: 0, hover: false, last: 0, wake: 0, stopped: false, phase: 0 };
    function turning() { return ROT.on && !ROT.stopped && !ROT.held && !ROT.hover && !fly && visible && !!home; }
    function pause() { ROT.stopped = true; }   // any interaction stops the sway until Reset

    function status(l, text) { var s = root.querySelector('.b3-lc[data-l="' + l + '"] .b3-st'); if (s) s.textContent = text ? " " + text : ""; }
    function draw() { needs = true; if (!raf && visible && !V.dead) raf = requestAnimationFrame(frame); }
    function frame() {
      raf = 0; if (!renderer || V.dead) return;
      var now = performance.now(), dt = ROT.last ? Math.min(500, now - ROT.last) : 0; ROT.last = now;
      if (turning() && dt) { var ph0 = ROT.phase; ROT.phase += dt / SWAY_MS * Math.PI * 2; var dAz = SWAY * (Math.sin(ROT.phase) - Math.sin(ph0)); var off = cam.position.clone().sub(controls.target); off.applyAxisAngle(new T.Vector3(0, 1, 0), dAz); cam.position.copy(controls.target).add(off); needs = true; }
      if (fly) { var k = Math.min(1, (performance.now() - fly.t0) / fly.ms), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        cam.position.lerpVectors(fly.p0, fly.p1, e); controls.target.lerpVectors(fly.c0, fly.c1, e); if (k >= 1) fly = null; needs = true; }
      if (controls.update() || needs || fly) { renderer.render(scene, cam); needs = false; }
      // one frame queued at most: moving the camera fires the controls' change event, which may already have queued one
      if (fly || turning()) { if (!raf) raf = requestAnimationFrame(frame); } else ROT.last = 0;
      if (markers) markers.children.forEach(function (m) { if (m.userData.billboard) m.quaternion.copy(cam.quaternion); });
    }
    /* V2.9.1: on a phone the find box and views on top and the Muscles / Skeleton / Organs chips below cover part of
       the stage, so the camera stands further back there and the whole body fits clear of them */
    /* V2.9.9 (DECISIONS "A bigger body"): the camera distance comes from the free part of the stage. On a wide stage the
       find box, the views and the layer chips sit at the sides, so the body may use the whole height above the legend;
       on a narrow one (a phone) it fits the band between the controls on top and the chips below, and is centred in it.
       The body's width is checked too, so a short wide box or a tall narrow one never cuts it off. */
    function frameFor(s) {
      var w = stage.clientWidth || 800, h = stage.clientHeight || 600, sr = stage.getBoundingClientRect();
      var topEl = $(".b3-top"), layEl = $(".b3-layers"), legEl = $(".b3-legend");
      var leg = legEl ? legEl.offsetHeight || 30 : 30, top, bot;
      if (w >= 640) { top = 10; bot = leg + 8; }
      else {
        top = topEl ? topEl.getBoundingClientRect().bottom - sr.top + 6 : 56;
        bot = layEl ? sr.bottom - layEl.getBoundingClientRect().top + 6 : leg + 44;
      }
      top = Math.max(0, Math.min(top, h * 0.3)); bot = Math.max(0, Math.min(bot, h * 0.35));
      var free = Math.max(h * 0.4, h - top - bot), t = Math.tan(cam.fov * Math.PI / 360);
      var visH = Math.max(s.y / (free * 0.95 / h), Math.max(s.x, s.z) * 1.15 / (w / h));   // world height the stage shows
      return { d: visH / (2 * t), dy: (top - bot) / 2 * visH / h };
    }
    function size() { var w = stage.clientWidth, h = stage.clientHeight; if (!renderer || !w || !h) return; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); draw(); }
    function material(l) {
      var m = new T.MeshStandardMaterial({ color: BASE_COLOR[theme][l], roughness: ROUGH[l] || 0.8, metalness: 0, side: T.DoubleSide });
      m.userData.layer = l; return m;
    }
    function layersState() { var o = {}; Object.keys(V.layers).forEach(function (l) { o[l] = { on: !!V.layers[l].on, opacity: V.layers[l].opacity }; }); return o; }
    function applyOpacity(l) {
      var L = V.layers[l]; if (!L || !L.mat) return; var o = L.opacity;
      [L.mat].concat(L.extra || []).forEach(function (m) { m.transparent = o < 0.999; m.opacity = o; m.depthWrite = o > 0.6; m.needsUpdate = true; });
      L.group.renderOrder = l === "outer" ? 3 : l === "muscles" ? 2 : 1;
      draw();
    }
    function loadLayer(l) {
      var L = V.layers[l]; if (L && L.group) return Promise.resolve(L);
      if (L && L.loading) return L.loading;
      L = V.layers[l] = V.layers[l] || { opacity: DEFAULT_OPACITY[l], on: false };
      status(l, "…");
      L.loading = V.loader.loadAsync(base + l + ".glb").then(function (g) {
        L.group = g.scene; L.mat = mats[l] = material(l); L.meshes = [];
        g.scene.traverse(function (o) { if (o.isMesh) { o.material = L.mat; o.userData.layer = l; o.userData.base = L.mat; L.meshes.push(o); V.byNode[o.name] = o; } });
        scene.add(g.scene); L.group.visible = L.on; applyOpacity(l); applyPaint(l); status(l, ""); setMarkers(V.markers); return L;
      }, function (e) { status(l, "(could not load)"); L.loading = null; throw e; });
      return L.loading;
    }
    function setLayer(l, on) {
      var L = V.layers[l] = V.layers[l] || { opacity: DEFAULT_OPACITY[l], on: false }; L.on = on;
      var chip = root.querySelector('.pp-chip[data-layer="' + l + '"]'); if (chip) chip.setAttribute("aria-pressed", String(!!on));
      if (opts.onLayers) opts.onLayers(layersState());
      if (on) return loadLayer(l).then(function (x) { x.group.visible = x.on; draw(); return x; });
      if (L.group) L.group.visible = false;
      if (V.sel && V.sel.userData.layer === l) select(null);
      draw(); return Promise.resolve(L);
    }
    /* colours for single parts (training load, notes): one material per colour, shared by the parts that use it */
    function applyPaint(l) {
      var L = V.layers[l]; if (!L || !L.meshes) return; var p = (V.paint && V.paint[l]) || {}, kp = {}, cache = {}; L.extra = [];
      Object.keys(p).forEach(function (n) { if (n !== "*") kp[key(n)] = p[n]; });
      L.meshes.forEach(function (o) {
        var c = (kp[o.name] || p["*"] || {}).color;
        if (!c) { o.userData.base = L.mat; }
        else { var gl = (kp[o.name] || p["*"] || {}).glow || 0, ck = c + "|" + gl;   // load colours look lit, not painted: a little of their own light, more for "high"
          if (!cache[ck]) { cache[ck] = L.mat.clone(); cache[ck].color.set(c); if (cache[ck].emissive) { cache[ck].emissive.set(c); cache[ck].emissiveIntensity = 0.1 + 0.32 * gl; } L.extra.push(cache[ck]); } o.userData.base = cache[ck]; }
        if (o !== V.sel) o.material = o.userData.base;
      });
      applyOpacity(l);
    }
    function partOf(o) { var p = V.parts && V.parts[o.name]; return { node: p ? p.node : o.name, name: p ? p.name : o.name.replace(/_/g, " "), layer: o.userData.layer, side: p ? p.side : null, center: p ? p.center : null }; }
    function select(o, quiet, point) {
      if (V.sel) V.sel.material = V.sel.userData.base;
      V.sel = o || null;
      if (o) { hl.opacity = Math.max(0.5, V.layers[o.userData.layer].opacity); hl.transparent = hl.opacity < 1; o.material = hl; }
      draw(); if (!quiet && opts.onSelect) opts.onSelect(o ? partOf(o) : null, point || null);
    }
    function boxOf(objs) { var b = new T.Box3(); objs.forEach(function (o) { b.expandByObject(o); }); return b; }
    function flyTo(box, pad) {
      var c = box.getCenter(new T.Vector3()), s = box.getSize(new T.Vector3()), r = Math.max(s.x, s.y, s.z, 0.12) * (pad || 1.8);
      var dir = cam.position.clone().sub(controls.target).normalize(), dist = r / Math.tan(cam.fov * Math.PI / 360);
      var p1 = c.clone().add(dir.multiplyScalar(Math.max(dist, 0.35)));
      if (reduced()) { cam.position.copy(p1); controls.target.copy(c); controls.update(); draw(); return; }
      fly = { t0: performance.now(), ms: 650, p0: cam.position.clone(), p1: p1, c0: controls.target.clone(), c1: c }; draw();
    }
    /* a very soft, flat shadow ellipse under the feet, like a model on its base (the only thing that anchors the body) */
    var floor = null;
    function addFloor(c, y) {
      var cv = document.createElement("canvas"); cv.width = cv.height = 128; var g = cv.getContext("2d"), rg = g.createRadialGradient(64, 64, 4, 64, 64, 64);
      rg.addColorStop(0, "rgba(0,0,0,1)"); rg.addColorStop(0.45, "rgba(0,0,0,.55)"); rg.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
      var tex = new T.CanvasTexture(cv), mat = new T.MeshBasicMaterial({ map: tex, color: 0x000000, transparent: true, opacity: theme === "dark" ? 0.55 : 0.24, depthWrite: false });
      floor = new T.Mesh(new T.PlaneGeometry(0.62, 0.42), mat); floor.rotation.x = -Math.PI / 2; floor.position.set(c.x, y + 0.002, c.z); floor.renderOrder = 0; scene.add(floor);
    }
    function homeDir() { return new T.Vector3(Math.sin(AZIM) * Math.cos(ELEV), Math.sin(ELEV), Math.cos(AZIM) * Math.cos(ELEV)); }
    function view(v) {
      if (!home) return;
      ROT.held = v !== "reset"; ROT.until = 0; if (v === "reset") { ROT.stopped = false; ROT.phase = 0; } else ROT.stopped = true;
      var c = v === "reset" ? home.c.clone() : controls.target.clone(), d = v === "reset" ? home.d : cam.position.distanceTo(controls.target);
      var dir = v === "reset" ? homeDir().toArray() : { front: [0, 0, 1], back: [0, 0, -1], left: [1, 0, 0], right: [-1, 0, 0] }[v];
      var p1 = c.clone().add(new T.Vector3(dir[0], dir[1], dir[2]).multiplyScalar(d));
      if (reduced()) { cam.position.copy(p1); controls.target.copy(c); controls.update(); draw(); return; }
      fly = { t0: performance.now(), ms: 500, p0: cam.position.clone(), p1: p1, c0: controls.target.clone(), c1: c }; draw();
    }

    /* ---------- markers: a solid dot the body can hide, and a faint dot always on top ---------- */
    var surfRay = null;
    function surfaceOf(m) {
      // a pin without its own point: put it on the part's surface, facing front (or back for parts behind the midline)
      var o = m.node ? V.byNode[key(m.node)] : null; if (!o || !m.point) return m.point;
      var c = new T.Vector3(m.point[0], m.point[1], m.point[2]), dir = new T.Vector3(0, 0, c.z < -0.02 ? -1 : 1);
      surfRay = surfRay || new T.Raycaster(); o.updateMatrixWorld(true);
      surfRay.set(c.clone().add(dir.clone().multiplyScalar(0.6)), dir.clone().negate());
      var h = surfRay.intersectObject(o, false)[0];
      return h ? h.point.add(dir.multiplyScalar(0.002)).toArray() : m.point;
    }
    /* V2.9.2: the muscle layer is the body's surface. A marker with surface: { dir } (a muscle note without its own
       clicked point) sits where the muscle layer ends on the outside: from the part's centre, rays go along dir (a
       small cone around it), or all round when dir is null; along each ray the first hit that is followed by a gap of
       more than 2.5 cm (or by nothing) is the outside; the nearest one wins. So a note on the inner thigh sits on the
       skin side of the inner thigh, never between the legs on the other thigh, and never on a bone or an organ. */
    function outsideOf(m) {
      var L = V.layers.muscles; if (!L || !L.group || !m.point) return null;
      var ck = m.node + "|" + (m.surface.dir ? m.surface.dir.join(",") : "-") + "|" + m.point.join(",");
      V.surfCache = V.surfCache || {}; if (V.surfCache[ck]) return V.surfCache[ck];
      var c = new T.Vector3(m.point[0], m.point[1], m.point[2]), dirs = [], d0 = null;
      if (m.surface.dir) {
        d0 = new T.Vector3(m.surface.dir[0], m.surface.dir[1], m.surface.dir[2]).normalize(); dirs.push(d0);
        var up = Math.abs(d0.y) > 0.9 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0), a1 = new T.Vector3().crossVectors(d0, up).normalize(), a2 = new T.Vector3().crossVectors(d0, a1).normalize();
        [[a1, 1], [a1, -1], [a2, 1], [a2, -1]].forEach(function (q) { dirs.push(d0.clone().add(q[0].clone().multiplyScalar(0.35 * q[1])).normalize()); });
      } else for (var i = 0; i < 16; i++) { var t = i / 16 * Math.PI * 2; [0, 0.5, -0.5].forEach(function (y) { dirs.push(new T.Vector3(Math.cos(t), y, Math.sin(t)).normalize()); }); }
      surfRay = surfRay || new T.Raycaster(); L.group.updateMatrixWorld(true);
      var best = null, bd = 1e9;
      dirs.forEach(function (d, i) {
        surfRay.set(c, d); surfRay.far = 0.35;
        var hits = surfRay.intersectObject(L.group, true).filter(function (h) { return h.object.isMesh; }); if (!hits.length) return;
        var exit = null; for (var k = 0; k < hits.length && !exit; k++) if (k === hits.length - 1 || hits[k + 1].distance - hits[k].distance > 0.025) exit = hits[k];
        var sc = exit.distance * (d0 && i ? 1.25 : 1);   // with a direction, the straight ray is preferred
        if (sc < bd) { bd = sc; best = exit.point.clone().add(d.clone().multiplyScalar(0.004)); }
      });
      var r = best ? best.toArray().map(function (v) { return Math.round(v * 10000) / 10000; }) : null;
      surfRay.far = Infinity; if (r) V.surfCache[ck] = r; return r;
    }
    function setMarkers(list) {
      V.markers = list || []; if (!markers) return;
      while (markers.children.length) { var c = markers.children.pop(); c.material.dispose(); }
      /* pins keep their shapes, so they never read as muscle load: pain a filled dot, watch a ring (always facing you),
         medical a small square block, cleared a small grey dot; each with a paper-coloured rim */
      if (!V.markerGeo) V.markerGeo = { dot: new T.SphereGeometry(0.012, 16, 12), rimDot: new T.SphereGeometry(0.0155, 16, 12), ring: new T.TorusGeometry(0.011, 0.0035, 8, 24), rimRing: new T.TorusGeometry(0.011, 0.0065, 8, 24), box: new T.BoxGeometry(0.019, 0.019, 0.019), rimBox: new T.BoxGeometry(0.025, 0.025, 0.025) };
      var G = V.markerGeo, SHAPES = { pain: ["dot", "rimDot"], watch: ["ring", "rimRing"], medical: ["box", "rimBox"], cleared: ["dot", "rimDot"] };
      V.markers.forEach(function (m) {
        if (!m.point || m.point.length !== 3) return;
        var at = m.onCenter ? (m.surface && outsideOf(m)) || surfaceOf(m) : m.point, sh = SHAPES[m.shape] || SHAPES.pain, col = m.color || "#B23A26", small = m.shape === "cleared" ? 0.7 : 1;
        var parts = [[G[sh[0]], { color: col, depthTest: false, depthWrite: false, transparent: true, opacity: 0.22 }, false],      // faint, always on top
          [G[sh[1]], { color: m.rim || "#FBF9F4", depthTest: true, depthWrite: false }, true],                                     // the rim, hidden behind the body
          [G[sh[0]], { color: col, depthTest: true, depthWrite: false }, true]];                                                     // the solid pin
        parts.forEach(function (p, i) { var s = new T.Mesh(p[0], new T.MeshBasicMaterial(p[1])); s.position.set(at[0], at[1], at[2]); s.scale.setScalar(small); s.renderOrder = 10 + i; s.userData.marker = m; s.userData.solid = i === 2; s.userData.billboard = sh[0] === "ring"; if (s.userData.billboard && cam) s.quaternion.copy(cam.quaternion); markers.add(s); });
      });
      draw();
    }
    /* is something of the body between the camera and this point? (used for clicks and the hover tip) */
    var occRay = null;
    function hiddenBehind(p) {
      occRay = occRay || new T.Raycaster(); var from = cam.position.clone(), to = p.clone().sub(from), dist = to.length();
      occRay.set(from, to.normalize()); occRay.far = dist - 0.015;
      var objs = []; Object.keys(V.layers).forEach(function (l) { var L = V.layers[l]; if (L.on && L.group && L.opacity > 0.6) objs.push(L.group); });
      return occRay.intersectObjects(objs, true).some(function (h) { return h.object.isMesh; });
    }
    function pickMarker(e) {
      if (!markers || !markers.children.length) return null; ray = ray || new T.Raycaster(); ptr = ptr || new T.Vector2();
      var r = canvas.getBoundingClientRect(); ptr.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(ptr, cam);
      // a marker is small: also count a click just beside it (about 12 px); a marker behind the body does not count
      var best = null, bd = 1e9; markers.children.forEach(function (s) { if (!s.userData.solid) return; var p = s.position.clone().project(cam), dx = (p.x - ptr.x) * r.width / 2, dy = (p.y - ptr.y) * r.height / 2, d = Math.hypot(dx, dy); if (p.z < 1 && d < 12 && d < bd && !hiddenBehind(s.position)) { bd = d; best = s; } });
      return best ? best.userData.marker : null;
    }

    /* ---------- search ---------- */
    function search(text) {
      var q = String(text || "").toLowerCase().trim(); if (!q || !V.parts) return [];
      var side = /\bleft\b/.test(q) ? "left" : /\bright\b/.test(q) ? "right" : null, bare = q.replace(/\b(left|right|my|the)\b/g, " ").replace(/\s+/g, " ").trim();
      var re = null; WORDS.forEach(function (w) { if (!re && w[0].test(bare)) re = w[1]; });
      var list = Object.keys(V.parts).map(function (k) { return V.parts[k]; }).filter(function (p) {
        if (LAYERS.indexOf(p.layer) < 0) return false;
        if (side && p.side && p.side !== side) return false;
        var n = p.name.toLowerCase(); return re ? re.test(n) : bare.split(" ").every(function (w) { return n.indexOf(w) >= 0; });
      });
      var score = function (p) { var n = p.name.toLowerCase(); return (n.indexOf(bare) === 0 ? 0 : 1) + (p.layer === "outer" ? 3 : 0) + n.length / 200; };
      return list.sort(function (a, b) { return score(a) - score(b); }).slice(0, 40);
    }
    function goTo(list) {
      if (!list.length) return Promise.resolve(false);
      var layers = {}; list.forEach(function (p) { layers[p.layer] = 1; });
      return Promise.all(Object.keys(layers).map(function (l) { return setLayer(l, true); })).then(function () {
        var objs = list.map(function (p) { return V.byNode[key(p.node)]; }).filter(Boolean); if (!objs.length) return false;
        if (V.layers.outer && V.layers.outer.on && !layers.outer) { V.layers.outer.opacity = Math.min(V.layers.outer.opacity, 0.25); syncSlider("outer"); applyOpacity("outer"); }
        ROT.held = true; select(objs[0]); flyTo(boxOf(objs), list.length > 1 ? 1.3 : 2.2); return true;
      });
    }
    function syncSlider(l) { var s = root.querySelector('input[data-op="' + l + '"]'); if (s) { s.value = Math.round(V.layers[l].opacity * 100); var b = s.parentNode.querySelector(".b3-opv"); if (b) b.textContent = s.value + " %"; } }
    var res = $(".b3-res"), find = $(".b3-find input"), hits = [], hi = -1;
    var LNAME = { outer: "outer body", muscles: "muscle", skeleton: "bone or joint", organs: "organ" };
    function showResults() {
      hits = search(find.value); hi = hits.length ? 0 : -1;
      if (!find.value.trim()) { res.hidden = true; return; }
      res.innerHTML = hits.length ? hits.slice(0, 12).map(function (p, i) { return '<li><button type="button" role="option" data-i="' + i + '" aria-selected="' + (i === hi) + '"><span>' + esc(p.name) + "</span><small>" + esc(LNAME[p.layer] || p.layer) + "</small></button></li>"; }).join("") : '<li><button type="button" disabled><span>Nothing found</span></button></li>';
      res.hidden = false;
    }
    find.addEventListener("input", showResults);
    find.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (!hits.length) return; hi = (hi + (e.key === "ArrowDown" ? 1 : -1) + Math.min(hits.length, 12)) % Math.min(hits.length, 12); [].forEach.call(res.querySelectorAll("button[data-i]"), function (b) { b.setAttribute("aria-selected", String(+b.dataset.i === hi)); }); }
      else if (e.key === "Enter") { e.preventDefault(); var all = /\b(knee|back|shoulder|hip|neck|spine|elbow|wrist|ankle|foot|hand|chest|thigh|calf|abs|abdomen)\b/.test(find.value.toLowerCase()); goTo(all ? hits.slice(0, 12) : hits.slice(Math.max(hi, 0), Math.max(hi, 0) + 1)); res.hidden = true; }
      else if (e.key === "Escape") { res.hidden = true; }
    });
    res.addEventListener("click", function (e) { var b = e.target.closest("button[data-i]"); if (!b) return; goTo([hits[+b.dataset.i]]); res.hidden = true; });
    find.addEventListener("blur", function () { setTimeout(function () { res.hidden = true; }, 200); });

    /* ---------- controls on the canvas ---------- */
    function closePops(except) { [].forEach.call(root.querySelectorAll(".b3-pop"), function (p) { if (p !== except) { p.hidden = true; var m = p.parentNode.querySelector(".b3-more"); if (m) m.setAttribute("aria-expanded", "false"); } }); }
    function openPop(l) { var lc = root.querySelector('.b3-lc[data-l="' + l + '"]'), p = lc && lc.querySelector(".b3-pop"); if (!p) return; var open = p.hidden; closePops(p); p.hidden = !open; lc.querySelector(".b3-more").setAttribute("aria-expanded", String(open)); if (open) { syncSlider(l); p.querySelector("input").focus(); } }
    var longT = 0, longDone = false;
    root.addEventListener("pointerdown", function (e) { var c = e.target.closest && e.target.closest(".pp-chip[data-layer]"); if (!c) return; longDone = false; clearTimeout(longT); longT = setTimeout(function () { longDone = true; openPop(c.dataset.layer); }, 550); });
    ["pointerup", "pointerleave", "pointercancel"].forEach(function (t) { root.addEventListener(t, function () { clearTimeout(longT); }); });
    root.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) { if (!e.target.closest(".b3-pop")) closePops(); return; }
      if (b.dataset.layer) { if (longDone) { longDone = false; return; } setLayer(b.dataset.layer, b.getAttribute("aria-pressed") !== "true"); return; }
      if (b.dataset.more) { openPop(b.dataset.more); return; }
      if (!renderer) return;
      if (b.dataset.v) view(b.dataset.v);
      if (b.dataset.z) { pause(); var d = cam.position.clone().sub(controls.target), k = b.dataset.z === "in" ? 0.8 : 1.25, n = d.length() * k; if (n > controls.minDistance && n < controls.maxDistance) { cam.position.copy(controls.target).add(d.multiplyScalar(k)); draw(); } }
    });
    root.addEventListener("keydown", function (e) { if (e.key === "Escape" && e.target.closest && e.target.closest(".b3-pop")) { var l = e.target.closest(".b3-lc").dataset.l; closePops(); root.querySelector('.b3-more[data-more="' + l + '"]').focus(); } });
    root.addEventListener("input", function (e) {
      var l = e.target.dataset.op; if (!l) return; var L = V.layers[l] = V.layers[l] || { opacity: 1, on: false };
      L.opacity = (+e.target.value) / 100; var b = e.target.parentNode.querySelector(".b3-opv"); if (b) b.textContent = e.target.value + " %";
      applyOpacity(l); if (V.sel && V.sel.userData.layer === l) select(V.sel, true); if (opts.onLayers) opts.onLayers(layersState());
    });

    /* ---------- start ---------- */
    loadLib().then(function (L) {
      if (V.dead) return;
      T = L.THREE;
      renderer = new T.WebGLRenderer({ canvas: canvas, antialias: (window.devicePixelRatio || 1) < 2, alpha: true, powerPreference: "high-performance" });
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); renderer.setClearColor(0x000000, 0);   // fully transparent: the page shows through
      scene = new T.Scene(); scene.background = null; cam = new T.PerspectiveCamera(30, 1, 0.01, 50);
      scene.add(new T.HemisphereLight(0xffffff, 0x444444, 2.1)); var keyLight = new T.DirectionalLight(0xffffff, 1.6); keyLight.position.set(1.5, 2.5, 3); scene.add(keyLight); /* rim light: from behind and above, so the body's edge catches light and it lifts off the page (depth pass) */
      var rim = new T.DirectionalLight(0xffffff, 1.9); rim.position.set(-1.6, 3.2, -3); scene.add(rim); var rim2 = new T.DirectionalLight(0xffffff, 0.8); rim2.position.set(2.4, 2.2, -2.6); scene.add(rim2);
      controls = new L.OrbitControls(cam, canvas); controls.enableDamping = !reduced(); controls.dampingFactor = 0.12; controls.minDistance = 0.25; controls.maxDistance = 7; controls.enablePan = true; controls.screenSpacePanning = true; controls.keys = {};
      controls.addEventListener("change", draw); controls.addEventListener("start", pause);
      hl = new T.MeshStandardMaterial({ color: SELECTED[theme], emissive: HIGHLIGHT[theme], emissiveIntensity: 0.25, roughness: 0.6, side: T.DoubleSide });
      markers = new T.Group(); scene.add(markers); setMarkers(V.markers);
      var draco = new L.DRACOLoader().setDecoderPath(THREE_URL + "examples/jsm/libs/draco/gltf/");
      V.loader = new L.GLTFLoader().setDRACOLoader(draco);
      size();
      return Promise.all(START.map(function (l) { return setLayer(l, true); })).then(function (loaded) {
        var b = boxOf(loaded.map(function (x) { return x.group; })), c = b.getCenter(new T.Vector3()), s = b.getSize(new T.Vector3()), knees = opts.frame === "knees", d;
        if (knees) { d = s.y / Math.tan(cam.fov * Math.PI / 360) * 0.42; c.y += s.y * 0.15; }   // V2.9.6 (Home): head to knees, the box sized once by the page
        else { var fr = frameFor(s); d = fr.d; c.y += fr.dy; }   // V2.9.9: the body fills the free part of its box
        home = { c: c, d: d, floor: b.min.y }; cam.position.copy(c.clone().add(homeDir().multiplyScalar(d))); controls.target.copy(c); controls.update();
        addFloor(c, b.min.y);
        wait.hidden = true; V.ready = true; draw();
        fetch(base + "parts.json").then(function (r) { return r.json(); }).then(function (j) { var m = {}; (j.parts || []).forEach(function (p) { m[key(p.node)] = p; V.byName[p.name] = p; }); V.parts = m; if (find.value) showResults(); if (opts.onParts) opts.onParts(); });
        if (opts.onReady) opts.onReady(V);
      });
    }).catch(function (e) { wait.textContent = "The 3D body could not load. Check your connection; the 2D figure still works."; if (opts.onError) opts.onError(e); });

    /* clicking a part: a press and release without dragging; a see-through layer is skipped */
    var down = null, ray = null, ptr = null;
    canvas.addEventListener("pointerdown", function (e) { down = { x: e.clientX, y: e.clientY, t: performance.now() }; closePops(); pause(); });
    canvas.addEventListener("wheel", function () { pause(); }, { passive: true });
    canvas.addEventListener("pointerup", function () { pause(); });
    function pick(e) {
      if (!renderer) return null;
      ray = ray || new T.Raycaster(); ptr = ptr || new T.Vector2();
      var r = canvas.getBoundingClientRect(); ptr.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(ptr, cam);
      var objs = []; Object.keys(V.layers).forEach(function (l) { var L = V.layers[l]; if (L.on && L.group && L.opacity > (l === "outer" ? 0.6 : 0.15)) objs.push(L.group); });
      var hit = ray.intersectObjects(objs, true).filter(function (h) { return h.object.isMesh; })[0];
      return hit || null;
    }
    canvas.addEventListener("pointerup", function (e) {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6 || performance.now() - down.t > 600) { down = null; return; }
      down = null; var mk = pickMarker(e); if (mk) { if (opts.onMarker) opts.onMarker(mk); return; }
      var h = pick(e); select(h ? h.object : null, false, h ? h.point.toArray().map(function (v) { return Math.round(v * 10000) / 10000; }) : null);
    });
    var tipT = 0;
    canvas.addEventListener("pointermove", function (e) {
      if (e.pointerType !== "mouse" || e.buttons) { tip.hidden = true; return; }
      clearTimeout(tipT); tipT = setTimeout(function () { var mk = pickMarker(e), h = mk ? null : pick(e); ROT.hover = !!(mk || h); if (ROT.hover) pause(); if (!mk && !h) { tip.hidden = true; draw(); return; } var r = stage.getBoundingClientRect(); tip.textContent = mk ? (mk.label || "Note") : partOf(h.object).name; tip.style.left = (e.clientX - r.left) + "px"; tip.style.top = (e.clientY - r.top) + "px"; tip.hidden = false; }, 120);
    });
    canvas.addEventListener("pointerleave", function () { tip.hidden = true; if (ROT.hover) { ROT.hover = false; pause(); } });
    canvas.addEventListener("keydown", function (e) {
      if (!renderer) return; var k = e.key, a = 0.12; pause();
      if (k === "ArrowLeft" || k === "ArrowRight") { var off = cam.position.clone().sub(controls.target); off.applyAxisAngle(new T.Vector3(0, 1, 0), k === "ArrowLeft" ? -a : a); cam.position.copy(controls.target).add(off); }
      else if (k === "ArrowUp" || k === "ArrowDown") { var off2 = cam.position.clone().sub(controls.target), axis = new T.Vector3().crossVectors(off2, cam.up).normalize(); off2.applyAxisAngle(axis, k === "ArrowUp" ? a : -a); cam.position.copy(controls.target).add(off2); }
      else if (k === "+" || k === "=") cam.position.copy(controls.target).add(cam.position.clone().sub(controls.target).multiplyScalar(0.85));
      else if (k === "-" || k === "_") cam.position.copy(controls.target).add(cam.position.clone().sub(controls.target).multiplyScalar(1.18));
      else if (k === "Escape") select(null);
      else return;
      e.preventDefault(); draw();
    });
    /* stop drawing when nobody can see it */
    var io = window.IntersectionObserver ? new IntersectionObserver(function (en) { visible = en[0].isIntersecting && !document.hidden; if (visible) draw(); }) : null;
    if (io) io.observe(stage);
    var onVis = function () { visible = !document.hidden; ROT.last = 0; if (visible) draw(); };
    document.addEventListener("visibilitychange", onVis);
    var legendEl = root.querySelector(".b3-legend"), legendH = function () { stage.style.setProperty("--b3-lh", legendEl.offsetHeight + "px"); };
    var ro = window.ResizeObserver ? new ResizeObserver(function () { size(); legendH(); }) : null; if (ro) { ro.observe(stage); ro.observe(legendEl); }

    V.select = function (node) { var o = node ? V.byNode[key(node)] : null; if (o) { ROT.held = true; select(o, true); flyTo(boxOf([o]), 2.2); } else select(null, true); };
    V.fly = function (nodes) { var objs = (nodes || []).map(function (n) { return V.byNode[key(n)]; }).filter(Boolean); if (objs.length) flyTo(boxOf(objs), 1.4); };
    V.goTo = function (list) { return goTo(list); };
    V.part = function (node) { return V.parts ? V.parts[key(node)] || null : null; };
    V.nodeOf = function (name) { var p = V.byName[name]; return p ? p.node : null; };
    V.goToNode = function (node) { var p = V.part(node); return p ? goTo([p]) : Promise.resolve(false); };
    V.setMarkers = setMarkers;
    V.setLegend = function (h) { var m = root.querySelector(".b3-legend-main"); if (m) m.innerHTML = h || ""; legendH(); };
    V.hiddenBehind = function (pt) { return !!(T && cam) && hiddenBehind(new T.Vector3(pt[0], pt[1], pt[2])); };
    V.screenOf = function (pt) { if (!cam) return null; var v = new T.Vector3(pt[0], pt[1], pt[2]).project(cam), r = canvas.getBoundingClientRect(); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height }; };   // page point of a 3D point (tests, labels)
    V.surfaceOf = function (m) { return T ? outsideOf(m) : null; };   // V2.9.2 (tests)
    V.markerAt = function (id) { var s = markers && markers.children.filter(function (x) { return x.userData.solid && x.userData.marker.id === id; })[0]; return s ? s.position.toArray() : null; };
    V.search = search;
    V.setLayer = setLayer;
    V.setPaint = function (p) { V.paint = p || {}; Object.keys(V.layers).forEach(applyPaint); draw(); };
    V.setTheme = function (t) {
      theme = t === "dark" ? "dark" : "light";
      if (!T) return;
      Object.keys(V.layers).forEach(function (l) { var L = V.layers[l]; if (L.mat) { L.mat.color.set(BASE_COLOR[theme][l]); applyPaint(l); } });
      hl.color.set(SELECTED[theme]); hl.emissive.set(HIGHLIGHT[theme]); if (floor) floor.material.opacity = theme === "dark" ? 0.55 : 0.24; draw();
    };
    V.state = function () { var o = {}; Object.keys(V.layers).forEach(function (l) { o[l] = { on: !!V.layers[l].on, loaded: !!V.layers[l].group, opacity: V.layers[l].opacity }; }); return { rot: { on: ROT.on, held: ROT.held, hover: ROT.hover, wait: Math.max(0, Math.round(ROT.until - performance.now())), turning: turning() }, ready: V.ready, layers: o, sel: V.sel ? partOf(V.sel).node : null, markers: markers ? markers.children.filter(function (x) { return x.userData.solid; }).length : 0, parts: V.parts ? Object.keys(V.parts).length : 0, cam: cam ? cam.position.toArray().map(function (v) { return Math.round(v * 100) / 100; }) : null }; };
    V.destroy = function () { V.dead = true; clearTimeout(ROT.wake); cancelAnimationFrame(raf); if (io) io.disconnect(); if (ro) ro.disconnect(); document.removeEventListener("visibilitychange", onVis); if (renderer) renderer.dispose(); root.remove(); };
    return V;
  };
})();
