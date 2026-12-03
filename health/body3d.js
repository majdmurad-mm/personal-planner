/* Health › Body in 3D: a real anatomy model you can turn, zoom and open layer by layer.

   PPBody3D.supported()                → false without WebGL, on a weak device, or with ?body2d in the address
   PPBody3D.mount(el, opts) → viewer   (or null when not supported: the page then shows the 2D figure)
     opts.base      folder with outer.glb, skeleton.glb, muscles.glb, organs.glb, parts.json
     opts.theme     'light' | 'dark'
     opts.onSelect(part | null, point)  part = { node, name, layer, side, center }; point = [x,y,z] where it was clicked, or null
     opts.onMarker(marker)             a marker was clicked (the marker object passed to setMarkers)
     opts.onParts()                    the part list (parts.json) has loaded
     opts.paint     { layer: { node: { color: '#rrggbb' }, '*': { color } } }   colours for parts; '*' = every other part of that layer
   viewer.el (move it into the page after each repaint; the WebGL canvas survives), viewer.select(node),
   viewer.fly(nodes), viewer.goToNode(node), viewer.setPaint(paint), viewer.setMarkers([{ id, point, color, label }]),
   viewer.part(node) / viewer.nodeOf(name) → part info, viewer.setTheme(t), viewer.search(text), viewer.destroy()

   Models: Z-Anatomy, after BodyParts3D (CC BY-SA 4.0); outer body from MakeHuman (CC0). See LICENSES.md.
   The outer body loads first; the other layers only when they are switched on. Nothing is drawn while the page
   is hidden or the viewer is off screen, and with reduced motion the camera jumps instead of flying. */
(function () {
  var THREE_URL = "https://cdn.jsdelivr.net/npm/three@0.160.0/";
  var LAYERS = [["outer", "Outer body"], ["muscles", "Muscles"], ["skeleton", "Skeleton"], ["organs", "Organs"]];
  var BASE_COLOR = { light: { outer: 0xC9A68C, muscles: 0xB5534B, skeleton: 0xE6DFCC, organs: 0x7C9CC2 }, dark: { outer: 0xB89580, muscles: 0xC0625A, skeleton: 0xD9D1BC, organs: 0x86A5CB } };
  var HIGHLIGHT = { light: 0x00793D, dark: 0x5CCB89 };          // Health green (the glow of a selected part)
  var SELECTED = { light: 0xF3F7F1, dark: 0xE9F5EC };            // a selected part turns pale and glows green, apart from the load colours
  var DEFAULT_OPACITY = { outer: 1, muscles: 1, skeleton: 1, organs: 1 };
  // what people type → parts (matched against clear names); "left"/"right" in the text narrows to one side
  /* GLTFLoader cleans node names the way three.js PropertyBinding does: spaces → _, and . : / [ ] dropped */
  function key(n) { return String(n).replace(/\s/g, "_").replace(/[\[\]\.:\/]/g, ""); }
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
  P.supported = function () {
    try {
      if (/[?&#]body2d\b/.test(location.search + location.hash)) return false;
      var c = document.createElement("canvas"), gl = c.getContext("webgl2") || c.getContext("webgl");
      if (!gl) return false;
      var cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 4;
      return !(cores <= 2 && mem <= 2);                  // a very weak device gets the 2D figure
    } catch (e) { return false; }
  };
  var CSS = ".b3{position:relative;display:grid;gap:8px}" +
    ".b3-stage{position:relative;height:min(72vh,680px);min-height:380px;border-radius:14px;overflow:hidden;background:var(--b3-bg,#ece8de);touch-action:none}" +
    ".b3-stage canvas{display:block;width:100%;height:100%;outline:none}.b3-stage canvas:focus-visible{box-shadow:inset 0 0 0 2px var(--b3-hl)}" +
    ".b3-wait{position:absolute;inset:0;display:grid;place-items:center;color:var(--b3-muted);font-size:13.5px;pointer-events:none}" +
    ".b3-views{position:absolute;right:8px;top:8px;display:grid;grid-template-columns:repeat(3,auto);gap:4px}" +
    ".b3 button{font:inherit;cursor:pointer}" +
    ".b3-views button,.b3-zoom button{min-width:40px;min-height:36px;border-radius:9px;border:1px solid var(--b3-line);background:var(--b3-card);color:var(--b3-text);font-size:12.5px;padding:4px 8px}" +
    ".b3-views button:hover,.b3-zoom button:hover{border-color:var(--b3-text)}" +
    ".b3-zoom{position:absolute;right:8px;bottom:8px;display:grid;gap:4px}" +
    ".b3-tip{position:absolute;pointer-events:none;background:var(--b3-text);color:var(--b3-card);font-size:12.5px;padding:4px 8px;border-radius:7px;white-space:nowrap;transform:translate(-50%,-130%)}" +
    ".b3-layers{display:grid;gap:6px}" +
    ".b3-layer{display:grid;grid-template-columns:auto 1fr minmax(80px,140px);gap:10px;align-items:center;font-size:13.5px}" +
    ".b3-layer label{display:flex;gap:8px;align-items:center;min-height:32px;cursor:pointer}" +
    ".b3-layer input[type=checkbox]{width:18px;height:18px;accent-color:var(--b3-hl)}" +
    ".b3-layer input[type=range]{width:100%;accent-color:var(--b3-hl)}.b3-layer .b3-st{color:var(--b3-muted);font-size:12px}" +
    ".b3-find{position:relative}.b3-find input{width:100%;box-sizing:border-box;border:1px solid var(--b3-line);border-radius:10px;padding:8px 12px;font:inherit;font-size:14px;background:var(--b3-card);color:var(--b3-text);min-height:40px}" +
    ".b3-res{position:absolute;left:0;right:0;top:100%;z-index:5;list-style:none;margin:4px 0 0;padding:4px;background:var(--b3-card);border:1px solid var(--b3-line);border-radius:10px;max-height:260px;overflow:auto;box-shadow:0 8px 24px rgba(0,0,0,.15)}" +
    ".b3-res button{display:flex;justify-content:space-between;gap:10px;width:100%;text-align:left;border:0;background:none;color:var(--b3-text);padding:8px 10px;border-radius:7px;min-height:38px;font-size:13.5px}" +
    ".b3-res button:hover,.b3-res button[aria-selected=true]{background:var(--b3-soft)}.b3-res small{color:var(--b3-muted)}" +
    ".b3-credit{font-size:11.5px;color:var(--b3-muted)}.b3-credit a{color:inherit}" +
    "@media (max-width:640px){.b3-stage{height:62vh;min-height:340px}.b3-layer{grid-template-columns:auto 1fr 90px}}";

  P.mount = function (el, opts) {
    if (!P.supported()) return null;
    opts = opts || {};
    var base = String(opts.base || "").replace(/\/?$/, "/"), theme = opts.theme === "dark" ? "dark" : "light";
    var root = document.createElement("div"); root.className = "b3";
    root.innerHTML = "<style>" + CSS + "</style>" +
      '<div class="b3-stage"><canvas tabindex="0" aria-label="3D body. Drag to turn, scroll or pinch to zoom. Arrow keys turn, plus and minus zoom. Click a part to open it."></canvas><div class="b3-wait" role="status">Loading the 3D body…</div>' +
      '<div class="b3-views" role="group" aria-label="View"><button type="button" data-v="front">Front</button><button type="button" data-v="back">Back</button><button type="button" data-v="reset" title="Reset the view">Reset</button><button type="button" data-v="left">Left</button><button type="button" data-v="right">Right</button></div>' +
      '<div class="b3-zoom" role="group" aria-label="Zoom"><button type="button" data-z="in" aria-label="Zoom in">+</button><button type="button" data-z="out" aria-label="Zoom out">−</button></div><div class="b3-tip" hidden></div></div>' +
      '<div class="b3-find"><input type="search" placeholder="Find a part: lower back, left knee, biceps…" aria-label="Find a part of the body" autocomplete="off"><ul class="b3-res" role="listbox" hidden></ul></div>' +
      '<div class="b3-layers" role="group" aria-label="Layers">' + LAYERS.map(function (l) {
        return '<div class="b3-layer" data-l="' + l[0] + '"><label><input type="checkbox" data-layer="' + l[0] + '"' + (l[0] === "outer" ? " checked" : "") + '> <span>' + l[1] + '</span></label><span class="b3-st"></span><input type="range" min="0" max="100" value="100" data-op="' + l[0] + '" aria-label="' + l[1] + ' opacity"></div>';
      }).join("") + "</div>" +
      '<p class="b3-credit">3D anatomy: Z-Anatomy, after BodyParts3D, <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>. Outer body: MakeHuman (CC0).</p>';
    el.appendChild(root);
    var $ = function (q) { return root.querySelector(q); }, canvas = $("canvas"), stage = $(".b3-stage"), wait = $(".b3-wait"), tip = $(".b3-tip");
    var V = { el: root, ready: false, layers: {}, parts: null, byName: {}, byNode: {}, sel: null, paint: opts.paint || {}, markers: [], dead: false };
    var T, renderer, scene, cam, controls, mats = {}, hl, markers = null, needs = true, visible = true, raf = 0, fly = null, home = null;

    function colours() {
      var cs = getComputedStyle(el), v = function (n, d) { return (cs.getPropertyValue(n) || "").trim() || d; };
      root.style.setProperty("--b3-bg", theme === "dark" ? "#1B1914" : "#ECE8DE");
      root.style.setProperty("--b3-card", v("--card", theme === "dark" ? "#1E1B14" : "#FFFDF8")); root.style.setProperty("--b3-text", v("--text", theme === "dark" ? "#F2EDE0" : "#25211A"));
      root.style.setProperty("--b3-muted", v("--muted", theme === "dark" ? "#ADA690" : "#6A6352")); root.style.setProperty("--b3-line", v("--line", "rgba(60,50,15,.16)"));
      root.style.setProperty("--b3-soft", theme === "dark" ? "#2E4233" : "#D3E5D7"); root.style.setProperty("--b3-hl", theme === "dark" ? "#5CCB89" : "#00793D");
    }
    colours();
    function status(l, text) { var s = root.querySelector('.b3-layer[data-l="' + l + '"] .b3-st'); if (s) s.textContent = text || ""; }
    function draw() { needs = true; if (!raf && visible && !V.dead) raf = requestAnimationFrame(frame); }
    function frame() {
      raf = 0; if (!renderer || V.dead) return;
      if (fly) { var k = Math.min(1, (performance.now() - fly.t0) / fly.ms), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        cam.position.lerpVectors(fly.p0, fly.p1, e); controls.target.lerpVectors(fly.c0, fly.c1, e); if (k >= 1) fly = null; needs = true; }
      if (controls.update() || needs || fly) { renderer.render(scene, cam); needs = false; }
      if (fly) raf = requestAnimationFrame(frame);
    }
    function size() { var w = stage.clientWidth, h = stage.clientHeight; if (!renderer || !w || !h) return; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); draw(); }
    function material(l) {
      var m = new T.MeshStandardMaterial({ color: BASE_COLOR[theme][l], roughness: l === "skeleton" ? 0.55 : 0.7, metalness: 0, side: T.DoubleSide });
      m.userData.layer = l; return m;
    }
    function applyOpacity(l) {
      var L = V.layers[l]; if (!L) return; var o = L.opacity;
      [L.mat].concat(L.extra || []).forEach(function (m) { m.transparent = o < 0.999; m.opacity = o; m.depthWrite = o > 0.6; m.needsUpdate = true; });
      L.group.renderOrder = l === "outer" ? 3 : l === "muscles" ? 2 : 1;
      draw();
    }
    function loadLayer(l) {
      var L = V.layers[l]; if (L && L.group) return Promise.resolve(L);
      if (L && L.loading) return L.loading;
      L = V.layers[l] = V.layers[l] || { opacity: DEFAULT_OPACITY[l], on: false };
      status(l, "loading…");
      L.loading = V.loader.loadAsync(base + l + ".glb").then(function (g) {
        L.group = g.scene; L.mat = mats[l] = material(l); L.meshes = [];
        g.scene.traverse(function (o) { if (o.isMesh) { o.material = L.mat; o.userData.layer = l; o.userData.base = L.mat; L.meshes.push(o); V.byNode[o.name] = o; } });
        scene.add(g.scene); L.group.visible = L.on; applyOpacity(l); applyPaint(l); status(l, ""); return L;
      }, function (e) { status(l, "could not load"); L.loading = null; throw e; });
      return L.loading;
    }
    function setLayer(l, on) {
      var L = V.layers[l] = V.layers[l] || { opacity: DEFAULT_OPACITY[l], on: false }; L.on = on;
      var box = root.querySelector('input[data-layer="' + l + '"]'); if (box) box.checked = on;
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
        else { if (!cache[c]) { cache[c] = L.mat.clone(); cache[c].color.set(c); L.extra.push(cache[c]); } o.userData.base = cache[c]; }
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
    function view(v) {
      if (!home) return;
      var c = v === "reset" ? home.c.clone() : controls.target.clone(), d = v === "reset" ? home.d : cam.position.distanceTo(controls.target);
      var dir = { front: [0, 0, 1], back: [0, 0, -1], left: [1, 0, 0], right: [-1, 0, 0], reset: [0, 0, 1] }[v];
      var p1 = c.clone().add(new T.Vector3(dir[0], dir[1], dir[2]).multiplyScalar(d));
      if (reduced()) { cam.position.copy(p1); controls.target.copy(c); controls.update(); draw(); return; }
      fly = { t0: performance.now(), ms: 500, p0: cam.position.clone(), p1: p1, c0: controls.target.clone(), c1: c }; draw();
    }

    /* ---------- markers: pinned notes and medical items, drawn on top so they show through the layers ---------- */
    function setMarkers(list) {
      V.markers = list || []; if (!markers) return;
      while (markers.children.length) { var c = markers.children.pop(); c.material.dispose(); }
      if (!V.markerGeo) V.markerGeo = new T.SphereGeometry(0.011, 16, 12);
      V.markers.forEach(function (m) {
        if (!m.point || m.point.length !== 3) return;
        var s = new T.Mesh(V.markerGeo, new T.MeshBasicMaterial({ color: m.color || "#E4614F", depthTest: false, transparent: true, opacity: 0.95 }));
        s.position.set(m.point[0], m.point[1], m.point[2]); s.renderOrder = 10; s.userData.marker = m; markers.add(s);
      });
      draw();
    }
    function pickMarker(e) {
      if (!markers || !markers.children.length) return null; ray = ray || new T.Raycaster(); ptr = ptr || new T.Vector2();
      var r = canvas.getBoundingClientRect(); ptr.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(ptr, cam);
      // a marker is small: also count a click just beside it (about 10 px)
      var best = null, bd = 1e9; markers.children.forEach(function (s) { var p = s.position.clone().project(cam), dx = (p.x - ptr.x) * r.width / 2, dy = (p.y - ptr.y) * r.height / 2, d = Math.hypot(dx, dy); if (p.z < 1 && d < 12 && d < bd) { bd = d; best = s; } });
      return best ? best.userData.marker : null;
    }

    /* ---------- search ---------- */
    function search(text) {
      var q = String(text || "").toLowerCase().trim(); if (!q || !V.parts) return [];
      var side = /\bleft\b/.test(q) ? "left" : /\bright\b/.test(q) ? "right" : null, bare = q.replace(/\b(left|right|my|the)\b/g, " ").replace(/\s+/g, " ").trim();
      var re = null; WORDS.forEach(function (w) { if (!re && w[0].test(bare)) re = w[1]; });
      var list = Object.keys(V.parts).map(function (k) { return V.parts[k]; }).filter(function (p) {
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
        select(objs[0]); flyTo(boxOf(objs), list.length > 1 ? 1.3 : 2.2); return true;
      });
    }
    function syncSlider(l) { var s = root.querySelector('input[data-op="' + l + '"]'); if (s) s.value = Math.round(V.layers[l].opacity * 100); }
    var res = $(".b3-res"), find = $(".b3-find input"), hits = [], hi = -1;
    function showResults() {
      hits = search(find.value); hi = hits.length ? 0 : -1;
      if (!find.value.trim()) { res.hidden = true; return; }
      res.innerHTML = hits.length ? hits.slice(0, 12).map(function (p, i) { return '<li><button type="button" role="option" data-i="' + i + '" aria-selected="' + (i === hi) + '"><span>' + esc(p.name) + "</span><small>" + esc({ outer: "outer body", muscles: "muscle", skeleton: "bone or joint", organs: "organ" }[p.layer] || p.layer) + "</small></button></li>"; }).join("") : '<li><button type="button" disabled><span>Nothing found</span></button></li>';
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

    /* ---------- controls outside the canvas ---------- */
    root.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b || !renderer) return;
      if (b.dataset.v) view(b.dataset.v);
      if (b.dataset.z) { var d = cam.position.clone().sub(controls.target), k = b.dataset.z === "in" ? 0.8 : 1.25, n = d.length() * k; if (n > controls.minDistance && n < controls.maxDistance) { cam.position.copy(controls.target).add(d.multiplyScalar(k)); draw(); } }
    });
    root.addEventListener("change", function (e) { var l = e.target.dataset.layer; if (l) setLayer(l, e.target.checked); });
    root.addEventListener("input", function (e) { var l = e.target.dataset.op; if (!l) return; var L = V.layers[l] = V.layers[l] || { opacity: 1, on: false }; L.opacity = (+e.target.value) / 100; applyOpacity(l); if (V.sel && V.sel.userData.layer === l) select(V.sel, true); });

    /* ---------- start ---------- */
    loadLib().then(function (L) {
      if (V.dead) return;
      T = L.THREE;
      renderer = new T.WebGLRenderer({ canvas: canvas, antialias: (window.devicePixelRatio || 1) < 2, alpha: true, powerPreference: "high-performance" });
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      scene = new T.Scene(); cam = new T.PerspectiveCamera(30, 1, 0.01, 50);
      scene.add(new T.HemisphereLight(0xffffff, 0x444444, 2.1)); var keyLight = new T.DirectionalLight(0xffffff, 1.6); keyLight.position.set(1.5, 2.5, 3); scene.add(keyLight); var rim = new T.DirectionalLight(0xffffff, 0.7); rim.position.set(-2, 1, -2.5); scene.add(rim);
      controls = new L.OrbitControls(cam, canvas); controls.enableDamping = !reduced(); controls.dampingFactor = 0.12; controls.minDistance = 0.25; controls.maxDistance = 7; controls.enablePan = true; controls.screenSpacePanning = true; controls.keys = {};
      controls.addEventListener("change", draw);
      hl = new T.MeshStandardMaterial({ color: SELECTED[theme], emissive: HIGHLIGHT[theme], emissiveIntensity: 0.45, roughness: 0.5, side: T.DoubleSide });
      markers = new T.Group(); markers.renderOrder = 10; scene.add(markers); setMarkers(V.markers);
      var draco = new L.DRACOLoader().setDecoderPath(THREE_URL + "examples/jsm/libs/draco/gltf/");
      V.loader = new L.GLTFLoader().setDRACOLoader(draco);
      size();
      return setLayer("outer", true).then(function (outer) {
        var b = boxOf([outer.group]), c = b.getCenter(new T.Vector3()), s = b.getSize(new T.Vector3()), d = s.y / Math.tan(cam.fov * Math.PI / 360) * 0.62;
        home = { c: c, d: d }; cam.position.set(c.x, c.y, c.z + d); controls.target.copy(c); controls.update();
        wait.hidden = true; V.ready = true; draw();
        fetch(base + "parts.json").then(function (r) { return r.json(); }).then(function (j) { var m = {}; (j.parts || []).forEach(function (p) { m[key(p.node)] = p; V.byName[p.name] = p; }); V.parts = m; if (find.value) showResults(); if (opts.onParts) opts.onParts(); });
        if (opts.onReady) opts.onReady(V);
      });
    }).catch(function (e) { wait.textContent = "The 3D body could not load. Check your connection; the 2D figure still works."; if (opts.onError) opts.onError(e); });

    /* clicking a part: a press and release without dragging; the outer body is skipped when it is see-through */
    var down = null, ray = null, ptr = null;
    canvas.addEventListener("pointerdown", function (e) { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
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
      clearTimeout(tipT); tipT = setTimeout(function () { var mk = pickMarker(e), h = mk ? null : pick(e); if (!mk && !h) { tip.hidden = true; return; } var r = stage.getBoundingClientRect(); tip.textContent = mk ? (mk.label || "Note") : partOf(h.object).name; tip.style.left = (e.clientX - r.left) + "px"; tip.style.top = (e.clientY - r.top) + "px"; tip.hidden = false; }, 120);
    });
    canvas.addEventListener("pointerleave", function () { tip.hidden = true; });
    canvas.addEventListener("keydown", function (e) {
      if (!renderer) return; var k = e.key, a = 0.12;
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
    var onVis = function () { visible = !document.hidden; if (visible) draw(); };
    document.addEventListener("visibilitychange", onVis);
    var ro = window.ResizeObserver ? new ResizeObserver(size) : null; if (ro) ro.observe(stage);

    V.select = function (node) { var o = node ? V.byNode[key(node)] : null; if (o) { select(o, true); flyTo(boxOf([o]), 2.2); } else select(null, true); };
    V.fly = function (nodes) { var objs = (nodes || []).map(function (n) { return V.byNode[key(n)]; }).filter(Boolean); if (objs.length) flyTo(boxOf(objs), 1.4); };
    V.goTo = function (list) { return goTo(list); };
    V.part = function (node) { return V.parts ? V.parts[key(node)] || null : null; };
    V.nodeOf = function (name) { var p = V.byName[name]; return p ? p.node : null; };
    V.goToNode = function (node) { var p = V.part(node); return p ? goTo([p]) : Promise.resolve(false); };
    V.setMarkers = setMarkers;
    V.screenOf = function (pt) { if (!cam) return null; var v = new T.Vector3(pt[0], pt[1], pt[2]).project(cam), r = canvas.getBoundingClientRect(); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height }; };   // page point of a 3D point (tests, labels)
    V.search = search;
    V.setLayer = setLayer;
    V.setPaint = function (p) { V.paint = p || {}; Object.keys(V.layers).forEach(applyPaint); draw(); };
    V.setTheme = function (t) {
      theme = t === "dark" ? "dark" : "light"; colours();
      if (!T) return;
      Object.keys(V.layers).forEach(function (l) { var L = V.layers[l]; if (L.mat) { L.mat.color.set(BASE_COLOR[theme][l]); applyPaint(l); } });
      hl.color.set(SELECTED[theme]); hl.emissive.set(HIGHLIGHT[theme]); draw();
    };
    V.state = function () { var o = {}; Object.keys(V.layers).forEach(function (l) { o[l] = { on: !!V.layers[l].on, loaded: !!V.layers[l].group, opacity: V.layers[l].opacity }; }); return { ready: V.ready, layers: o, sel: V.sel ? partOf(V.sel).node : null, markers: markers ? markers.children.length : 0, parts: V.parts ? Object.keys(V.parts).length : 0, cam: cam ? cam.position.toArray().map(function (v) { return Math.round(v * 100) / 100; }) : null }; };
    V.destroy = function () { V.dead = true; cancelAnimationFrame(raf); if (io) io.disconnect(); if (ro) ro.disconnect(); document.removeEventListener("visibilitychange", onVis); if (renderer) renderer.dispose(); root.remove(); };
    return V;
  };
})();
