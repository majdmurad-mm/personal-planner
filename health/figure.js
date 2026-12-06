/* The body figure for the Health "Body" page: one layered SVG, front and back views, drawn from the shapes below
   (original artwork for this planner, no third-party paths). Every drawn region carries the id of a region in
   shared/body_regions.js, the same list the database (body_regions) and the connector use.

   PPBodyFigure.render(host, opts) → controller
     opts.layer   'muscle' | 'skeleton' | 'organ'   (V2.9.2: the outer layer is archived)
     opts.lang    'en' | 'ar'
     opts.paint   { regionId: { tone: 'good'|'watch'|'pain'|'cleared'|'load', level: 0..1, highlight: bool, count: n } }
     opts.views   ['f', 'b'] (both, default) or one of them
     opts.onSelect(regionId), opts.onHover(regionId | null)
   controller.update(opts) re-paints without re-drawing; controller.focus(regionId).

   Geometry: viewBox 0 0 200 440 per view. Sided shapes are drawn once for the viewer's left half and mirrored.
   In the front view the viewer's left is the body's RIGHT; in the back view it is the body's LEFT. */
(function (root) {
  var R = root.PPBodyRegions;
  var NS = "http://www.w3.org/2000/svg";
  var f = function (n) { return Math.round(n * 100) / 100; };

  // ---- shape primitives (return SVG path data) ----
  function ell(cx, cy, rx, ry) { return "M" + f(cx - rx) + "," + f(cy) + "a" + rx + "," + ry + " 0 1,0 " + f(2 * rx) + ",0a" + rx + "," + ry + " 0 1,0 " + f(-2 * rx) + ",0Z"; }
  function circ(cx, cy, r) { return ell(cx, cy, r, r); }
  function cap(x1, y1, r1, x2, y2, r2) { // tapered capsule along a line, for limbs and long bones
    var dx = x2 - x1, dy = y2 - y1, L = Math.sqrt(dx * dx + dy * dy) || 1, nx = -dy / L, ny = dx / L;
    return "M" + f(x1 + r1 * nx) + "," + f(y1 + r1 * ny) + "L" + f(x2 + r2 * nx) + "," + f(y2 + r2 * ny) +
      "A" + r2 + "," + r2 + " 0 0,0 " + f(x2 - r2 * nx) + "," + f(y2 - r2 * ny) + "L" + f(x1 - r1 * nx) + "," + f(y1 - r1 * ny) +
      "A" + r1 + "," + r1 + " 0 0,0 " + f(x1 + r1 * nx) + "," + f(y1 + r1 * ny) + "Z";
  }
  function rr(x, y, w, h, r) { return "M" + (x + r) + "," + y + "h" + (w - 2 * r) + "a" + r + "," + r + " 0 0 1 " + r + "," + r + "v" + (h - 2 * r) + "a" + r + "," + r + " 0 0 1 " + -r + "," + r + "h" + -(w - 2 * r) + "a" + r + "," + r + " 0 0 1 " + -r + "," + -r + "v" + -(h - 2 * r) + "a" + r + "," + r + " 0 0 1 " + r + "," + -r + "Z"; }

  // ---- the silhouette, shared by every layer ----
  var TORSO = "M64,88Q100,78 136,88L133,150Q126,190 129,214L132,240Q100,254 68,240L71,214Q74,190 67,150Z";
  var LIMB = { // viewer-left limb segments (mirrored for the other side)
    upperArm: [56, 100, 9, 51, 160, 7], forearm: [50, 168, 7, 45, 228, 5], thigh: [84, 242, 15.5, 86, 322, 10], shin: [86, 336, 9.5, 88, 404, 6],
  };
  var SILHOUETTE = [ell(100, 40, 21, 25), rr(90, 58, 20, 26, 4), TORSO, circ(60, 95, 10),
    cap.apply(null, LIMB.upperArm), circ(50, 164, 7.4), cap.apply(null, LIMB.forearm), ell(42, 250, 6.5, 13),
    cap.apply(null, LIMB.thigh), circ(86, 330, 10), cap.apply(null, LIMB.shin), ell(86, 421, 8.5, 7)];
  var SIL_SIDED = [3, 4, 5, 6, 7, 8, 9, 10, 11]; // indexes above that exist on both sides

  // ---- region shapes per layer and view. S = sided (viewer-left geometry), U = unsided (absolute geometry) ----
  // each entry: [part, kind 'S'|'U', [path, path, ...]]
  var V = {};
  var spine = [], y;
  for (var i = 1; i <= 7; i++) { y = 62 + (i - 1) * 3; spine.push(["c" + i, "U", [rr(95.5, y, 9, 2.5, 1)]]); }
  for (i = 1; i <= 12; i++) { y = 86 + (i - 1) * 7.6; spine.push(["t" + i, "U", [rr(94, y, 12, 6.4, 2)]]); }
  for (i = 1; i <= 5; i++) { y = 180.5 + (i - 1) * 7.4; spine.push(["l" + i, "U", [rr(93, y, 14, 6.4, 2.2)]]); }
  var SECTION = { cervical: [62, 83], thoracic: [86, 177], lumbar: [180, 217] };
  Object.keys(SECTION).forEach(function (k) { var s = SECTION[k]; spine.push([k, "U", [rr(110.5, s[0], 3.5, s[1] - s[0], 1.75)], "section"]); });

  var limbBones = [
    ["shoulder", "S", [circ(62, 93, 6)]], ["humerus", "S", [cap(58, 101, 3.6, 52, 157, 3)]], ["elbow", "S", [circ(50, 164, 5)]],
    ["forearm", "S", [cap(49, 171, 3.2, 45, 223, 2.6)]], ["wrist", "S", [circ(44, 230.5, 4)]], ["hand", "S", [ell(42, 249, 5, 11)]],
    ["hip", "S", [circ(82, 236, 5.2)]], ["femur", "S", [cap(84, 243, 4.2, 86, 321, 3.6)]], ["knee", "S", [circ(86, 330, 6.2)]],
    ["shin", "S", [cap(86, 338, 3.6, 88, 401, 3)]], ["ankle", "S", [circ(88, 409.5, 4)]], ["foot", "S", [ell(86, 421, 7, 5.6)]],
    ["pelvis", "U", ["M72,213Q100,205 128,213Q133,234 117,246L100,236L83,246Q67,234 72,213Z"]],
    ["ribs", "S", ["M97,96Q70,95 71,128Q72,156 97,162Q83,150 83,129Q83,106 97,104Z"]],
  ];
  V.skeleton = {
    f: [["skull", "U", [ell(100, 37, 17, 20)]], ["jaw", "U", ["M86,49Q100,68 114,49Q110,61 100,63Q90,61 86,49Z"]],
      ["clavicle", "S", [cap(97, 84, 2.4, 68, 86.5, 2.4)]], ["sternum", "U", [cap(100, 91, 3.8, 100, 140, 3)]]].concat(limbBones),
    b: [["skull", "U", [ell(100, 38, 18, 22)]], ["scapula", "S", ["M69,97Q81,95 92,101Q88,122 82,141Q74,121 69,97Z"]],
      ["sacrum", "U", ["M92,218L108,218L101,244Q100,246 99,244Z"]]].concat(spine, limbBones),
  };

  V.muscle = {
    f: [["neck", "U", [rr(91.5, 62, 17, 20, 4)]], ["shoulders", "S", [cap(60, 92, 9, 55, 112, 6.6)]],
      ["chest", "S", ["M99,91Q80,87 68,98Q65,119 80,127Q92,129 99,122Z"]], ["biceps", "S", [cap(55, 119, 6.4, 51, 155, 5)]],
      ["forearms", "S", [cap(50, 171, 6, 45.5, 224, 4.2)]], ["abs", "U", ["M89,131L111,131L110.5,205Q100,213 89.5,205Z"]],
      ["obliques", "S", ["M71,131Q85,132 87.5,140L88,205Q80,210 73,214Q76,170 71,131Z"]], ["quads", "S", [cap(85.5, 250, 12, 87, 318, 8)]],
      ["adductors", "S", ["M98.5,246Q91,262 93,296Q97,292 99.5,268Z"]]],
    b: [["neck", "U", [rr(91.5, 62, 17, 20, 4)]], ["traps", "S", ["M99.5,64L99.5,140Q90,120 69,92Q86,85 91,70Z"]],
      ["shoulders", "S", [cap(55, 100, 6, 52.5, 116, 4.2)]], ["rear", "S", [cap(62, 96, 7.4, 59, 111, 5.4)]],
      ["lats", "S", ["M69,112Q73,150 88,178L99.5,182L99.5,143Q86,128 69,112Z"]], ["lower_back", "S", ["M89,183L99.5,185L99.5,228L86,226Q84,204 89,183Z"]],
      ["triceps", "S", [cap(55, 117, 6.4, 51, 157, 5)]], ["forearms", "S", [cap(50, 171, 6, 45.5, 224, 4.2)]],
      ["glutes", "S", [ell(85, 248, 14, 14.5)]], ["hamstrings", "S", [cap(85, 270, 11, 87, 322, 7.6)]], ["calves", "S", [cap(87, 344, 8.4, 88, 388, 5)]]],
  };

  V.organ = {
    f: [["brain", "U", [ell(100, 31, 15, 12.5)]], ["eyes", "U", [ell(92.5, 42, 3.2, 2.2), ell(107.5, 42, 3.2, 2.2)]],
      ["ears", "U", [ell(78.5, 44, 2.6, 5.5), ell(121.5, 44, 2.6, 5.5)]], ["nose", "U", ["M100,43L96.8,52.5Q100,54 103.2,52.5Z"]],
      ["mouth", "U", [ell(100, 57.5, 5.5, 2.2)]], ["throat", "U", [cap(100, 64, 4.2, 100, 73, 4)]],
      ["thyroid", "U", ["M100,78Q96,75 93,77.5Q93.5,81.5 100,81.5Q106.5,81.5 107,77.5Q104,75 100,78Z"]],
      ["lungs", "S", ["M97,96Q80,92 74,110Q70,140 78,152Q90,150 97,140Z"]], ["heart", "U", ["M100,124Q100,116 107,117Q115,118 114,128Q112,138 103,146Q99,138 100,124Z"]],
      ["liver", "U", ["M73,153Q100,147 112,157Q104,170 80,172Q71,166 73,153Z"]], ["gallbladder", "U", [ell(88, 171.5, 3.4, 4.6)]],
      ["stomach", "U", ["M108,155Q124,151 124.5,169Q120,186 106,182Q113,170 108,155Z"]], ["spleen", "U", [ell(127, 160, 3.8, 8)]],
      ["pancreas", "U", [cap(93, 184, 3, 116, 181, 2.4)]], ["intestines", "U", [rr(80, 190, 40, 33, 11)]],
      ["bladder", "U", [ell(100, 232, 8, 6)]], ["reproductive", "U", [ell(100, 246, 6, 4.6)]]],
    b: [["brain", "U", [ell(100, 33, 15.5, 14)]], ["ears", "U", [ell(78.5, 44, 2.6, 5.5), ell(121.5, 44, 2.6, 5.5)]],
      ["lungs", "S", ["M97,96Q80,92 74,110Q70,140 78,152Q90,150 97,140Z"]], ["kidneys", "S", [ell(86, 187, 6, 10)]]],
  };

  var torsoClip = TORSO; // clip path for torso patches
  /* V2.9.2: the outer (skin) layer is archived (tools/anatomy/archive/outer_layer.js). The muscle layer is the body's
     surface; these small patches are its surface regions (skin-level notes), drawn over the muscle groups */
  var surfF = [["head", "U", ["M79,32Q80,15 100,15Q120,15 121,32Q110,24 100,24Q90,24 79,32Z"]], ["face", "U", ["M81,35Q90,28 100,28Q110,28 119,35Q119,54 111,60Q100,66 89,60Q81,54 81,35Z"]],
    ["upper_arm", "S", [cap(48.6, 118, 2.5, 46.6, 150, 2.2)]], ["hand", "S", [ell(42, 250, 6.5, 13)]], ["hip", "S", ["M71,214L80,214L78,232Q74,236 69,238Z"]],
    ["groin", "S", ["M89,236L99,240L98,252Q93,249 89,236Z"]], ["thigh_front", "S", [ell(84.5, 282, 4.5, 12)]], ["thigh_inner", "S", [cap(97.4, 262, 1.8, 97.6, 292, 1.6)]],
    ["thigh_outer", "S", [cap(73.6, 258, 2.4, 77.4, 312, 2)]], ["knee", "S", [circ(86, 330, 7)]], ["shin", "S", [cap(86, 341, 4, 88, 398, 3)]],
    ["ankle", "S", [circ(88, 409.5, 5.5)]], ["foot", "S", [ell(86, 421, 8.5, 7)]]];
  var surfB = [["head", "U", [ell(100, 36, 17, 18)]], ["upper_back", "U", [rr(92, 100, 16, 34, 4)]], ["upper_arm", "S", [cap(48.6, 118, 2.5, 46.6, 150, 2.2)]],
    ["elbow", "S", [circ(50, 164, 5)]], ["hand", "S", [ell(42, 250, 6.5, 13)]], ["hip", "S", ["M71,214L76,214L74,238L68,240Z"]],
    ["thigh_outer", "S", [cap(73.6, 258, 2.4, 77.4, 312, 2)]], ["thigh_back", "S", [ell(86, 296, 4.5, 12)]], ["ankle", "S", [circ(88, 409.5, 5.5)]], ["foot", "S", [ell(86, 421, 8.5, 7)]]];
  V.muscle.f = V.muscle.f.concat(surfF); V.muscle.b = V.muscle.b.concat(surfB);

  // regions that sit beside the figure as chips instead of on it
  var CHIPS = { muscle: ["any.whole_body"], skeleton: ["any.whole_body"], organ: ["any.whole_body", "organ.blood", "organ.skin"] };

  function idFor(layer, part, kind, view, mirrored) {
    if (kind === "U") return layer + "." + part;
    var viewerLeftIsBodyRight = view === "f";
    var side = (viewerLeftIsBodyRight !== !!mirrored) ? "r" : "l";
    return layer + "." + part + "." + side;
  }
  // every region drawn on a layer and view (used by the page and by the coverage test)
  function drawn(layer, view) {
    var out = [];
    (V[layer][view] || []).forEach(function (s) {
      if (s[1] === "U") out.push(idFor(layer, s[0], "U", view)); else { out.push(idFor(layer, s[0], "S", view, false)); out.push(idFor(layer, s[0], "S", view, true)); }
    });
    return out;
  }

  function el(name, attrs, parent) { var n = document.createElementNS(NS, name); for (var k in attrs) n.setAttribute(k, attrs[k]); if (parent) parent.appendChild(n); return n; }

  function render(host, opts) {
    opts = Object.assign({ layer: "muscle", lang: "en", paint: {}, views: ["f", "b"] }, opts || {});
    host.innerHTML = "";
    host.classList.add("bf");
    var wrap = document.createElement("div"); wrap.className = "bf-views"; host.appendChild(wrap);
    var chips = document.createElement("div"); chips.className = "bf-chips"; host.appendChild(chips);
    var tip = document.createElement("div"); tip.className = "bf-tip"; tip.setAttribute("role", "status"); tip.setAttribute("aria-live", "polite"); host.appendChild(tip);
    var nodes = {}; // regionId -> [elements]
    var uid = "bf" + Math.random().toString(36).slice(2, 7);

    function label(id) { return R.label(id, opts.lang); }
    function hover(id, ev) {
      if (!id) { tip.classList.remove("on"); if (opts.onHover) opts.onHover(null); return; }
      var p = opts.paint[id] || {}, extra = p.count ? " · " + p.count : "";
      tip.textContent = label(id) + extra;
      var hb = host.getBoundingClientRect(), x, y;
      if (ev && ev.clientX != null) { x = ev.clientX - hb.left; y = ev.clientY - hb.top; }
      else { var b = ev.target.getBoundingClientRect(); x = b.left + b.width / 2 - hb.left; y = b.top - hb.top; }
      tip.style.left = Math.max(8, Math.min(hb.width - 8, x)) + "px"; tip.style.top = Math.max(0, y - 12) + "px";
      tip.classList.add("on"); if (opts.onHover) opts.onHover(id);
    }
    function bind(node, id) {
      node.setAttribute("tabindex", "0"); node.setAttribute("role", "button"); node.setAttribute("data-region", id);
      node.addEventListener("mouseenter", function (e) { hover(id, e); });
      node.addEventListener("mousemove", function (e) { hover(id, e); });
      node.addEventListener("mouseleave", function () { hover(null); });
      node.addEventListener("focus", function (e) { hover(id, { target: node }); });
      node.addEventListener("blur", function () { hover(null); });
      node.addEventListener("click", function () { if (opts.onSelect) opts.onSelect(id); });
      node.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (opts.onSelect) opts.onSelect(id); } });
      (nodes[id] = nodes[id] || []).push(node);
    }

    function drawView(view) {
      var fig = document.createElement("figure"); fig.className = "bf-view"; wrap.appendChild(fig);
      var svg = el("svg", { viewBox: "0 0 200 440", class: "bf-svg", "aria-label": (view === "f" ? (opts.lang === "ar" ? "الأمام" : "Front") : (opts.lang === "ar" ? "الخلف" : "Back")) }, fig);
      var defs = el("defs", {}, svg);
      var glow = el("filter", { id: uid + "glow" + view, x: "-60%", y: "-60%", width: "220%", height: "220%" }, defs);
      el("feGaussianBlur", { in: "SourceGraphic", stdDeviation: "3.2", result: "b" }, glow);
      var mg = el("feMerge", {}, glow); el("feMergeNode", { in: "b" }, mg); el("feMergeNode", { in: "SourceGraphic" }, mg);
      var clip = el("clipPath", { id: uid + "torso" + view }, defs); el("path", { d: torsoClip }, clip);
      host.style.setProperty("--bf-glow", "url(#" + uid + "glow" + view + ")");
      // silhouette
      var sil = el("g", { class: "bf-sil", "aria-hidden": "true" }, svg);
      SILHOUETTE.forEach(function (d, i) { el("path", { d: d }, sil); if (SIL_SIDED.indexOf(i) >= 0) el("path", { d: d, transform: "translate(200,0) scale(-1,1)" }, sil); });
      var g = el("g", { class: "bf-layer bf-" + opts.layer }, svg);
      (V[opts.layer][view] || []).forEach(function (s) {
        var part = s[0], kind = s[1], paths = s[2], flag = s[3];
        var copies = kind === "U" ? [false] : [false, true];
        copies.forEach(function (mir) {
          var id = idFor(opts.layer, part, kind, view, mir);
          var rg = el("g", { class: "bf-rg" + (flag ? " bf-" + flag : ""), id: view + "-" + id }, g);
          if (flag === "torso") rg.setAttribute("clip-path", "url(#" + uid + "torso" + view + ")");
          var inner = mir ? el("g", { transform: "translate(200,0) scale(-1,1)" }, rg) : rg;
          paths.forEach(function (d) { el("path", { d: d }, inner); });
          if (part === "intestines") el("path", { class: "bf-deco", d: "M86,200Q100,194 114,200M86,207Q100,201 114,207M86,214Q100,208 114,214" }, inner);
          var t = el("title", {}, rg); t.textContent = label(id);
          bind(rg, id);
        });
      });
      var cap_ = document.createElement("figcaption"); cap_.textContent = view === "f" ? (opts.lang === "ar" ? "الأمام" : "Front") : (opts.lang === "ar" ? "الخلف" : "Back"); fig.appendChild(cap_);
    }
    opts.views.forEach(drawView);
    (CHIPS[opts.layer] || []).forEach(function (id) {
      var b = document.createElement("button"); b.type = "button"; b.className = "bf-chip"; b.textContent = label(id);
      b.setAttribute("data-region", id); b.addEventListener("click", function () { if (opts.onSelect) opts.onSelect(id); });
      b.addEventListener("mouseenter", function (e) { hover(id, e); }); b.addEventListener("mouseleave", function () { hover(null); });
      chips.appendChild(b); (nodes[id] = nodes[id] || []).push(b);
    });

    function paint() {
      Object.keys(nodes).forEach(function (id) {
        var p = opts.paint[id];
        nodes[id].forEach(function (n) {
          n.classList.remove("t-good", "t-watch", "t-pain", "t-cleared", "t-load", "hl");
          n.style.removeProperty("--lv");
          var aria = label(id);
          if (p) {
            if (p.tone) n.classList.add("t-" + p.tone);
            if (p.tone === "load") n.style.setProperty("--lv", String(Math.max(0, Math.min(1, p.level || 0))));
            if (p.highlight) n.classList.add("hl");
            if (p.say) aria += ", " + p.say;
          }
          n.setAttribute("aria-label", aria);
        });
      });
      // a highlighted spine section lights its vertebrae too
      Object.keys(SECTION).forEach(function (k) {
        var p = opts.paint["skeleton." + k]; if (!p || !p.highlight) return;
        var pre = k[0], n = k === "cervical" ? 7 : k === "thoracic" ? 12 : 5;
        for (var j = 1; j <= n; j++) (nodes["skeleton." + pre + j] || []).forEach(function (x) { x.classList.add("hl", "hl-sec"); if (!x.className.baseVal.match(/t-/)) x.classList.add("t-" + (p.tone || "watch")); });
      });
    }
    paint();
    return {
      update: function (o) { var redraw = o && ((o.layer && o.layer !== opts.layer) || (o.lang && o.lang !== opts.lang) || (o.views && o.views.join() !== opts.views.join())); Object.assign(opts, o || {}); if (redraw) return render(host, opts); paint(); return this; },
      focus: function (id) { var n = nodes[id] && nodes[id][0]; if (n) n.focus(); },
      nodes: nodes,
    };
  }

  root.PPBodyFigure = { render: render, drawn: drawn, chips: CHIPS, VIEWS: V };
})(typeof globalThis !== "undefined" ? globalThis : this);
