/* Money (Planner V2), in the planner's new look (shared/ui). The stat is net worth. One main page that fits one screen
   (a yellow net-worth card, My actions, four door cards) and four sub-pages: Accounts, Spending, Loans, Savings, each
   with its own address (#/money/accounts …). Every number comes from PPFin (supabase/functions/_shared/fin.js), the same
   code the connector uses, so the page and Claude always agree. The page draws; every save goes through the callbacks
   the host passes in. Missing values show "—", never 0. Nothing here moves money.
   Hide amounts: [ hide € ] blurs every amount; the choice is kept on this device (pp_hide_amounts, shared with Home). */
(function () {
  var F = window.PPFin, P = window.PPMoney = {};
  var PAGES = { accounts: "Accounts", spending: "Spending", loans: "Loans", savings: "Savings" };
  var LEGACY_TAB = { overview: "main", main: "main", accounts: "accounts", spending: "spending", loans: "loans", savings: "savings" };
  var HIDE_KEY = "pp_hide_amounts";
  P.hidden = function () { try { return localStorage.getItem(HIDE_KEY) === "1"; } catch (e) { return false; } };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var num = function (v) { return v == null || v === "" || isNaN(+v) ? null : +v; };
  var r2 = function (v) { return Math.round(v * 100) / 100; };
  var fmt = function (v, short) { return num(v) == null ? "—" : new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: short || Math.abs(v) >= 1000 ? 0 : 2 }).format(v); };
  var dmy = function (d) { return d ? new Date(d + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—"; };
  var dm = function (d) { return d ? new Date(d + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "—"; };
  var monL = function (m) { return new Date(m + "-01T12:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" }); };
  var monS = function (m) { return new Date(m + "-01T12:00:00").toLocaleDateString("en-GB", { month: "short" }); };
  var monY = function (d) { return d ? new Date(String(d).slice(0, 7) + "-01T12:00:00").toLocaleDateString("en-GB", { month: "short", year: "numeric" }) : "—"; };
  var ago = function (n) { return n == null ? "never read" : n === 0 ? "today" : n === 1 ? "yesterday" : n + " days ago"; };
  var I = function (d) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + "</svg>"; };
  var ICON = {
    checking: I('<rect x="3" y="6" width="18" height="12" rx="1.5"/><path d="M3 10h18M7 14.5h3"/>'), savings: I('<path d="M4 18h16M6 18v-6M10 18v-9M14 18v-7M18 18V6"/>'),
    credit_card: I('<rect x="3" y="5.5" width="18" height="13" rx="1.5"/><path d="M3 9.5h18M6.5 14.5h4"/>'), investment: I('<path d="M4 19h16M6 15l4-4 3 3 5-6"/><path d="M15 8h3v3"/>'),
    building_savings: I('<path d="M4 11.5 12 5l8 6.5V19H4z"/><path d="M10 19v-5h4v5"/>'), loan: I('<path d="M4 6h5v4h5v4h5v5"/><path d="M4 19h16"/>'),
    share: I('<circle cx="12" cy="12" r="7.5"/><path d="M12 4.5v15M4.5 12h15"/>'), shared: I('<circle cx="9" cy="12" r="5"/><circle cx="15" cy="12" r="5"/>')
  };
  var UP = I('<path d="M12 19V5M6 11l6-6 6 6"/>'), DN = I('<path d="M12 5v14M6 13l6 6 6-6"/>'), FLAT = I('<path d="M5 12h14"/>');
  /* door icons on a 48 grid, thin lines, drawn in the accent (ink when the card is filled) */
  function arc(cx, cy, r, a0, a1) { var p = function (a) { var t = a * Math.PI / 180; return (cx + r * Math.cos(t)).toFixed(2) + " " + (cy + r * Math.sin(t)).toFixed(2); }; return "M" + p(a0) + "A" + r + " " + r + " 0 " + (a1 - a0 > 180 ? 1 : 0) + " 1 " + p(a1); }
  var D48 = function (d) { return '<svg class="pp-icon" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + d + "</svg>"; };
  var DOOR_ICON = {
    // a vault wall of deposit boxes, one with its dial
    accounts: D48('<rect x="6" y="8" width="36" height="32" rx="1.5"/><path d="M6 18.7h36M6 29.3h36M18 8v32M30 8v32"/><circle cx="36" cy="34.6" r="2.4"/><path d="M10 13.4h4M22 13.4h4M10 24h4M34 24h4"/>'),
    // a circle split into category arcs of different size
    spending: D48('<path d="' + arc(24, 24, 16, -84, 28) + '"/><path d="' + arc(24, 24, 16, 36, 128) + '"/><path d="' + arc(24, 24, 16, 136, 206) + '"/><path d="' + arc(24, 24, 16, 214, 268) + '"/><circle cx="24" cy="24" r="8.5"/>'),
    // a stepped line down to zero
    loans: D48('<path d="M6 40h36"/><path d="M7 10h8v7.5h8V25h8v7.5h7V40"/><circle cx="38" cy="40" r="2"/>'),
    // nested arcs growing outward
    savings: D48('<path d="' + arc(10, 38, 8, -90, 0) + '"/><path d="' + arc(10, 38, 16, -90, 0) + '"/><path d="' + arc(10, 38, 24, -90, 0) + '"/><path d="' + arc(10, 38, 31, -90, 0) + '"/><path d="M10 38h32M10 38V6"/><circle cx="10" cy="38" r="1.6"/>')
  };
  function crop() { return '<i class="pp-cm tl" aria-hidden="true"></i><i class="pp-cm tr" aria-hidden="true"></i><i class="pp-cm bl" aria-hidden="true"></i><i class="pp-cm br" aria-hidden="true"></i>'; }
  function shareLabel(a) { var w = a.details && a.details.sharedWith; return w ? "Shared with " + w : "Shared account"; }

  P.mount = function (host, o) {
    var root = host.shadowRoot || host.attachShadow({ mode: "open" });
    var S = { raw: o.data || {}, snap: o.snapshot || null, netZero: o.netZero || [], today: o.today, theme: o.theme || "light", page: LEGACY_TAB[o.page || o.tab] || null, open: null, month: null, cat: null, payoff: {}, msg: "", msgBad: false, busy: false, hide: P.hidden(), focusTop: false };
    if (!S.page) { var hp = pageFromHash(location.hash); S.page = hp || "main"; }
    var ui = o.uiBase || "shared/ui/";
    if (!document.getElementById("ppuiFonts")) { var fl = document.createElement("link"); fl.id = "ppuiFonts"; fl.rel = "stylesheet"; fl.href = ui + "fonts.css" + (o.ver ? "?v=" + o.ver : ""); document.head.appendChild(fl); }
    var q = o.ver ? "?v=" + o.ver : "";
    root.innerHTML = '<link rel="stylesheet" href="' + ui + "tokens.css" + q + '"><link rel="stylesheet" href="' + ui + "components.css" + q + '"><link rel="stylesheet" href="' + (o.css || "finance/money.css") + '"><div class="mx ppui"></div><div class="tip ppui" role="tooltip" hidden></div>';
    var mx = root.querySelector(".mx"), tip = root.querySelector(".tip"), ro = null;

    /* amounts: A() for text on the page (blurred when hidden), T() for tooltips and labels (words when hidden) */
    function A(v, short) { if (num(v) == null) return '<span class="nv">—</span>'; return '<span class="mv"' + (S.hide ? ' aria-hidden="true"' : "") + ">" + esc(fmt(v, short)) + "</span>" + (S.hide ? '<span class="sr">amount hidden</span>' : ""); }
    function AS(v, short) { if (num(v) == null) return '<span class="nv">—</span>'; return '<span class="mv"' + (S.hide ? ' aria-hidden="true"' : "") + ">" + (v >= 0 ? "+" : "−") + esc(fmt(Math.abs(v), short)) + "</span>" + (S.hide ? '<span class="sr">amount hidden</span>' : ""); }
    /* free text (an action title or note) with amounts in it: those parts blur too */
    var AMT_RE = /(€\s?\d[\d.,]*|\d[\d.,]*\s?(?:€|k\b|EUR\b)|\b\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?\b)/g;
    function AT(t) { var e = esc(t); return S.hide ? e.replace(AMT_RE, function (m) { return '<span class="mv" aria-hidden="true">' + m + '</span><span class="sr">amount hidden</span>'; }) : e; }
    function T(v, short) { return num(v) == null ? "—" : S.hide ? "amount hidden" : fmt(v, short); }
    function trend(delta, goodUp, what) {
      if (num(delta) == null) return '<span class="tr none">no comparison yet</span>';
      var d = r2(delta), dir = d > 0.005 ? "up" : d < -0.005 ? "dn" : "flat";
      return '<span class="tr ' + dir + '">' + (dir === "up" ? UP : dir === "dn" ? DN : FLAT) + "<span>" + (dir === "flat" ? "no change" : (dir === "up" ? "up " : "down ") + A(Math.abs(d))) + "</span>" + (what ? "<small>" + esc(what) + "</small>" : "") + "</span>";
    }

    /* Bank marks: the banks' own logos (Follow-up, 4 Dec), self-hosted in finance/logos/, taken from each bank's website
       icons (Berliner Volksbank, DKB, Scalable Capital). Consors Finanz and any other bank keep a monogram in their colour. */
    var LOGO_BASE = (o.css || "finance/money.css").replace(/money\.css.*$/, "") + "logos/";
    var BANK_LOGO = { volksbank: "volksbank.png", scalable: "scalable.png", dkb: "dkb.png" };
    var BANK_MARK = { volksbank: ["VB", "#0066B3"], scalable: ["SC", "#14161C"], dkb: ["DKB", "#148DEA"], consors: ["CF", "#00589B"] };
    var BANK_LOGIN = { volksbank: ["Berliner Volksbank online banking", "https://www.berliner-volksbank.de"], scalable: ["Scalable Capital", "https://de.scalable.capital"], dkb: ["DKB banking", "https://banking.dkb.de"], consors: ["Consors Finanz", "https://www.consorsfinanz.de"] };
    function bankMark(id, name) {
      if (BANK_LOGO[id]) return '<img class="bk logo" src="' + esc(LOGO_BASE + BANK_LOGO[id]) + '" alt="" width="22" height="22" aria-hidden="true">';   // the name is written beside it
      var m = BANK_MARK[id], txt = m ? m[0] : String(name || "?").split(/\s+/).map(function (w) { return w.charAt(0); }).join("").slice(0, 2).toUpperCase();
      return '<span class="bk' + (m ? "" : " other") + '"' + (m ? ' style="--bk:' + m[1] + '"' : "") + ' aria-hidden="true">' + esc(txt) + "</span>";
    }
    /* Spending categories (Dec): each category name keeps one colour everywhere (circles, chips, lists), from a calm,
       colour-blind-checked palette with no red (red means bad). The order is the alphabetical list of every known
       category, so a colour never moves when a month has fewer categories. */
    var CAT_N = 8;
    function catColor(name) {
      var base = String(name || "").replace(/ \(one-off\)$/, ""), list = catNames(), i = list.indexOf(base);
      if (i < 0) { var h = 0; for (var k = 0; k < base.length; k++) h = (h * 31 + base.charCodeAt(k)) >>> 0; i = h; }
      return "var(--mc-" + (i % CAT_N) + ")";
    }
    /* My actions: the order is fixed when the page loads and kept while you click (re-sorted on the next load only);
       a status click changes only its own card, at once, and stays until its own save comes back */
    var actOrder = null, actPend = {}, actGone = {}, actBack = {};
    function actionList() {
      var acts = (S.raw.actions || []).filter(function (a) { return (!a.archived_at || actBack[a.id]) && !actGone[a.id]; }).map(function (a) { return actPend[a.id] ? Object.assign({}, a, { status: actPend[a.id] }) : a; }), ord = { open: 0, waiting: 1, done: 2 };
      if (!actOrder) actOrder = acts.slice().sort(function (a, b) { return (ord[a.status] - ord[b.status]) || ((a.rank == null ? 99 : a.rank) - (b.rank == null ? 99 : b.rank)) || String(a.title).localeCompare(b.title); }).map(function (a) { return a.id; });
      acts.forEach(function (a) { if (actOrder.indexOf(a.id) < 0) actOrder.push(a.id); });
      return actOrder.map(function (id) { return acts.filter(function (a) { return a.id === id; })[0]; }).filter(Boolean);
    }

    /* ---------- derived data ---------- */
    function model() {
      var raw = S.raw, M = F.model(raw, S.today), Sp = F.spending(raw.transactions, raw.accounts, raw.categories, raw.rules);
      var cur = S.today.slice(0, 7), thisM = Sp.months.filter(function (m) { return m.month === cur; })[0] || null;
      return { M: M, Sp: Sp, thisM: thisM, idx: F.catIndex(raw.categories), hist: F.nwHistory(raw.netWorth, raw.balances) };
    }
    function catNames() {
      var set = {}; (S.raw.categories || []).forEach(function (c) { if (!c.archived_at) set[c.name] = 1; });
      F.DEFAULT_RULES.forEach(function (r) { set[r[1]] = 1; }); (S.raw.rules || []).forEach(function (r) { set[r.category] = 1; });
      return Object.keys(set).sort(function (a, b) { return a.localeCompare(b); });
    }
    /* months for Spending: from transactions; before any are read, from the snapshot (marked). A snapshot line that holds
       rent and a one-off deposit is split (F.splitDeposit): the rent stays a fixed cost, the deposit counts as one-off. */
    function spendMonths(D) {
      if (D.Sp.months.length) return { months: D.Sp.months, snap: false };
      var s = S.snap; if (!s || !(s.monthly || []).length) return { months: [], snap: true };
      var mc = F.splitDeposit(s.monthly_categories || [], s.property || []);
      return { snap: true, months: s.monthly.map(function (m) {
        var cats = {}, fixed = 0, flexible = 0;
        mc.filter(function (c) { return c.month === m.month && num(c.amount); }).forEach(function (c) {
          var g = D.idx[String(c.category).toLowerCase()] || (c.splitFrom ? D.idx[String(c.splitFrom).toLowerCase()] : null);
          var grp = c.oneOff ? "flexible" : g ? (g.category_group === "fixed" ? "fixed" : "flexible") : /^rent\b/i.test(c.category) ? "fixed" : "flexible", v = Math.abs(+c.amount);
          var name = c.category + (c.oneOff ? " (one-off)" : "");
          cats[name] = { name: name, amount: r2(((cats[name] && cats[name].amount) || 0) + v), group: grp, oneOff: !!c.oneOff, mixed: !!c.mixed }; if (grp === "fixed") fixed += v; else flexible += v;
        });
        var hasCats = Object.keys(cats).length;
        return { month: m.month, income: num(m.income), spend: num(m.spend), fixed: hasCats ? r2(fixed) : null, flexible: hasCats ? r2(flexible) : null, categories: cats, internal: 0, net: num(m.income) != null && num(m.spend) != null ? r2(m.income - m.spend) : null };
      }) };
    }

    /* ---------- routes ---------- */
    function pageFromHash(h) { var m = /^#\/?money(?:\/([a-z]+))?\/?(?:[?&].*)?$/.exec(h || ""); if (!m) return null; return m[1] && PAGES[m[1]] ? m[1] : "main"; }
    function hashOf(p) { return "#/money" + (p && p !== "main" ? "/" + p : ""); }
    function showing() { return !!(host.offsetParent !== null); }
    function setRoute(p, push) { if (!showing()) return; var h = hashOf(p); if (location.hash === h) return; try { history[push ? "pushState" : "replaceState"](null, "", location.pathname + location.search + h); } catch (e) { /* file:// */ } }
    function go(p, keyboard) { S.page = p; S.msg = ""; S.cat = null; setRoute(p, true); S.focusTop = !!keyboard; draw(); var top = host.getBoundingClientRect().top + window.scrollY - 70; if (window.scrollY > top) window.scrollTo({ top: Math.max(0, top), behavior: "auto" }); }
    function fromHash() { if (!showing()) return; var p = pageFromHash(location.hash); if (!p || p === S.page) return; S.page = p; S.cat = null; draw(); }
    window.addEventListener("popstate", fromHash); window.addEventListener("hashchange", fromHash);

    /* ---------- charts (drawn at their real size so text stays its real size) ---------- */
    function ticks(lo, hi, n) { var span = hi - lo || 1, step = Math.pow(10, Math.floor(Math.log10(span / n))), err = span / n / step; step *= err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1; var out = []; for (var v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(r2(v)); return out; }
    var kfmt = function (v) { return Math.abs(v) >= 1000 ? (v / 1000).toLocaleString("de-DE", { maximumFractionDigits: 1 }) + "k" : String(Math.round(v)); };
    /* hero: one bar per month. A complete month is its net worth (solid); a month from the older snapshot is what you owned
       then (lighter, hatched, labelled), so the change to real net worth never reads as a crash. */
    var capR = function (w, h) { return Math.max(1, Math.min(w / 2, h / 2, 9)).toFixed(1); };   // a capsule end, never more than the bar allows
    function heroBars(W, H, D) {
      var s = D.hist.slice(-12); if (!s.length) return '<p class="none">Bars appear with the first complete bank read.</p>';
      var val = function (p) { return p.snapshot ? p.own : p.netWorth; };
      var vs = s.map(val).concat(s.map(function (p) { return p.own; })).filter(function (v) { return v != null; }); if (!vs.length) return "";
      var hi = Math.max.apply(null, vs.concat([0])), lo = Math.min.apply(null, vs.concat([0])), T0 = 4, B = 18, span = (hi - lo) || 1;
      var y = function (v) { return T0 + (H - T0 - B) * (hi - v) / span; }, n = s.length, slot = W / n, bw = Math.max(6, Math.min(34, slot * 0.62));
      var g = '<svg class="ch hb" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Net worth per month, ' + n + ' months">';
      g += '<defs><pattern id="hbh" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0v5" class="hbh"/></pattern></defs>';
      g += '<line class="zero" x1="0" x2="' + W + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '"/>';
      s.forEach(function (p, i) {
        var v = val(p); if (v == null) return; var x = slot * i + (slot - bw) / 2, y0 = y(0), y1 = y(v), top = Math.min(y0, y1), h = Math.max(1, Math.abs(y1 - y0));
        // a complete month: what you own (light) behind its net worth (solid), so it compares with the snapshot months
        if (!p.snapshot && p.own != null) { var oy = y(Math.max(0, p.own)); g += '<rect class="own" x="' + x.toFixed(1) + '" y="' + oy.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(1, y0 - oy).toFixed(1) + '" rx="' + capR(bw, y0 - oy) + '"/>'; }
        g += '<rect class="' + (p.snapshot ? "own" : "net") + (i === n - 1 ? " last" : "") + '" x="' + (p.snapshot ? x : x + bw * 0.2).toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + (p.snapshot ? bw : bw * 0.6).toFixed(1) + '" height="' + h.toFixed(1) + '" rx="' + capR(p.snapshot ? bw : bw * 0.6, h) + '"/>';
        if (h > 8) g += '<rect class="caphi" x="' + ((p.snapshot ? x : x + bw * 0.2) + 3).toFixed(1) + '" y="' + (top + 2).toFixed(1) + '" width="' + Math.max(2, (p.snapshot ? bw : bw * 0.6) - 6).toFixed(1) + '" height="2" rx="1"/>';
        if (p.snapshot) g += '<rect class="ownh" x="' + x.toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="' + capR(bw, h) + '" fill="url(#hbh)"/>';
        if (n <= 8 || i % 2 === (n - 1) % 2) g += '<text class="ax" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 4) + '" text-anchor="middle">' + esc(monS(p.month)) + "</text>";
        var t = monL(p.month) + (p.snapshot ? ": what you owned " + T(p.own) + " (older snapshot, debts not included)" : ": net worth " + T(p.netWorth) + ", what you own " + T(p.own) + " (" + dmy(p.date) + ")");
        g += '<rect class="hit" x="' + (slot * i).toFixed(1) + '" y="0" width="' + slot.toFixed(1) + '" height="' + H + '" tabindex="0" role="img" aria-label="' + esc(t) + '" data-tip="' + esc(t) + '"/>';
      });
      return g + "</svg>";
    }
    function line(hist, W, label) {
      if (hist.length < 2) return '<p class="none">' + (hist.length ? "One reading so far. The line appears with the second read." : "No reading yet.") + "</p>";
      var H = 104, L = 8, R = 8, T0 = 10, B = 20, vs = hist.map(function (h) { return h.v; }), lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs), pad = (hi - lo) * 0.15 || Math.abs(hi) * 0.1 || 1; lo -= pad; hi += pad;
      var t0 = Date.parse(hist[0].d), t1 = Date.parse(hist[hist.length - 1].d), x = function (d) { return L + (W - L - R) * (Date.parse(d) - t0) / ((t1 - t0) || 1); }, y = function (v) { return T0 + (H - T0 - B) * (hi - v) / (hi - lo); };
      var g = '<svg class="ch" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(label + " from " + dmy(hist[0].d) + " to " + dmy(hist[hist.length - 1].d)) + '"><line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + (H - B) + '" y2="' + (H - B) + '"/>';
      g += '<polyline class="ln" points="' + hist.map(function (h) { return x(h.d).toFixed(1) + "," + y(h.v).toFixed(1); }).join(" ") + '"/>';
      hist.forEach(function (h, i) { var t = dmy(h.d) + ": " + T(h.v); g += '<circle class="nd" cx="' + x(h.d).toFixed(1) + '" cy="' + y(h.v).toFixed(1) + '" r="' + (i === hist.length - 1 ? 4.5 : 3) + '"/><circle class="hitc" cx="' + x(h.d).toFixed(1) + '" cy="' + y(h.v).toFixed(1) + '" r="11" tabindex="0" role="img" aria-label="' + esc(t) + '" data-tip="' + esc(t) + '"/>'; });
      return g + '<text class="ax" x="' + L + '" y="' + (H - 5) + '">' + esc(dm(hist[0].d)) + '</text><text class="ax" x="' + (W - R) + '" y="' + (H - 5) + '" text-anchor="end">' + esc(dm(hist[hist.length - 1].d)) + "</text></svg>";
    }
    /* Spending: a capsule per month for income (yellow) and one for spending (red: fixed below, flexible above) */
    function capsules(months, W, fromSnap) {
      if (!months.length) return "";
      var H = 176, L = 40, R = 6, T0 = 10, B = 24, mx2 = Math.max.apply(null, months.map(function (m) { return Math.max(m.income || 0, m.spend || 0); }).concat([1])), tk = ticks(0, mx2, 3), top = Math.max(mx2, tk[tk.length - 1]);
      var y = function (v) { return T0 + (H - T0 - B) * (1 - v / top); }, slot = (W - L - R) / months.length, bw = Math.max(5, Math.min(16, slot * 0.28)), cur = S.today.slice(0, 7);
      var g = '<svg class="ch cap" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Income and spending per month' + (fromSnap ? ", from the older snapshot" : "") + '">';
      months.forEach(function (m, i) { if (m.month === S.month) g += '<rect class="band" x="' + (L + slot * i + 1).toFixed(1) + '" y="2" width="' + (slot - 2).toFixed(1) + '" height="' + (H - 4) + '" rx="3"/>'; });
      tk.forEach(function (v) { g += '<line class="' + (v === 0 ? "zero" : "grid") + '" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '"/><text class="ax mv" x="' + (L - 6) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end">' + kfmt(v) + "</text>"; });
      var cap = function (cls, x, v0, v1) { var a = y(v1), b = y(v0), h = Math.max(0, b - a - (v0 > 0 ? 2 : 0)); return h > 0.5 ? '<rect class="' + cls + '" x="' + x.toFixed(1) + '" y="' + a.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="' + Math.min(bw / 2, h / 2).toFixed(1) + '"/>' : ""; };
      months.forEach(function (m, i) {
        var cx = L + slot * (i + 0.5), on = m.month === S.month ? " on" : "";
        if (m.income != null) g += cap("in" + on, cx - bw - 1.5, 0, m.income);
        if (m.spend != null) { var x2 = cx + 1.5; if (m.fixed != null && m.flexible != null && m.fixed + m.flexible > 0) { var k = m.spend / (m.fixed + m.flexible); g += cap("fx" + on, x2, 0, m.fixed * k) + cap("fl" + on, x2, m.fixed * k, m.spend); } else g += cap("fx" + on, x2, 0, m.spend); }
        if (months.length <= 12 || i % 2 === 0) g += '<text class="ax' + (m.month === cur ? " now" : "") + (m.month === S.month ? " sel" : "") + '" x="' + cx.toFixed(1) + '" y="' + (H - 7) + '" text-anchor="middle">' + esc(monS(m.month)) + "</text>";
        var t = monL(m.month) + ": income " + T(m.income) + ", spending " + T(m.spend) + (m.fixed != null ? " (fixed " + T(m.fixed) + ", flexible " + T(m.flexible) + ")" : "");
        g += '<rect class="hit" data-month="' + m.month + '" x="' + (L + slot * i).toFixed(1) + '" y="' + T0 + '" width="' + slot.toFixed(1) + '" height="' + (H - T0 - B) + '" tabindex="0" role="button" aria-pressed="' + (m.month === S.month) + '" aria-label="' + esc(t + ". Show this month") + '" data-tip="' + esc(t) + '"/>';
      });
      return g + "</svg>";
    }
    /* categories as circles (area = amount), two overlapping clusters: fixed costs and flexible spending */
    function pack(items, R) {
      var placed = [], ov = 1.05;   // circles touch with a small gap now that each category has its own fill colour (Dec)
      items.forEach(function (it, n) {
        if (!n) { placed.push({ it: it, x: 0, y: 0, r: it.r }); return; }
        var best = null;
        placed.forEach(function (p) { for (var k = 0; k < 36; k++) { var a = k / 36 * Math.PI * 2, d = (p.r + it.r) * ov, x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
          if (placed.every(function (q) { return Math.hypot(q.x - x, q.y - y) >= (q.r + it.r) * ov - 0.01; })) { var c = Math.hypot(x, y * 1.25); if (!best || c < best.c) best = { x: x, y: y, c: c }; } } });
        placed.push({ it: it, x: best ? best.x : 0, y: best ? best.y : 0, r: it.r });
      });
      return placed;
    }
    function bubbles(cur, W) {
      var all = Object.keys(cur.categories).map(function (k) { return cur.categories[k]; }).filter(function (c) { return c.amount > 0; });
      if (!all.length) return '<p class="none">No categories for this month.</p>';
      var H = Math.max(200, Math.min(300, W * 0.42)), mxA = Math.max.apply(null, all.map(function (c) { return c.amount; })), half = W / 2;
      var g = '<svg class="ch bub" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" role="group" aria-label="Spending by category, ' + all.length + ' categories">';
      [["fixed", "Fixed costs", 0], ["flexible", "Flexible", 1]].forEach(function (grp) {
        var list = all.filter(function (c) { return c.group === grp[0]; }).sort(function (a, b) { return b.amount - a.amount; });
        var cx0 = half * grp[2] + half / 2, cy0 = H / 2 + 8;
        g += '<text class="bl" x="' + (cx0 - 4).toFixed(1) + '" y="14" text-anchor="end">' + esc(grp[1]) + '</text><text class="bl mv" x="' + (cx0 + 4).toFixed(1) + '" y="14">' + esc(fmt(cur[grp[0]], 1)) + "</text>";
        if (!list.length) { g += '<text class="ax" x="' + cx0.toFixed(1) + '" y="' + cy0 + '" text-anchor="middle">nothing this month</text>'; return; }
        var base = Math.min(half, H) * 0.3, items = list.map(function (c) { return { c: c, r: Math.max(7, Math.sqrt(c.amount / mxA) * base) }; }), pl = pack(items);
        var x0 = Math.min.apply(null, pl.map(function (p) { return p.x - p.r; })), x1 = Math.max.apply(null, pl.map(function (p) { return p.x + p.r; })), y0 = Math.min.apply(null, pl.map(function (p) { return p.y - p.r; })), y1 = Math.max.apply(null, pl.map(function (p) { return p.y + p.r; }));
        var sc = Math.min(1.25, (half - 20) / ((x1 - x0) || 1), (H - 34) / ((y1 - y0) || 1)), mxp = (x0 + x1) / 2, myp = (y0 + y1) / 2;
        pl.forEach(function (p) {
          var x = cx0 + (p.x - mxp) * sc, yy = cy0 + (p.y - myp) * sc, r = p.r * sc, c = p.it.c, on = S.cat === c.name;
          var t = c.name + ": " + T(c.amount) + (c.oneOff ? ", one-off, not a fixed cost" : "") + (c.mixed ? ", rent and deposit together" : "");
          g += '<circle class="cc ' + grp[0] + (on ? " on" : "") + '" style="--cc:' + catColor(c.name) + '" cx="' + x.toFixed(1) + '" cy="' + yy.toFixed(1) + '" r="' + r.toFixed(1) + '" tabindex="0" role="button" aria-pressed="' + on + '" data-catc="' + esc(c.name) + '" aria-label="' + esc(t + ". List its transactions") + '" data-tip="' + esc(t) + '"/>';
          if (r >= 24) { var nm = c.name.length > Math.floor(r / 4.2) ? c.name.slice(0, Math.max(3, Math.floor(r / 4.2) - 1)) + "…" : c.name; g += '<text class="cl" x="' + x.toFixed(1) + '" y="' + (yy - 2).toFixed(1) + '" text-anchor="middle">' + esc(nm) + '</text><text class="cl v mv" x="' + x.toFixed(1) + '" y="' + (yy + 13).toFixed(1) + '" text-anchor="middle">' + esc(fmt(c.amount, 1)) + "</text>"; }
        });
      });
      return g + "</svg>";
    }

    /* ---------- the main page ---------- */
    function header(D) {
      var date = new Date(S.today + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
      var left = S.page === "main" ? '<h1 class="mx-t" tabindex="-1">Money <span>· ' + esc(date) + "</span></h1>"
        : '<nav class="mx-crumb" aria-label="Breadcrumb"><button type="button" class="pp-btn br sm" data-go="main">Money</button><span aria-hidden="true">/</span><h1 class="mx-t" tabindex="-1">' + esc(PAGES[S.page]) + "</h1></nav>";
      return '<header class="mx-top">' + left + '<button type="button" class="pp-btn br sm mx-hide" data-hide aria-pressed="' + S.hide + '" title="Blur every amount on this device">hide €</button></header>' +
        (S.msg ? '<p class="mx-msg' + (S.msgBad ? " pp-bad" : "") + '" role="status">' + esc(S.msg) + "</p>" : "");
    }
    function main(D) {
      var M = D.M, tm = D.thisM;
      var cashBit = M.cash == null ? "cash —" : "cash " + A(M.cash, 1) + " <small>(floor " + A(M.cashFloor, 1) + ")</small>";
      var hero = '<section class="mx-hero" aria-label="Net worth"><div class="mx-hh"><span class="lab">Net worth</span>' + (M.incomplete ? '<span class="mx-inc" title="Not every account has a reading from the last ' + F.STALE_DAYS + ' days">incomplete</span>' : "") + "</div>" +
        '<p class="mx-big">' + (M.accounts.length ? A(M.netWorth) : '<span class="nv">—</span>') + "</p>" +
        '<p class="mx-chg">' + (M.changeSince ? trend(M.change, true, "since " + dm(M.changeSince)) : '<span class="tr none">no comparison yet</span>') + "</p>" +
        '<div class="mx-bars" data-chart="hero"></div>' +
        (D.hist.length ? '<p class="mx-leg">' + (D.hist.some(function (p) { return !p.snapshot; }) ? '<span><i class="k net"></i>net worth</span><span><i class="k ownl"></i>what you own</span>' : "") + (D.hist.some(function (p) { return p.snapshot; }) ? '<span><i class="k own"></i>what you owned (older snapshot, no debts)</span>' : "") + '</p>' : "") +
        '<p class="mx-line"><span>' + cashBit + "</span><span>debt " + A(M.debts, 1) + "</span><span>this month " + (tm && tm.net != null ? AS(tm.net, 1) : '<span class="nv" title="Shows once transactions are read">—</span>') + "</span></p>" +
        (M.incomplete ? unread(M) : "") + netZeroLine() + "</section>";
      var acts = actionList(), openN = acts.filter(function (a) { return a.status !== "done"; }).length;
      var actsH = '<section class="pp-frame mx-acts" aria-label="My actions"><span class="pp-frame-l">My actions · ' + openN + " open or waiting</span>" +
        (acts.length ? '<ul class="mx-actl">' + acts.map(function (a) {
          return '<li class="mx-act ' + a.status + '" data-action-card><p class="at">' + AT(a.title) + (a.note ? "<small>" + AT(a.note) + "</small>" : "") + '</p><span class="seg" role="group" aria-label="Status of ' + esc(S.hide ? String(a.title).replace(AMT_RE, "an amount") : a.title) + '">' +
            ["open", "waiting", "done"].map(function (st) { return '<button type="button" class="pp-btn sm" data-action-id="' + esc(a.id) + '" data-status="' + st + '" aria-pressed="' + (a.status === st) + '">' + st[0].toUpperCase() + st.slice(1) + "</button>"; }).join("") + "</span>" +
            (a.status === "done" ? '<button type="button" class="pp-btn br sm mx-arch" data-arch="' + esc(a.id) + '" aria-label="Archive ' + esc(S.hide ? String(a.title).replace(AMT_RE, "an amount") : a.title) + '">Archive</button>' : "") + "</li>";
        }).join("") + "</ul>" : '<p class="none">No actions yet.</p>') +
        archivedList() + '<form class="mx-add" data-form="action"><label class="sr" for="mxAct">New action</label><input id="mxAct" class="pp-input" maxlength="200" placeholder="Add an action from a finance review"><button class="pp-btn br sm" type="submit">Add</button></form></section>';
      return '<div class="mx-home">' + hero + actsH + '<nav class="pp-frame mx-doorsframe" aria-label="Money pages"><span class="pp-frame-l" aria-hidden="true">Areas</span><div class="pp-doors mx-doors">' + doors(D) + "</div></nav></div>";
    }
    /* V2.9.10: the Net 0 goal, the stored score (the same value as get_character, the goal card and voice), percent only */
    function netZeroLine() {
      return (S.netZero || []).map(function (g) {
        var pct = g.score == null ? null : Math.round(g.score);
        return '<p class="mx-line mx-nz"><span>' + esc(g.title) + ": " + (g.done ? "done · 100 %" : pct == null ? "not scored yet" : pct + " % of the starting debt covered") + "</span></p>";
      }).join("");
    }
    /* the accounts that make net worth incomplete: each with its last read, and what to open to refresh it (read-only) */
    /* done actions that were archived: kept, folded, each with Restore */
    function archivedList() {
      var arch = (S.raw.actions || []).filter(function (a) { return (a.archived_at || actGone[a.id]) && !actBack[a.id] && (a.status === "done" || actGone[a.id]); });
      if (!arch.length) return "";
      return '<details class="mx-archd"' + (S.archOpen ? " open" : "") + '><summary>Archived (' + arch.length + ')</summary><ul>' + arch.map(function (a) {
        return '<li><span class="at">' + AT(a.title) + '</span><button type="button" class="pp-btn br sm" data-restore="' + esc(a.id) + '">Restore</button></li>';
      }).join("") + "</ul></details>";
    }
    function unread(M) {
      var st = M.accounts.filter(function (a) { return a.stale; });
      return '<div class="mx-unread"><p class="mx-ul">Not read recently · ' + st.length + '</p><ul>' + st.slice(0, 4).map(function (a) {
        var lg = BANK_LOGIN[a.bank];
        return "<li><span>" + esc((a.bank && a.bank !== "other" ? F.bankName(a.bank) + " " : "") + a.name) + ' · <span class="when">' + (a.never ? "never read" : "last read " + esc(dm(a.asOf))) + "</span></span>" +
          (lg ? '<a class="mx-open" href="' + esc(lg[1]) + '" target="_blank" rel="noopener noreferrer" title="Sign in there, then ask Claude to read it">Open ' + esc(lg[0]) + "</a>" : '<button type="button" class="mx-open" data-go="accounts" data-need="1">How to refresh</button>') + "</li>";
      }).join("") + "</ul>" + '<button type="button" class="mx-miss" data-go="accounts" data-need="1">' + (st.length > 4 ? 'and ' + (st.length - 4) + ' more in Accounts' : 'See them in Accounts') + ' <span aria-hidden="true">→</span></button>' +
        '<p class="mx-uh">Sign in to the bank in Chrome, then tell Claude “read my ' + esc(st[0] && BANK_LOGIN[st[0].bank] ? F.bankName(st[0].bank) : "bank") + ' accounts”. Nothing is changed at the bank.</p></div>';
    }
    function doors(D) {
      var M = D.M, need = M.needsRefresh.length;
      var SM = spendMonths(D), last = SM.months.filter(function (m) { return m.month <= S.today.slice(0, 7); }).slice(-1)[0];
      var spend = D.thisM ? [A(D.thisM.spend, 1) + " this month", T(D.thisM.spend, 1) + " this month"] : last && SM.snap ? [A(last.spend, 1) + " · " + esc(monS(last.month)) + " from snapshot", T(last.spend, 1) + " in " + monL(last.month) + ", from the older snapshot"] : last ? [A(last.spend, 1) + " in " + esc(monS(last.month)), T(last.spend, 1) + " in " + monL(last.month)] : ["—", "no spending read yet"];
      var nextPay = M.loans.map(function (a) { return a.loan.payoffDate; }).filter(Boolean).sort()[0];
      var sav = M.accounts.filter(function (a) { return !a.debt && (a.type === "savings" || a.type === "investment" || a.type === "share" || a.type === "building_savings") && a.mine != null; }), savT = sav.length ? r2(sav.reduce(function (s, a) { return s + a.mine; }, 0)) : null;
      // number first (Dec): the figure leads, the icon is small beside it; amounts stay blurrable (A)
      var sfig = D.thisM ? [A(D.thisM.spend, 1) + "<small>· " + esc(monS(S.today.slice(0, 7))) + "</small>", "this month so far"] : last ? [A(last.spend, 1) + "<small>· " + esc(monS(last.month)) + "</small>", SM.snap ? "from the older snapshot" : "the last month read"] : ['<span class="nv">—</span>', "no spending read yet"];
      var list = [
        ["accounts", "01", "Accounts", M.accounts.length + "<small>" + (M.accounts.length === 1 ? "account" : "accounts") + "</small>", need ? need + (need === 1 ? " needs" : " need") + " a read" : "all read", M.accounts.length + " accounts, " + (need ? need + " need a read" : "all read")],
        ["spending", "02", "Spending", sfig[0], sfig[1], spend[1]],
        ["loans", "03", "Loans", M.loans.length ? A(M.loanDebt, 1) + "<small>owed</small>" : "None", M.loans.length ? (nextPay ? "payoff " + esc(monY(nextPay)) : "no payoff date yet") : "no loans", M.loans.length ? T(M.loanDebt, 1) + " owed" + (nextPay ? ", paid off " + monY(nextPay) : "") : "no loans"],
        ["savings", "04", "Savings", savT == null ? '<span class="nv">—</span>' : A(savT, 1) + "<small>together</small>", savT == null ? "none read yet" : "savings and investments", savT == null ? "none read yet" : T(savT, 1) + " together"]
      ];
      return list.map(function (d) {
        return '<button type="button" class="pp-door pp-door-num mx-door" data-go="' + d[0] + '" aria-label="' + esc(d[2] + ": " + d[5]) + '"><span class="pp-door-h"><b>' + d[1] + "</b><span>" + d[2] + '</span></span><span class="pp-door-b"><span class="pp-door-f pp-crop sm">' + DOOR_ICON[d[0]] + '</span><span class="pp-door-fig">' + d[3] + '<small class="pp-door-sub2" aria-hidden="true">' + d[4] + '</small></span></span><span class="pp-door-s">' + d[4] + "</span></button>";
      }).join("");
    }

    /* ---------- Accounts ---------- */
    function accRow(a) {
      var open = S.open === a.id, sub = (a.type === "shared" ? shareLabel(a) : a.typeName + (a.shared ? " · " + shareLabel(a) : "")) + (a.last4 ? " · …" + a.last4 : "");
      var val = a.shared ? A(a.mine) : (a.debt && a.balance != null ? '<span class="mv">−</span>' : "") + A(a.balance);
      return '<li class="acc' + (open ? " open" : "") + (a.stale ? " stale" : "") + '"><button class="row" type="button" data-acc="' + esc(a.id) + '" aria-expanded="' + open + '"><span class="ic">' + (ICON[a.type] || ICON.checking) + '</span><span class="nm"><b>' + esc(a.name) + "</b><small>" + esc(sub) + "</small></span>" +
        '<span class="bal' + (a.debt ? " debt" : "") + '"><b>' + (a.never ? '<span class="nv">—</span>' : val) + "</b><small>" + (a.shared && !a.never ? esc(a.shareMode === "amount" ? "yours: fixed amount" : F.shareText(a)) + " · " : "") + (a.asOf ? esc(dm(a.asOf)) + " · " + esc(ago(a.ageDays)) : "never read") + (a.stale && !a.never ? " · needs a read" : "") + "</small></span></button>" + (open ? accDetail(a) : "") + "</li>";
    }
    function accDetail(a) {
      var d = a.details || {}, rows = [];
      if (a.shared) rows.push(["Whole account", A(a.balance)], ["My share", esc(a.shareAssumed ? "assumed " + Math.round(a.share * 100) + " %, never confirmed" : a.shareMode === "amount" ? "yours: a fixed amount" + (a.balance != null && a.shareAmount > a.balance ? " (capped at the balance)" : "") : "yours: " + Math.round(a.share * 100) + " %") + " · " + A(a.mine)]);
      if (a.loan) rows.push(["Rate", a.loan.rate == null ? "—" : a.loan.rate.toLocaleString("de-DE") + " %"], ["Monthly payment", A(a.loan.payment)], ["Paid off by", a.loan.payoffDate ? dmy(a.loan.payoffDate) : "—"]);
      if (a.type === "investment") rows.push(["Gain", num(d.gainEur) == null ? "—" : AS(+d.gainEur) + (num(d.gainPct) != null ? " · " + d.gainPct + " %" : "")], ["Sparplan", num(d.sparplan) == null ? "—" : A(d.sparplan) + " a month"]);
      var tx = (S.raw.transactions || []).filter(function (t) { return t.account_id === a.id && !t.archived_at; }).sort(function (x, y) { return x.date < y.date ? 1 : -1; }), list = catNames();
      return '<div class="det">' + (rows.length ? '<dl class="kv">' + rows.map(function (r) { return "<div><dt>" + r[0] + "</dt><dd>" + r[1] + "</dd></div>"; }).join("") + "</dl>" : "") + (a.shared && !a.debt ? shareForm(a) : "") +
        '<p class="lab">' + (a.debt ? "Owed over time" : "Balance over time") + '</p><div class="chartbox" data-chart="acc" data-id="' + esc(a.id) + '"></div>' +
        '<p class="lab">Transactions' + (tx.length ? " · " + tx.length : "") + "</p>" + (tx.length ? '<ul class="tx">' + tx.slice(0, 60).map(function (t) { return txRow(t, list); }).join("") + "</ul>" + (tx.length > 60 ? '<p class="quiet">The latest 60 of ' + tx.length + ".</p>" : "") : '<p class="none">No transactions read for this account yet.</p>') + "</div>";
    }
    /* V2.1: set my share of a shared account, as a percentage or a fixed amount (capped at the balance) */
    function shareForm(a) {
      var m = a.shareMode === "amount" ? "amount" : "percent", v = m === "amount" ? (S.hide ? "" : a.shareAmount) : Math.round(a.share * 100);
      return '<form class="mx-share" data-form="share" data-id="' + esc(a.id) + '"><fieldset><legend>Your share of this account</legend>' +
        '<label><input type="radio" name="mode" value="percent"' + (m === "percent" ? " checked" : "") + '> Percentage</label><label><input type="radio" name="mode" value="amount"' + (m === "amount" ? " checked" : "") + '> Fixed amount (€)</label></fieldset>' +
        '<label class="v">Value<input class="pp-input" type="number" name="val" min="0" step="0.01" inputmode="decimal" value="' + esc(v == null ? "" : v) + '"' + (S.hide && m === "amount" ? ' placeholder="hidden"' : "") + ' aria-describedby="sh-' + esc(a.id) + '"></label>' +
        '<button class="pp-btn br primary sm" type="submit">Save share</button>' + (a.shareAssumed ? "" : '<button class="pp-btn br sm" type="button" data-share-reset="' + esc(a.id) + '">Back to assumed 50 %</button>') +
        '<small id="sh-' + esc(a.id) + '">A percentage of the whole balance, or a fixed amount that stays yours until you change it; it never counts more than the balance. Or tell Claude “my part of the shared account is …”.</small></form>';
    }
    function txRow(t, list, showAcc) {
      var internal = t.internal || t.kind === "internal", a = showAcc ? (S.raw.accounts || []).filter(function (x) { return x.id === t.account_id; })[0] : null, v = +t.amount;
      return '<li><span class="d">' + esc(dm(t.date)) + '</span><span class="w"><b>' + esc(t.counterparty || "—") + "</b>" + (t.purpose || a ? "<small>" + esc([a ? a.name : "", t.purpose].filter(Boolean).join(" · ")) + "</small>" : "") + '</span><span class="c">' +
        (internal ? '<i class="pp-chip">Between my accounts</i>' : t.category ? '<i class="pp-chip cat" style="--cc:' + catColor(t.category) + '">' + esc(t.category) + "</i>" : list ? catPick(t, list) : "") + '</span><span class="amt ' + (v > 0 ? "in" : "out") + '">' + AS(v) + "</span></li>";
    }
    function catPick(t, list) {
      return '<span class="pick"><select class="pp-input" data-cat="' + esc(t.id) + '" aria-label="Category for ' + esc(t.counterparty || "this transaction") + '"><option value="">Choose a category…</option>' + list.map(function (c) { return "<option>" + esc(c) + "</option>"; }).join("") + "</select>" +
        (t.counterparty ? '<label class="sim"><input type="checkbox" data-rule="' + esc(t.id) + '"> Same for “' + esc(t.counterparty.slice(0, 30)) + '” from now on</label>' : "") + "</span>";
    }
    function accounts(D) {
      var M = D.M, h = "";
      if (!M.accounts.length) return '<section class="pp-frame mx-empty"><span class="pp-frame-l">No accounts yet</span><p>Sign in to a bank in Chrome, then ask Claude to read it, for example “read my Volksbank accounts and update Money”. Balances and transactions appear here.</p></section>';
      if (M.needsRefresh.length) h += '<section class="mx-need" aria-label="Needs a read"><p class="lab">Needs a read · ' + M.needsRefresh.length + '</p><p class="quiet">Not updated in the last ' + F.STALE_DAYS + " days, or never read. Net worth leaves them out or uses their last reading until then. Sign in to the bank, then ask Claude to read it.</p><ul>" +
        M.needsRefresh.map(function (a) { return "<li>" + (a.bank && a.bank !== "other" ? "<b>" + esc(F.bankName(a.bank)) + "</b> " : "") + esc(a.name) + ' <span class="quiet">' + (a.never ? "never read" : "last read " + esc(dmy(a.asOf)) + " · " + esc(ago(a.ageDays))) + "</span></li>"; }).join("") + "</ul></section>";
      h += '<div class="banks">' + M.banks.map(function (b) {
        return '<section class="mx-panel bank" aria-label="' + esc(b.name) + '"><header class="sh"><h2>' + bankMark(b.id, b.name) + esc(b.name) + '</h2><p class="tot">' + A(b.total) + "<small>" + (b.shared ? "my share" : "total") + '</small></p></header><ul class="accs">' + b.accounts.map(accRow).join("") + "</ul></section>";
      }).join("") + "</div>";
      var shared = M.accounts.filter(function (a) { return a.shared; });
      h += '<details class="pp-frame mx-set"><summary>Settings</summary><form data-form="settings" class="sg"><label>Cash floor (€)<input class="pp-input" type="number" min="0" step="100" name="floor" value="' + esc(S.hide ? "" : M.cashFloor) + '"' + (S.hide ? ' placeholder="hidden"' : "") + "></label>" +
        shared.map(function (a) { return '<label>' + esc(a.name) + ' is shared with<input class="pp-input" maxlength="40" data-with="' + esc(a.id) + '" value="' + esc((a.details && a.details.sharedWith) || "") + '" placeholder="a first name"></label>'; }).join("") +
        '<div class="end"><button class="pp-btn br primary" type="submit">Save settings</button></div></form></details>';
      return h;
    }

    /* ---------- Spending ---------- */
    var PERSONAL = /(gaming|steam|hobb|cloth|fashion|shopping|personal|haircut|friseur|fitness|gym|wellhub|sport|mobile|phone|book|music|stream|subs|gift)/i;
    function sec(label, body, cls) { return '<section class="pp-frame mx-sec' + (cls ? " " + cls : "") + '" aria-label="' + esc(label) + '"><span class="pp-frame-l">' + esc(label) + "</span>" + body + "</section>"; }
    function spending(D) {
      var SM = spendMonths(D), months = SM.months.slice(-12), h = "";
      var src = '<p class="mx-src"><b>Data:</b> ' + (SM.snap ? "the older monthly snapshot (totals and categories per month). No transactions have been read from the banks yet." : "transactions read from the banks. Moves between your own accounts and money put into savings are left out; on the shared account only your share counts.") + "</p>";
      if (!months.length) return src + sec("No spending yet", '<p class="none">Spending appears once transactions are read from the banks.</p>');
      var cur = months.filter(function (m) { return m.month === S.month; })[0] || months[months.length - 1]; S.month = cur.month;
      var past = SM.months.filter(function (m) { return m.month < cur.month; }).slice(-6), avg = function (k) { var l = past.filter(function (m) { return m[k] != null; }); return l.length ? r2(l.reduce(function (s, m) { return s + m[k]; }, 0) / l.length) : null; };
      var vs = function (v, a) { if (v == null || a == null || !a) return '<span class="tn">no average yet</span>'; var p = Math.round((v - a) / a * 100); return '<span class="tn">' + (p === 0 ? "the same as" : Math.abs(p) + " % " + (p > 0 ? "above" : "below")) + " your average of " + A(a, 1) + "</span>"; };
      h += src + sec("Income and spending per month", '<div class="chartbox" data-chart="cap"></div><p class="mx-leg"><span><i class="k in"></i>Income</span><span><i class="k fx"></i>Fixed costs</span><span><i class="k fl"></i>Flexible</span><span class="quiet">Pick a month in the chart</span></p>' +
        '<h2 class="mx-h2">' + esc(monL(cur.month)) + '</h2><div class="sum">' + [["Income", cur.income, avg("income")], ["Spending", cur.spend, avg("spend")], ["Fixed costs", cur.fixed, avg("fixed")], ["Flexible", cur.flexible, avg("flexible")]].map(function (r) { return '<div class="mx-tile"><p class="lab">' + r[0] + '</p><p class="v">' + A(r[1]) + "</p>" + vs(r[1], r[2]) + "</div>"; }).join("") + "</div>" +
        (cur.internal ? '<p class="quiet">Moved between your own accounts this month: ' + A(cur.internal) + " (not counted).</p>" : "") + (cur.invested ? '<p class="quiet">Put into savings and investments: ' + A(cur.invested) + " (not counted as spending).</p>" : ""));
      // categories as circles, and the selected one's transactions
      var catList = "";
      if (S.cat && cur.categories[S.cat]) {
        var c = cur.categories[S.cat], txs = (S.raw.transactions || []).filter(function (t) { return !t.archived_at && t.category && (t.category === S.cat || t.category === S.cat.replace(/ \(one-off\)$/, "")) && String(t.date).slice(0, 7) === cur.month; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
        catList = '<div class="mx-catl" aria-live="polite"><p class="lab">' + esc(c.name) + " · " + esc(monL(cur.month)) + " · " + A(c.amount) + (c.oneOff ? " · one-off, not a fixed cost" : "") + '</p>' + (txs.length ? '<ul class="tx">' + txs.map(function (t) { return txRow(t, null, true); }).join("") + "</ul>" : '<p class="none">' + (SM.snap ? "The older snapshot has only the month’s total for this category; its transactions appear once they are read from the banks." : "No transactions in this category this month.") + "</p>") + "</div>";
      }
      h += sec("Categories · " + monL(cur.month), '<div class="chartbox" data-chart="bub"></div><p class="quiet">Circle size is the amount. Pick a circle to list its transactions.</p>' + catList);
      // shared account and fully-mine categories
      var shared = D.M.accounts.filter(function (a) { return a.shared; });
      if (shared.length) {
        var cats = (S.raw.categories || []).filter(function (c) { return !c.archived_at; }), marked = cats.filter(function (c) { return c.fully_mine; });
        var onShared = {}; (S.raw.transactions || []).forEach(function (t) { if (shared.some(function (a) { return a.id === t.account_id; }) && t.category) onShared[t.category] = 1; });
        var sugg = cats.filter(function (c) { return !c.fully_mine && onShared[c.name] && PERSONAL.test(c.name) && c.category_group !== "income" && c.category_group !== "internal"; });
        h += sec(shared.map(shareLabel).join(", "), '<p>On the shared account your share (' + shared.map(function (a) { return Math.round(a.share * 100) + " %"; }).join(", ") + ") of each transaction counts. A category marked “fully mine” counts in full.</p>" +
          '<p class="lab">Fully mine</p>' + (marked.length ? '<ul class="chips">' + marked.map(function (c) { return '<li><i class="pp-chip">' + esc(c.name) + '</i><button type="button" class="pp-btn icon sm" data-mine="' + esc(c.id) + '" data-val="0" aria-label="Stop counting ' + esc(c.name) + ' in full">×</button></li>'; }).join("") + "</ul>" : '<p class="none">No category is marked yet.</p>') +
          '<p class="lab">Suggested</p>' + (sugg.length ? '<p>These look personal and appear on the shared account: <b>' + sugg.map(function (c) { return esc(c.name); }).join(", ") + '</b>.</p><button class="pp-btn br" type="button" data-mine-all="' + esc(sugg.map(function (c) { return c.id; }).join(",")) + '">Mark these as fully mine</button>' : '<p class="none">' + (Object.keys(onShared).length ? "Nothing to suggest." : "Suggestions appear once the shared account’s transactions are read.") + "</p>"));
      }
      // subscriptions
      var subs = F.subscriptions(S.raw.transactions, S.today, S.raw.categories), subSnap = !subs.length && S.snap && (S.snap.subscriptions || []).length;
      if (subSnap) subs = S.snap.subscriptions.map(function (x) { return { name: x.name, monthly: num(x.monthly), lastCharge: x.last_charge || null, note: x.note }; });
      h += sec("Subscriptions" + (subs.length ? "" : ""), (subs.length ? '<p class="tot">' + A(r2(subs.reduce(function (s, x) { return s + (x.monthly || 0); }, 0))) + " <small>a month</small></p>" : "") +
        (subSnap ? '<p class="quiet">From the older snapshot.</p>' : !subs.length ? '<p class="none">Repeating charges show here once two months of transactions are read.</p>' : '<p class="quiet">Charged in at least two of the last four months at a similar amount.</p>') +
        (subs.length ? '<ul class="subs">' + subs.map(function (x) { return "<li><b>" + esc(x.name) + "</b><span>" + (x.lastCharge ? "last " + esc(dmy(x.lastCharge)) : "—") + (x.note ? " · " + esc(x.note) : "") + '</span><span class="amt">' + A(x.monthly) + "</span></li>"; }).join("") + "</ul>" : ""));
      // property, from the snapshot
      var prop = (S.snap && S.snap.property) || [];
      if (prop.length) h += sec("Property", '<p class="quiet">From the older snapshot.</p><ul class="subs">' + prop.map(function (p) { return "<li><b>" + esc(p.item) + "</b><span>" + (S.hide ? "" : esc(p.note || "")) + '</span><span class="amt">' + (num(p.monthly) == null ? "—" : A(p.monthly) + " a month") + "</span></li>"; }).join("") + "</ul>");
      // to check
      var tc = D.Sp.toCheck.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }), list = catNames();
      h += sec("To check" + (tc.length ? " · " + tc.length : ""), tc.length ? '<p class="quiet">' + tc.length + (tc.length === 1 ? " transaction the rules could not place" : " transactions the rules could not place") + '</p><ul class="tx">' + tc.slice(0, 80).map(function (t) { return txRow(t, list, true); }).join("") + "</ul>" : '<p class="none">Nothing to check.</p>');
      // categories and their groups
      var cl = (S.raw.categories || []).filter(function (c) { return !c.archived_at; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
      if (cl.length) h += '<details class="pp-frame mx-set"><summary>Categories and groups</summary><p class="quiet">Fixed costs are regular bills (rent, insurance, contracts). Change a group here and Spending follows.</p><ul class="cgl">' + cl.map(function (c) {
        return "<li><span>" + esc(c.name) + '</span><select class="pp-input" data-group="' + esc(c.id) + '" aria-label="Group for ' + esc(c.name) + '">' + [["fixed", "Fixed"], ["flexible", "Flexible"], ["income", "Income"], ["internal", "Between my accounts"], ["investment", "Savings and investing"], ["loan", "Loan payment"]].map(function (g) { return '<option value="' + g[0] + '"' + (c.category_group === g[0] ? " selected" : "") + ">" + g[1] + "</option>"; }).join("") + "</select></li>";
      }).join("") + "</ul></details>";
      return h;
    }

    /* ---------- Loans ---------- */
    function loans(D) {
      var M = D.M; if (!M.loans.length) return sec("No loans", '<p class="none">Loans appear here once a bank read includes them.</p>');
      var h = '<section class="mx-sum1" aria-label="Total owed"><p class="lab">Owed on loans</p><p class="mx-big2">' + A(M.loanDebt) + '</p><p class="quiet">Sorted by interest rate, highest first: the top one costs the most. The credit card counts in net worth but is not listed here.' + (M.loans.some(function (a) { return a.never; }) ? " A loan that was never read is left out of the total." : "") + "</p></section>";
      h += '<div class="loans">' + M.loans.map(function (a) {
        var l = a.loan, pr = l.progress == null ? null : Math.round(l.progress * 100), tp = l.timeProgress == null ? null : Math.round(l.timeProgress * 100), when = S.payoff[a.id] || F.addMonths(S.today, 12), ep = F.earlyPayoff(a.balance, l.rate, l.payment, S.today, when);
        var bar = pr != null ? ['<div class="prog" role="img" aria-label="' + pr + ' percent paid off"><i style="width:' + pr + '%"></i></div>', pr + " % paid off" + (l.original ? " of " + A(l.original) : "")]
          : tp != null ? ['<div class="prog time" role="img" aria-label="' + tp + ' percent of the term passed"><i style="width:' + tp + '%"></i></div>', tp + " % of the term has passed (the original amount is not known, so this is time, not money)"]
          : ['<div class="prog none" role="img" aria-label="Paid-off share unknown"></div>', "Paid-off share appears once the original amount or the start date is known."];
        return '<section class="mx-panel loan" aria-label="' + esc(a.name) + '"><header class="sh"><h2>' + esc(a.name) + '</h2><p class="rate">' + (l.rate == null ? "rate —" : l.rate.toLocaleString("de-DE") + " %") + "</p></header>" + '<p class="quiet">' + esc([l.lender, a.bank && a.bank !== "other" ? F.bankName(a.bank) : ""].filter(Boolean).join(" · ")) + "</p>" +
          '<dl class="kv"><div><dt>Left to pay</dt><dd>' + (a.never ? '<span class="nv">—</span>, needs a read' : A(a.balance)) + "</dd></div><div><dt>Monthly payment</dt><dd>" + A(l.payment) + "</dd></div><div><dt>Paid off by</dt><dd>" + (l.payoffDate ? esc(dmy(l.payoffDate)) : "—") + "</dd></div><div><dt>Interest still to pay</dt><dd>" + A(l.futureInterest) + "</dd></div></dl>" +
          bar[0] + '<p class="quiet">' + bar[1] + (a.never ? " · No reading yet: ask Claude to read it at the next bank read." : a.asOf ? " · read " + esc(dmy(a.asOf)) : "") + "</p>" +
          '<div class="early"><p class="lab">Pay it off early · estimate</p><label>On <input class="pp-input" type="date" data-payoff="' + esc(a.id) + '" value="' + esc(when) + '" min="' + esc(F.addMonths(S.today, 1)) + '"></label>' +
          (ep ? '<p>Left on that date: <b>' + A(ep.balance) + "</b> · interest saved: <b>" + A(ep.interestSaved) + '</b></p><p class="quiet">An estimate from the rate and monthly payment. The bank’s payoff quote is the real number.</p>' : '<p class="none">Needs the balance, rate and monthly payment.</p>') + "</div></section>";
      }).join("") + "</div>";
      return h;
    }

    /* ---------- Savings ---------- */
    function savings(D) {
      var M = D.M, list = M.accounts.filter(function (a) { return !a.debt && (a.type === "savings" || a.type === "investment" || a.type === "share" || a.type === "building_savings"); });
      if (!list.length) return sec("No savings yet", '<p class="none">They appear here once a bank read includes them.</p>');
      var tot = list.filter(function (a) { return a.mine != null; }), H = {};
      (S.raw.holdings || []).forEach(function (x) { if (x.archived_at) return; var k = x.account_id; if (!H[k] || x.as_of > H[k].d) H[k] = { d: x.as_of, rows: [] }; if (x.as_of === H[k].d) H[k].rows.push(x); });
      var h = '<section class="mx-sum1" aria-label="Savings together"><p class="lab">Savings and investments together</p><p class="mx-big2">' + (tot.length ? A(r2(tot.reduce(function (s, a) { return s + a.mine; }, 0))) : '<span class="nv">—</span>') + "</p></section><div class=\"savs\">";
      h += list.map(function (a) {
        var d = a.details || {}, val = num(d.value) != null ? +d.value : a.balance, gain = num(d.gainEur), pct = num(d.gainPct), putIn = val != null && gain != null ? r2(val - gain) : null;
        var hold = H[a.id] ? H[a.id].rows.map(function (x) { return { name: x.name, isin: x.isin, quantity: x.quantity, value: x.value }; }) : Array.isArray(d.holdings) ? d.holdings : [];
        return '<section class="mx-panel sav" aria-label="' + esc(a.name) + '"><header class="sh"><h2>' + esc(a.name) + '</h2><p class="tot">' + A(val) + "<small>" + esc(a.typeName) + (a.asOf ? " · " + esc(dm(a.asOf)) : " · never read") + "</small></p></header>" +
          '<dl class="kv"><div><dt>Put in</dt><dd>' + A(putIn) + "</dd></div><div><dt>Earned</dt><dd>" + (gain == null ? '<span class="nv">—</span>' : AS(gain)) + (pct == null ? "" : " · " + (pct >= 0 ? "+" : "") + pct.toLocaleString("de-DE") + " %") + "</dd></div>" + (num(d.sparplan) != null ? "<div><dt>Sparplan</dt><dd>" + A(d.sparplan) + " a month</dd></div>" : "") + "</dl>" +
          '<p class="lab">Value over time</p><div class="chartbox" data-chart="acc" data-id="' + esc(a.id) + '"></div>' +
          (hold.length ? '<p class="lab">Holdings' + (H[a.id] ? " · " + esc(dmy(H[a.id].d)) : "") + '</p><ul class="subs">' + hold.map(function (x) { return "<li><b>" + esc(x.name) + "</b><span>" + (x.isin ? esc(x.isin) : "") + (num(x.quantity) != null ? " · " + esc(x.quantity) + " units" : "") + '</span><span class="amt">' + A(x.value) + "</span></li>"; }).join("") + "</ul>" : (a.type === "investment" ? '<p class="none">Holdings show when a read includes them.</p>' : "")) + "</section>";
      }).join("");
      return h + "</div>";
    }

    /* ---------- draw ---------- */
    function fit() {
      var hr = host.getBoundingClientRect(), top = Math.max(0, hr.top + window.scrollY), vh = Math.max(360, (document.documentElement.clientHeight || window.innerHeight) - top);
      mx.style.setProperty("--mx-vh", vh + "px");
      // the main page fills what is left under the header (and a message line, when there is one)
      var home = root.querySelector(".mx-home"); if (home) mx.style.setProperty("--mx-homeh", Math.max(300, vh - (home.getBoundingClientRect().top - hr.top) - (window.innerHeight <= 640 ? 10 : 18)) + "px");
    }
    function focusKey() { var a = root.activeElement; if (!a || !a.dataset) return null; var d = a.dataset; return d.actionId ? '[data-action-id="' + d.actionId + '"][data-status="' + d.status + '"]' : d.go ? '[data-go="' + d.go + '"]' : d.hide != null ? "[data-hide]" : d.month ? '[data-month="' + d.month + '"]' : d.catc ? '[data-catc="' + d.catc.replace(/"/g, '\\"') + '"]' : d.acc ? '[data-acc="' + d.acc + '"]' : d.payoff ? '[data-payoff="' + d.payoff + '"]' : null; }
    function draw() {
      var fk = focusKey();
      mx.dataset.theme = S.theme; tip.dataset.theme = S.theme; tip.hidden = true; mx.classList.toggle("hide", S.hide); mx.dataset.page = S.page;
      var D = model(), body = S.page === "accounts" ? accounts(D) : S.page === "spending" ? spending(D) : S.page === "loans" ? loans(D) : S.page === "savings" ? savings(D) : main(D);
      mx.innerHTML = '<div class="mx-wrap">' + header(D) + (S.page === "main" ? '<pp-scorebar pillar="money" class="mx-score"' + (S.hide ? " hide-amounts" : "") + "></pp-scorebar>" : "") + '<div class="mx-page">' + body + "</div></div>";   // V2.9.3: the Money score bar (shared/scorebar.js), amounts blurred with the page
      fit(); charts(D);
      if (S.focusTop) { S.focusTop = false; var t = root.querySelector(".mx-t"); if (t) t.focus(); }
      else if (fk) { var el = root.querySelector(fk); if (el) el.focus(); }
    }
    function charts(D) {
      root.querySelectorAll(".chartbox,.mx-bars").forEach(function (box) {
        var W = Math.max(200, Math.floor(box.clientWidth || 600)), k = box.dataset.chart;
        if (k === "hero") { var Hh = Math.max(60, Math.floor(box.clientHeight || 120)); box.innerHTML = heroBars(W, Hh, D); box.dataset.h = Hh; }
        else if (k === "cap") { var SM = spendMonths(D); box.innerHTML = capsules(SM.months.slice(-12), W, SM.snap); }
        else if (k === "bub") { var SM2 = spendMonths(D), cur = SM2.months.filter(function (m) { return m.month === S.month; })[0]; box.innerHTML = cur ? bubbles(cur, W) : ""; }
        else if (k === "acc") { var a = D.M.accounts.filter(function (x) { return x.id === box.dataset.id; })[0]; box.innerHTML = a ? line(a.history, W, a.debt ? "Owed" : "Value") : ""; }
        box.dataset.w = W;
      });
      if (window.ResizeObserver && !ro) {
        ro = new ResizeObserver(function () { fit(); var need = [].some.call(root.querySelectorAll(".chartbox,.mx-bars"), function (b) { return Math.abs((+b.dataset.w || 0) - Math.floor(b.clientWidth)) > 8 || (b.dataset.h && Math.abs(+b.dataset.h - Math.floor(b.clientHeight)) > 8); }); if (need) charts(model()); });
        ro.observe(mx);
      }
    }
    window.addEventListener("resize", function () { fit(); });
    function run(p, msg) { S.busy = true; S.msgBad = false; return Promise.resolve(p).then(function (d) { if (d) S.raw = d; S.msg = msg || ""; }, function (e) { S.msg = "Couldn’t save. Check your connection and try again."; S.msgBad = true; if (window.console) console.warn(e); }).then(function () { S.busy = false; draw(); }); }
    function showTip(el) { var t = el.getAttribute("data-tip"); if (!t) return; tip.textContent = t; tip.hidden = false; var r = el.getBoundingClientRect(), hr = host.getBoundingClientRect(); var x = r.left + r.width / 2 - hr.left, y = r.top - hr.top; tip.style.left = Math.max(8, Math.min(hr.width - 8 - tip.offsetWidth, x - tip.offsetWidth / 2)) + "px"; tip.style.top = Math.max(4, y - tip.offsetHeight - 8) + "px"; }
    function hideTip() { tip.hidden = true; }
    /* one card's status: shown at once and saved by its id. One card's saves run one after another, in click order, so the
       database ends on the last click; the page shows the last click until that card's saves are done and agree. */
    var actChain = {}, actQueued = {};
    /* archive a done action (it moves into "Archived (n)") or restore it; nothing is deleted; saved by its id */
    function archiveAction(id, archive) {
      if (archive) { actGone[id] = 1; delete actBack[id]; } else { actBack[id] = 1; delete actGone[id]; S.archOpen = true; }
      if (!archive) { actOrder = actOrder || []; if (actOrder.indexOf(id) < 0) actOrder.push(id); }
      draw();
      var next = archive ? root.querySelector(".mx-archd summary") || root.querySelector("[data-action-id]") : root.querySelector('[data-action-id="' + id + '"][data-status="done"]'); if (next) next.focus();
      Promise.resolve(o.onArchiveAction ? o.onArchiveAction({ id: id, archived: archive }) : null).then(function (d) {
        if (d) { S.raw = d; delete actGone[id]; delete actBack[id]; }
        else (S.raw.actions || []).forEach(function (a) { if (a.id === id) a.archived_at = archive ? new Date().toISOString() : null; });
        S.msg = archive ? "Archived. It is under Archived, with Restore." : "Restored."; S.msgBad = false; draw();
      }, function (er) { delete actGone[id]; delete actBack[id]; S.msg = "Couldn’t save. Check your connection and try again."; S.msgBad = true; if (window.console) console.warn(er); draw(); });
    }
    function setAction(id, status) {
      actPend[id] = status; actQueued[id] = (actQueued[id] || 0) + 1;
      draw();
      actChain[id] = (actChain[id] || Promise.resolve()).then(function () { return o.onAction ? o.onAction({ id: id, status: status }) : null; }).then(function (d) {
        if (d) S.raw = d; S.msg = "Marked " + status + "."; S.msgBad = false;
      }, function (er) { S.msg = "Couldn’t save. Check your connection and try again."; S.msgBad = true; if (window.console) console.warn(er); }).then(function () {
        actQueued[id]--;
        if (!actQueued[id]) { var now = (S.raw.actions || []).filter(function (a) { return a.id === id; })[0]; if (!now || now.status === actPend[id]) delete actPend[id]; }
        draw();
      });
    }
    mx.addEventListener("ppscorebar-paint", function () { fit(); });   // the score bar filled in after the page was sized
    mx.addEventListener("pointerover", function (e) { var t = e.target.closest && e.target.closest("[data-tip]"); if (t) showTip(t); });
    mx.addEventListener("pointerout", function (e) { if (e.target.closest && e.target.closest("[data-tip]")) hideTip(); });
    mx.addEventListener("focusin", function (e) { if (e.target.getAttribute && e.target.getAttribute("data-tip")) showTip(e.target); });
    mx.addEventListener("focusout", hideTip);
    function pick(t, kb) {
      var d = t.dataset;
      if (d.actionId) { setAction(d.actionId, d.status); return; }
      if (d.arch || d.restore) { archiveAction(d.arch || d.restore, !!d.arch); return; }
      if (d.hide != null) { S.hide = !S.hide; try { localStorage.setItem(HIDE_KEY, S.hide ? "1" : "0"); } catch (x) { /* private window */ } draw(); return; }
      if (S.busy) return;
      if (d.go) { go(d.go, kb); return; }
      if (d.acc) { S.open = S.open === d.acc ? null : d.acc; draw(); }
      else if (d.month) { S.month = d.month; S.cat = null; draw(); }
      else if (d.catc) { S.cat = S.cat === d.catc ? null : d.catc; draw(); }
      else if (d.mine) run(o.onFullyMine ? o.onFullyMine({ ids: [d.mine], value: d.val === "1" }) : null, "Saved.");
      else if (d.shareReset) run(o.onShare ? o.onShare({ id: d.shareReset, mode: null }) : null, "Back to the assumed 50 %.");
      else if (d.mineAll) run(o.onFullyMine ? o.onFullyMine({ ids: d.mineAll.split(","), value: true }) : null, "Marked as fully mine.");
    }
    mx.addEventListener("click", function (e) { var t = e.target.closest && e.target.closest("[data-go],[data-hide],[data-acc],[data-month],[data-catc],[data-action-id],[data-mine],[data-mine-all],[data-arch],[data-restore],[data-share-reset]"); if (t) pick(t, e.detail === 0); });
    mx.addEventListener("keydown", function (e) { var t = e.target; if ((e.key === "Enter" || e.key === " ") && t.dataset && (t.dataset.month || t.dataset.catc) && /^(rect|circle)$/i.test(t.tagName)) { e.preventDefault(); pick(t, true); } });
    mx.addEventListener("change", function (e) {
      var el = e.target, d = el.dataset || {};
      if (d.cat && el.value) {
        var tx = (S.raw.transactions || []).filter(function (x) { return String(x.id) === d.cat; })[0]; if (!tx) return;
        var box = root.querySelector('[data-rule="' + d.cat + '"]'), rule = box && box.checked, sim = rule ? F.similar(tx, S.raw.transactions).filter(function (x) { return !x.category; }) : [];
        run(o.onCategory ? o.onCategory({ id: tx.id, category: el.value, similarIds: sim.map(function (x) { return x.id; }), rule: rule && tx.counterparty ? tx.counterparty : null }) : null, "Filed under " + el.value + (sim.length ? ", with " + sim.length + " more from " + tx.counterparty : "") + (rule ? ". A rule now files the next ones too." : "."));
      } else if (d.group) run(o.onCategoryGroup ? o.onCategoryGroup({ id: d.group, group: el.value }) : null, "Group saved.");
      else if (d.payoff) { S.payoff[d.payoff] = el.value; draw(); }
    });
    mx.addEventListener("submit", function (e) {
      e.preventDefault(); var f = e.target, k = f.dataset.form;
      if (k === "action") { var v = f.querySelector("input").value.trim(); if (!v) return; run(o.onAddAction ? o.onAddAction({ title: v.slice(0, 200) }) : null, "Action added."); }
      if (k === "share") {
        var md = (f.querySelector('[name="mode"]:checked') || {}).value || "percent", raw0 = f.querySelector('[name="val"]').value, val = num(raw0);
        if (md === "amount" && raw0 === "" && S.hide) { S.msg = "Show amounts (hide €) to change a fixed amount."; S.msgBad = true; draw(); return; }
        if (val == null || val < 0 || (md === "percent" && val > 100)) { S.msg = md === "percent" ? "The share needs to be a percentage from 0 to 100." : "The amount needs to be a number of 0 or more."; S.msgBad = true; draw(); return; }
        run(o.onShare ? o.onShare({ id: f.dataset.id, mode: md, value: val }) : null, "Share saved.");
        return;
      }
      if (k === "settings") {
        var raw = f.querySelector('[name="floor"]').value, fl = raw === "" && S.hide ? F.model(S.raw, S.today).cashFloor : num(raw);
        if (fl == null || fl < 0) { S.msg = "The cash floor needs to be a number of 0 or more."; S.msgBad = true; draw(); return; }
        var shares = [].map.call(f.querySelectorAll("[data-with]"), function (i) { return { id: i.dataset.with, sharedWith: i.value || "" }; });
        run(o.onSettings ? o.onSettings({ cashFloor: fl, shares: shares }) : null, "Settings saved.");
      }
    });
    setRoute(S.page, false);
    draw();
    return {
      update: function (u) {
        if (u.data) S.raw = u.data; if (u.snapshot !== undefined) S.snap = u.snapshot; if (u.netZero) S.netZero = u.netZero; if (u.theme) S.theme = u.theme; if (u.today) S.today = u.today;
        var p = u.page || (u.tab && LEGACY_TAB[u.tab]) || null; if (p) S.page = p; else { var hp2 = pageFromHash(location.hash); if (hp2) S.page = hp2; }
        S.hide = P.hidden(); setRoute(S.page, false); draw();
      },
      state: function () { return { page: S.page, tab: S.page === "main" ? "overview" : S.page, open: S.open, month: S.month, cat: S.cat, hide: S.hide }; },
      tab: function (t) { go(LEGACY_TAB[t] || "main"); }, go: function (p) { go(PAGES[p] ? p : "main"); }
    };
  };
})();
