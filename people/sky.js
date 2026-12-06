/* People page, part 2: drawing the live constellation (an SVG string), its paint pass (focus, filters, ties)
   and the label layout. Everything here returns markup or toggles classes; state lives in people.js.
   Five bands around You (Inner, Close, Good, Wider, Outer), decided by the owner's closeness number, thin ink rings,
   one coloured arc per group. Every dot is the same size: brightness, the band and the place in it say how close
   someone is, the colour says their group. Names show on hover or focus only (dots plus "You"), with the number;
   a search shows the names of the people it matches. A recent strained or conflict moment draws a marked line from
   You to that person (dotted for strained, dashed and heavier for conflict, never colour alone). */
(function () {
  "use strict";
  var C = window.PPPeopleCore, BANDS = C.BANDS, QL = C.QL, NS = "http://www.w3.org/2000/svg";
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  /* a small round face: the photo when there is one, else initials on the group colour */
  function av(p, cls) {
    return '<span class="av' + (cls ? " " + cls : "") + '" style="--gc:' + esc(p.color || "var(--grp-o)") + '">' + (p.photo ? '<img src="' + esc(p.photo) + '" alt="">' : esc(p.ini)) + "</span>";
  }
  function glyph(q) { return '<span class="qg q-' + esc(q) + '" aria-hidden="true"></span>'; }

  /* does this person pass the search box and the filters? */
  function match(p, st) {
    if (st.q && p.name.toLowerCase().indexOf(st.q) < 0) return false;
    if (st.flt.thread && !p.threads.length) return false;
    if (st.flt.drift && !p.drift) return false;
    if (st.flt.tense && !p.tense) return false;
    if (st.group && p.group !== st.group) return false;
    if (st.band && p.band !== +st.band) return false;
    if (st.quality && p.quality !== st.quality) return false;
    return true;
  }
  function filtering(st) { return !!(st.q || st.flt.thread || st.flt.drift || st.flt.tense || st.group || st.band || st.quality); }
  function bandsShown(st) { return st.narrow && !st.all ? 2 : 5; }
  function label(p) {
    return p.name + ", " + (p.close != null ? "closeness " + p.close + ", " + BANDS[p.band] : "not placed yet") + ", " + (p.gLabel || "no group") + (p.strain ? ", " + p.strain + " lately" : "") + (p.arrow === "in" ? ", moved in recently" : p.arrow === "out" ? ", drifted out recently" : "") +
      (p.threads.length ? ", open thread" : "") + (p.tense ? ", strained" : "") + (p.bday != null && p.bday <= 14 ? ", birthday " + C.inDays(p.bday) : "");
  }

  function draw(svg, M, st) {
    var bands = bandsShown(st), VB = bands === 2 ? 300 : 566, box = svg.getBoundingClientRect(),
      side = Math.min(box.width || 2 * VB, box.height || box.width || 2 * VB) || 2 * VB;
    svg.setAttribute("viewBox", -VB + " " + -VB + " " + 2 * VB + " " + 2 * VB); svg._VB = VB;
    var K = 2 * VB / side, secs = C.layout(M, K, bands), h = "", fs = function (px) { return (px * K).toFixed(1); }, ME = Math.max(20, 15 * K), c;
    svg._K = K;
    var R = bands === 2 ? C.RLINE[2] + 10 : C.SECR, RL = bands === 2 ? 274 : 506;
    h += '<defs><clipPath id="pc" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5"/></clipPath>' + secs.map(function (s, i) {
      var mid = (s.a0 + s.a1) / 2, rev = mid > 0 && mid < 180, half = Math.min(60, (s.a1 - s.a0) / 2 + 6);
      return '<path id="sa' + i + '" d="' + C.arc(rev ? RL + 11 * K : RL, mid - half, mid + half, rev) + '"/>';
    }).join("") + "</defs>";
    /* rings: thin ink lines between the bands; each band named at the top, in the gap the sectors leave open */
    for (c = 1; c <= bands; c++) h += '<circle class="ring" r="' + C.RLINE[c] + '"/>';
    for (c = 1; c <= bands; c++) h += '<text class="bandl" style="font-size:' + fs(12) + 'px" x="0" y="' + (-(C.RLINE[c] - 4 * K)).toFixed(1) + '">' + BANDS[c].toUpperCase() + "</text>";
    /* groups: a coloured arc and a name per sector, a faint dotted divider between sectors */
    secs.forEach(function (s, i) {
      if (secs.length > 1) { var a = (s.a0 - 1.3) * Math.PI / 180; h += '<line class="sdiv" x1="' + (Math.cos(a) * C.BAND[1][0] * .8).toFixed(1) + '" y1="' + (Math.sin(a) * C.BAND[1][0] * .8).toFixed(1) + '" x2="' + (Math.cos(a) * C.RLINE[bands]).toFixed(1) + '" y2="' + (Math.sin(a) * C.RLINE[bands]).toFixed(1) + '"/>'; }
      h += '<path class="garc" style="stroke:' + esc(s.g.color) + '" d="' + C.arc(R, s.a0 + .5, s.a1 - .5) + '"/>';
      var lab = s.g.label, room = (s.a1 - s.a0) * Math.PI / 180 * RL, per = 7.4 * K;
      if (lab.length * per > room) lab = lab.slice(0, Math.max(2, Math.floor(room / per) - 1)) + "…";
      h += '<text class="gname" style="font-size:' + fs(12) + 'px"><textPath href="#sa' + i + '" startOffset="50%" text-anchor="middle">' + esc(lab.toUpperCase()) + "</textPath></text>";
    });
    h += '<g id="links"></g>';
    var vis = M.on.filter(function (p) { return p.x != null; });
    vis.forEach(function (p) {
      var r = p.r, always = false;   // names on hover or focus only
      h += '<g class="nd b' + p.band + (p.photo ? " ph" : "") + '" style="--gc:' + esc(p.color) + ";--al:" + p.alpha + '" data-id="' + p.id + '" tabindex="-1" role="button" aria-label="' + esc(label(p)) + '" transform="translate(' + p.x.toFixed(1) + "," + p.y.toFixed(1) + ')">';
      h += '<title>' + esc(p.name) + "</title>";
      h += '<circle class="hit" r="' + (r + 5 * K).toFixed(1) + '"/>';
      h += '<g class="dotg"><circle class="disc" r="' + r.toFixed(1) + '"/>';
      if (p.photo) h += '<image href="' + esc(p.photo) + '" x="' + (-r).toFixed(1) + '" y="' + (-r).toFixed(1) + '" width="' + (2 * r).toFixed(1) + '" height="' + (2 * r).toFixed(1) + '" clip-path="url(#pc)" preserveAspectRatio="xMidYMid slice"/><circle class="phring" r="' + r.toFixed(1) + '"/>';
      else h += '<text class="ini" style="font-size:' + (r * .78).toFixed(1) + 'px">' + esc(p.ini) + "</text>";
      h += "</g>";
      if (p.threads.length) h += '<circle class="thr" cx="' + (-r * .78).toFixed(1) + '" cy="' + (-r * .78).toFixed(1) + '" r="' + (r * .3).toFixed(1) + '"/>';
      if (false && p.pinned) h += '<path class="pin" d="M' + (r * .8).toFixed(1) + "," + (-r * 1.12).toFixed(1) + "l" + (r * .32).toFixed(1) + "," + (r * .32).toFixed(1) + "l" + (-r * .32).toFixed(1) + "," + (r * .32).toFixed(1) + "l" + (-r * .32).toFixed(1) + "," + (-r * .32).toFixed(1) + 'z"/>';
      if (false && p.arrow) {   // Data pass: the band follows the owner's number now, so no pins or band-move arrows on the map
        var ux = Math.cos(p.ang), uy = Math.sin(p.ang), d = p.arrow === "in" ? -1 : 1, cx = ux * d * (r + 5 * K), cy = uy * d * (r + 5 * K), s = 3.2 * K, nx = -uy, ny = ux;
        h += '<path class="arw" d="M' + (cx - ux * d * s + nx * s).toFixed(1) + "," + (cy - uy * d * s + ny * s).toFixed(1) + "L" + (cx + ux * d * s * .3).toFixed(1) + "," + (cy + uy * d * s * .3).toFixed(1) + "L" + (cx - ux * d * s - nx * s).toFixed(1) + "," + (cy - uy * d * s - ny * s).toFixed(1) + '"/>';
      }
      h += '<text class="nm' + (always ? " lab" : " hov") + '" style="font-size:' + fs(always ? 12.5 : 12) + 'px" x="0" y="' + (r + 13 * K).toFixed(1) + '">' + esc(p.name + " · " + (p.close != null ? p.close : "—")) + "</text></g>";
    });
    h += '<g class="me" tabindex="-1" aria-hidden="true"><circle class="disc" r="' + ME.toFixed(1) + '"/><text style="font-size:' + fs(12) + 'px">YOU</text></g>';
    svg.innerHTML = h; declutter(svg, K, ME); paint(svg, M, st);
  }

  /* Label layout. Inner and Close labels must never overlap each other, a dot or You: each tries spots around its
     dot, nearest first, then further out with a thin leader line back to the dot, until one is free.
     Good and Wider labels are laid out the same way but only shown on hover, focus or when zoomed in;
     one with no free spot waits for hover or focus. */
  function declutter(svg, K, ME) {
    var nodes = [].slice.call(svg.querySelectorAll("g.nd")), placed = [], dots = [];
    var pos = function (g) { var m = /translate\(([-\d.]+),([-\d.]+)\)/.exec(g.getAttribute("transform") || ""); return m ? [+m[1], +m[2]] : [0, 0]; };
    nodes.forEach(function (g) { var d = g.querySelector(".disc"), p = pos(g), r = (d ? +d.getAttribute("r") : 6) + 1.5 * K; dots.push([p[0] - r, p[1] - r, p[0] + r, p[1] + r, g]); });
    dots.push([-ME - 3 * K, -ME - 3 * K, ME + 3 * K, ME + 3 * K, null]);
    [].forEach.call(svg.querySelectorAll(".bandl"), function (t) { try { var b = t.getBBox(); placed.push([b.x - 2 * K, b.y, b.x + b.width + 2 * K, b.y + b.height]); } catch (e) { /* not drawn yet */ } });
    var hit = function (b, skip, arr) { return arr.some(function (q) { return b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]; }) || dots.some(function (q) { return q[4] !== skip && b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]; }); };
    var run = function (sel, arr, far) {
      nodes.map(function (g) { return { g: g, t: g.querySelector(sel), b: +((/\bb(\d)\b/.exec(g.getAttribute("class")) || [])[1] || 9) }; })
        .filter(function (x) { return x.t; }).sort(function (a, b) { return a.b - b.b; }).forEach(function (L) {
          var bb; try { bb = L.t.getBBox(); } catch (e) { return; } if (!bb || !bb.width) return;
          var p = pos(L.g), d = L.g.querySelector(".disc"), r = d ? +d.getAttribute("r") : 6, pad = 1.5 * K, x0 = 0, y0 = +L.t.getAttribute("y");
          var box = function (cx, cy) { return [p[0] + cx - bb.width / 2 - pad, p[1] + cy - bb.height * .78 - pad, p[0] + cx + bb.width / 2 + pad, p[1] + cy + bb.height * .22 + pad]; };
          var out = [Math.cos(Math.atan2(p[1], p[0])), Math.sin(Math.atan2(p[1], p[0]))];
          var tries = [[0, y0], [0, -r - 5 * K], [bb.width / 2 + r + 4 * K, 4 * K], [-bb.width / 2 - r - 4 * K, 4 * K]];
          for (var ring = 1; ring <= (far ? 9 : 2); ring++) for (var k = 0; k < 12; k++) {
            var a = Math.atan2(out[1], out[0]) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI / 6, dist = r + (8 + ring * 9) * K;
            tries.push([Math.cos(a) * (dist + bb.width * .4 * Math.abs(Math.cos(a))), Math.sin(a) * dist + bb.height * .35]);
          }
          for (var i = 0; i < tries.length; i++) {
            var b = box(tries[i][0], tries[i][1]); if (hit(b, L.g, arr)) continue;
            L.t.setAttribute("x", tries[i][0].toFixed(1)); L.t.setAttribute("y", tries[i][1].toFixed(1)); arr.push(b);
            if (i >= 4) {
              var lx = tries[i][0], ly = tries[i][1] - bb.height * .3, len = Math.hypot(lx, ly) || 1, ln = document.createElementNS(NS, "line");
              ln.setAttribute("class", "lead" + (sel.indexOf("hov") >= 0 ? " hl" : "")); ln.setAttribute("x1", (lx / len * (r + 1)).toFixed(1)); ln.setAttribute("y1", (ly / len * (r + 1)).toFixed(1));
              var side = Math.abs(lx) > bb.width / 2, ex = side ? lx - Math.sign(lx) * bb.width / 2 : lx, ey = side ? ly : ly + (ly > 0 ? -1 : 1) * bb.height * .5;
              ln.setAttribute("x2", ex.toFixed(1)); ln.setAttribute("y2", ey.toFixed(1)); L.g.insertBefore(ln, L.t);
            }
            return;
          }
          L.t.classList.add("hid"); if (sel === "text.nm.lab") L.t.setAttribute("data-unplaced", "1");
        });
    };
    run("text.nm.lab", placed, true);
    run("text.nm.hov", placed.slice(), true);   // Data pass: every name is a hover name now, so it may search further for room
  }

  /* focus, filters and ties: cheap, runs on every selection, hover or keystroke */
  function paint(svg, M, st) {
    var kin = {}, sel = st.sel && M.byId[st.sel] && !M.byId[st.sel].off ? M.byId[st.sel] : null, hov = st.hov && M.byId[st.hov] ? M.byId[st.hov] : null;
    if (sel) sel.links.forEach(function (l) { kin[l.id] = 1; });
    svg.classList.toggle("focus", !!sel); svg.classList.toggle("dimq", filtering(st));
    [].forEach.call(svg.querySelectorAll(".nd"), function (e) {
      var p = M.byId[e.getAttribute("data-id")]; if (!p) return;
      e.classList.toggle("on", !!sel && p.id === sel.id); e.classList.toggle("kin", !!kin[p.id]); e.classList.toggle("miss", !match(p, st)); e.classList.toggle("hv", !!hov && p.id === hov.id);
    });
    var L = "", pairs = [], seen = {}, src = sel || hov;
    /* V2.9.3: You → every partner and every circle-1 person: a direct line to the centre (their links to others are still drawn) */
    M.on.forEach(function (p) { if (p.off || p.x == null || !(p.rel === "Partner" || p.circle === 1 || p.band === 1) || !match(p, st)) return; var d = Math.hypot(p.x, p.y) || 1, ux = p.x / d, uy = p.y / d, k = svg._K || 1, a = 22 * k, b = d - (p.r || 9) - 2 * k; if (b <= a) return;
      L += '<path class="spoke' + (p.rel === "Partner" ? " partner" : "") + (src && src.id === p.id ? " lit" : "") + '" data-spoke="' + p.id + '" d="M' + (ux * a).toFixed(1) + "," + (uy * a).toFixed(1) + "L" + (ux * b).toFixed(1) + "," + (uy * b).toFixed(1) + '"/>'; });
    /* You → person: a recent strained or conflict moment */
    M.on.forEach(function (p) { if (!p.strain || p.x == null || !match(p, st)) return; var d = Math.hypot(p.x, p.y) || 1, ux = p.x / d, uy = p.y / d, k = svg._K || 1, a = 24 * k, b = d - (p.r || 9) - 3 * k;
      L += '<path class="mtie m-' + p.strain + (src && src.id === p.id ? " lit" : "") + '" d="M' + (ux * a).toFixed(1) + "," + (uy * a).toFixed(1) + "L" + (ux * b).toFixed(1) + "," + (uy * b).toFixed(1) + '"><title>' + esc(p.name + ": " + p.strain + " in the last 30 days") + "</title></path>"; });
    if (src) src.links.forEach(function (l) { pairs.push([src, M.byId[l.id]]); });
    if (st.showConn) M.on.forEach(function (a) { a.links.forEach(function (l) { var b = M.byId[l.id]; if (b && !b.off && a.id < b.id) pairs.push([a, b]); }); });
    pairs.forEach(function (pr) {
      var a = pr[0], b = pr[1]; if (!a || !b || a.x == null || b.x == null) return; var k = a.id < b.id ? a.id + b.id : b.id + a.id; if (seen[k]) return; seen[k] = 1;
      var strong = src && (a === src || b === src), mx = (a.x + b.x) / 2 * .7, my = (a.y + b.y) / 2 * .7;
      L += '<path class="tie' + (strong ? " lit" : "") + (/strained|conflict/.test(pr[0] === src ? (src.links.filter(function (l) { return l.id === b.id; })[0] || {}).quality : "") ? " tense" : "") + '" d="M' + a.x.toFixed(1) + "," + a.y.toFixed(1) + "Q" + mx.toFixed(1) + "," + my.toFixed(1) + " " + b.x.toFixed(1) + "," + b.y.toFixed(1) + '"/>';
    });
    var g = svg.querySelector("#links"); if (g) g.innerHTML = L;
  }

  window.PPPeopleSky = { esc: esc, glyph: glyph, av: av, match: match, filtering: filtering, draw: draw, paint: paint, label: label, bandsShown: bandsShown };
})();
