/* Money (Planner V2). The stat is net worth. One main page and four sub-pages: Accounts, Spending, Loans, Savings and
   investments. Every number comes from PPFin (supabase/functions/_shared/fin.js), the same code the connector uses, so
   the page and Claude always agree. The page draws; every save goes through the callbacks the host passes in.
   Missing values show "—", never 0. Charts that use the older monthly snapshot are marked. Nothing here moves money. */
(function () {
  var F = window.PPFin, P = window.PPMoney = {};
  var TABS = [["overview", "Net worth"], ["accounts", "Accounts"], ["spending", "Spending"], ["loans", "Loans"], ["savings", "Savings and investments"]];
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var num = function (v) { return v == null || v === "" || isNaN(+v) ? null : +v; };
  var r2 = function (v) { return Math.round(v * 100) / 100; };
  var eur = function (v, short) { return num(v) == null ? "—" : new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: short || Math.abs(v) >= 1000 ? 0 : 2 }).format(v); };
  var dmy = function (d) { return d ? new Date(d + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—"; };
  var dm = function (d) { return d ? new Date(d + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "—"; };
  var monL = function (m) { return new Date(m + "-01T12:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" }); };
  var monS = function (m) { return new Date(m + "-01T12:00:00").toLocaleDateString("en-GB", { month: "short" }); };
  var ago = function (n) { return n == null ? "never read" : n === 0 ? "today" : n === 1 ? "yesterday" : n + " days ago"; };
  var I = function (d) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + "</svg>"; };
  var ICON = {
    checking: I('<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M3 10h18M7 14.5h3"/>'), savings: I('<path d="M5 11a6.5 5.5 0 0 1 13-1l2 1v3l-2 .8a6 6 0 0 1-2 2.2V19h-2.5v-1.2h-3V19H8v-2a6 5 0 0 1-3-6z"/>'),
    credit_card: I('<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 9.5h18M6.5 14.5h4"/>'), investment: I('<path d="M4 19h16M6 15l4-4 3 3 5-6"/><path d="M15 8h3v3"/>'),
    building_savings: I('<path d="M4 11.5 12 5l8 6.5V19H4z"/><path d="M10 19v-5h4v5"/>'), loan: I('<circle cx="12" cy="12" r="8"/><path d="M9 15l6-6M9.5 9.5h.01M14.5 14.5h.01"/>'),
    share: I('<path d="M12 4l2.3 4.8 5.2.7-3.8 3.6.9 5.2L12 15.8 7.4 18.3l.9-5.2-3.8-3.6 5.2-.7z"/>'), shared: I('<circle cx="9" cy="9" r="3"/><circle cx="16.5" cy="10" r="2.3"/><path d="M3.5 19c.6-3 2.8-4.8 5.5-4.8s4.9 1.8 5.5 4.8M15.5 14.5c2.3.1 4.2 1.7 4.8 4"/>')
  };
  var UP = I('<path d="M12 19V5M6 11l6-6 6 6"/>'), DN = I('<path d="M12 5v14M6 13l6 6 6-6"/>'), FLAT = I('<path d="M5 12h14"/>');
  /* a trend against last month: arrow + words, coloured only as a second signal */
  function trend(delta, goodUp, what) {
    if (num(delta) == null) return '<span class="tr none">no comparison yet</span>';
    var d = r2(delta), dir = d > 0.005 ? "up" : d < -0.005 ? "dn" : "flat", good = dir === "flat" ? "" : (dir === "up") === goodUp ? " good" : " bad";
    return '<span class="tr ' + dir + good + '" aria-label="' + esc((dir === "flat" ? "No change" : (dir === "up" ? "Up " : "Down ") + eur(Math.abs(d))) + " " + (what || "since last month")) + '">' + (dir === "up" ? UP : dir === "dn" ? DN : FLAT) + "<span>" + (dir === "flat" ? "no change" : eur(Math.abs(d))) + "</span></span>";
  }
  function shareLabel(a) { var w = a.details && a.details.sharedWith; return w ? "Shared with " + w : "Shared account"; }

  P.mount = function (host, o) {
    var root = host.shadowRoot || host.attachShadow({ mode: "open" });
    var S = { raw: o.data || {}, snap: o.snapshot || null, today: o.today, theme: o.theme || "light", tab: o.tab || "overview", open: null, month: null, payoff: {}, msg: "", busy: false };
    try { var t0 = localStorage.getItem("pp.money.tab"); if (!o.tab && t0 && TABS.some(function (t) { return t[0] === t0; })) S.tab = t0; } catch (e) { /* private window */ }
    root.innerHTML = '<link rel="stylesheet" href="' + (o.areasCss || "shared/areas.css") + '"><link rel="stylesheet" href="' + (o.css || "finance/money.css") + '"><div class="mn"></div><div class="tip" role="tooltip" hidden></div>';
    var mn = root.querySelector(".mn"), tip = root.querySelector(".tip"), ro = null;
    /* My actions: the order is fixed when the page loads and kept while you click (re-sorted on the next load only);
       a status click changes only its own card, at once, and stays until its own save comes back */
    var actOrder = null, actPend = {};
    function actionList() {
      var acts = (S.raw.actions || []).filter(function (a) { return !a.archived_at; }).map(function (a) { return actPend[a.id] ? Object.assign({}, a, { status: actPend[a.id] }) : a; }), ord = { open: 0, waiting: 1, done: 2 };
      if (!actOrder) actOrder = acts.slice().sort(function (a, b) { return (ord[a.status] - ord[b.status]) || ((a.rank == null ? 99 : a.rank) - (b.rank == null ? 99 : b.rank)) || String(a.title).localeCompare(b.title); }).map(function (a) { return a.id; });
      acts.forEach(function (a) { if (actOrder.indexOf(a.id) < 0) actOrder.push(a.id); });   // a new action goes to the end until the next load
      return actOrder.map(function (id) { return acts.filter(function (a) { return a.id === id; })[0]; }).filter(Boolean);
    }

    /* ---------- derived data ---------- */
    function model() {
      var raw = S.raw, M = F.model(raw, S.today), Sp = F.spending(raw.transactions, raw.accounts, raw.categories, raw.rules);
      var own = M.accounts.filter(function (a) { return !a.shared && (a.type === "checking" || a.type === "savings"); });
      var prevCash = own.length && own.every(function (a) { return a.prevMine != null; }) ? r2(own.reduce(function (s, a) { return s + a.prevMine; }, 0)) : null;
      var debts = M.accounts.filter(function (a) { return a.debt && a.mine != null; }), prevDebt = debts.length && debts.every(function (a) { return a.prevMine != null; }) ? r2(-debts.reduce(function (s, a) { return s + a.prevMine; }, 0)) : null;
      var cur = S.today.slice(0, 7), mons = Sp.months, thisM = mons.filter(function (m) { return m.month === cur; })[0] || null, prevM = mons.filter(function (m) { return m.month < cur; }).slice(-1)[0] || null;
      var imports = (raw.imports || []).slice().sort(function (a, b) { return String(b.created_at) < String(a.created_at) ? -1 : 1; });
      return { M: M, Sp: Sp, prevCash: prevCash, prevDebt: prevDebt, thisM: thisM, prevM: prevM, imports: imports, idx: F.catIndex(raw.categories) };
    }
    function catNames() {
      var set = {}; (S.raw.categories || []).forEach(function (c) { if (!c.archived_at) set[c.name] = 1; });
      F.DEFAULT_RULES.forEach(function (r) { set[r[1]] = 1; }); (S.raw.rules || []).forEach(function (r) { set[r.category] = 1; });
      return Object.keys(set).sort(function (a, b) { return a.localeCompare(b); });
    }
    /* net worth per date from the fin_net_worth view; a date whose readings all came from the snapshot is marked */
    function nwSeries() {
      var src = {}; (S.raw.balances || []).forEach(function (b) { var d = String(b.as_of).slice(0, 10); src[d] = src[d] || { snap: 0, other: 0 }; src[d][b.source === "snapshot" ? "snap" : "other"]++; });
      return (S.raw.netWorth || []).map(function (r) { var d = String(r.as_of).slice(0, 10); return { d: d, assets: num(r.assets), debts: num(r.debts), net: num(r.net_worth), have: r.accounts_with_value, of: r.accounts, partial: r.accounts_with_value < r.accounts, snap: !!(src[d] && src[d].snap && !src[d].other) }; })
        .sort(function (a, b) { return a.d < b.d ? -1 : 1; });
    }

    /* ---------- charts (drawn at their real width so text stays its real size) ---------- */
    function ticks(lo, hi, n) { var span = hi - lo || 1, step = Math.pow(10, Math.floor(Math.log10(span / n))), err = span / n / step; step *= err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1; var out = []; for (var v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(r2(v)); return out; }
    var kfmt = function (v) { return Math.abs(v) >= 1000 ? (v / 1000).toLocaleString("de-DE", { maximumFractionDigits: 1 }) + "k" : String(Math.round(v)); };
    function nwChart(W) {
      var s = nwSeries(); if (!s.length) return '<p class="none">No balances yet. Net worth over time appears with the first bank read.</p>';
      var H = W < 520 ? 220 : 260, L = 44, R = 10, T = 12, B = 26, hi = Math.max.apply(null, s.map(function (p) { return Math.max(p.assets || 0, p.net || 0); }).concat([1])), lo = Math.min.apply(null, s.map(function (p) { return Math.min(-(p.debts || 0), p.net || 0); }).concat([0]));
      var pad = (hi - lo) * 0.06; hi += pad; lo -= pad; var tk = ticks(lo, hi, 4), y = function (v) { return T + (H - T - B) * (hi - v) / (hi - lo); };
      var n = s.length, slot = (W - L - R) / n, bw = Math.max(4, Math.min(34, slot * 0.56)), x = function (i) { return L + slot * (i + 0.5); };
      var g = '<svg class="ch" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Net worth over time, ' + n + ' dates">';
      tk.forEach(function (v) { g += '<line class="' + (v === 0 ? "zero" : "grid") + '" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '"/><text class="ax" x="' + (L - 6) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end">' + kfmt(v) + "</text>"; });
      if (tk.indexOf(0) < 0) g += '<line class="zero" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '"/>';
      s.forEach(function (p, i) {
        var cx = x(i) - bw / 2, cls = p.snap ? " snap" : "";
        if (p.assets) g += '<rect class="as' + cls + '" x="' + cx.toFixed(1) + '" y="' + y(p.assets).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(0, y(0) - y(p.assets) - 1).toFixed(1) + '" rx="3"/>';
        if (p.debts) g += '<rect class="de' + cls + '" x="' + cx.toFixed(1) + '" y="' + (y(0) + 1).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(0, y(-p.debts) - y(0) - 1).toFixed(1) + '" rx="3"/>';
      });
      // a date where not every account had a reading yet is incomplete: dashed line and a hollow dot, never passed off as whole
      var prev = null;
      s.forEach(function (p, i) { if (p.net == null) return; if (prev) g += '<line class="nl' + (prev.p.partial || p.partial ? " part" : "") + '" x1="' + x(prev.i).toFixed(1) + '" y1="' + y(prev.p.net).toFixed(1) + '" x2="' + x(i).toFixed(1) + '" y2="' + y(p.net).toFixed(1) + '"/>'; prev = { p: p, i: i }; });
      s.forEach(function (p, i) { if (p.net != null) g += '<circle class="nd' + (p.partial ? " part" : "") + '" cx="' + x(i).toFixed(1) + '" cy="' + y(p.net).toFixed(1) + '" r="' + (i === n - 1 ? 5 : 3.5) + '"/>'; });
      var every = Math.max(1, Math.ceil(n / Math.floor((W - L - R) / 64)));
      s.forEach(function (p, i) { if (i % every === 0 || i === n - 1) g += '<text class="ax" x="' + x(i).toFixed(1) + '" y="' + (H - 7) + '" text-anchor="middle">' + esc(dm(p.d)) + "</text>"; });
      s.forEach(function (p, i) {
        var t = dmy(p.d) + ": own " + eur(p.assets) + ", owe " + eur(p.debts) + ", net worth " + eur(p.net) + (p.have < p.of ? " (" + (p.of - p.have) + " of " + p.of + " accounts not read yet)" : "") + (p.snap ? " · from the monthly snapshot" : "");
        g += '<rect class="hit" x="' + (L + slot * i).toFixed(1) + '" y="' + T + '" width="' + slot.toFixed(1) + '" height="' + (H - T - B) + '" tabindex="0" role="img" aria-label="' + esc(t) + '" data-tip="' + esc(t) + '"/>';
      });
      return g + "</svg>";
    }
    function line(hist, W, label) {
      if (hist.length < 2) return '<p class="none">' + (hist.length ? "One reading so far. The line appears with the second read." : "No reading yet.") + "</p>";
      var H = 110, L = 8, R = 8, T = 10, B = 20, vs = hist.map(function (h) { return h.v; }), lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs), pad = (hi - lo) * 0.15 || Math.abs(hi) * 0.1 || 1; lo -= pad; hi += pad;
      var t0 = Date.parse(hist[0].d), t1 = Date.parse(hist[hist.length - 1].d), x = function (d) { return L + (W - L - R) * (Date.parse(d) - t0) / ((t1 - t0) || 1); }, y = function (v) { return T + (H - T - B) * (hi - v) / (hi - lo); };
      var g = '<svg class="ch" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(label + " from " + dmy(hist[0].d) + " to " + dmy(hist[hist.length - 1].d)) + '"><line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + (H - B) + '" y2="' + (H - B) + '"/>';
      g += '<polyline class="ln" points="' + hist.map(function (h) { return x(h.d).toFixed(1) + "," + y(h.v).toFixed(1); }).join(" ") + '"/>';
      hist.forEach(function (h, i) { var t = dmy(h.d) + ": " + eur(h.v); g += '<circle class="nd" cx="' + x(h.d).toFixed(1) + '" cy="' + y(h.v).toFixed(1) + '" r="' + (i === hist.length - 1 ? 4.5 : 3) + '"/><circle class="hitc" cx="' + x(h.d).toFixed(1) + '" cy="' + y(h.v).toFixed(1) + '" r="11" tabindex="0" role="img" aria-label="' + esc(t) + '" data-tip="' + esc(t) + '"/>'; });
      return g + '<text class="ax" x="' + L + '" y="' + (H - 5) + '">' + esc(dm(hist[0].d)) + '</text><text class="ax" x="' + (W - R) + '" y="' + (H - 5) + '" text-anchor="end">' + esc(dm(hist[hist.length - 1].d)) + "</text></svg>";
    }
    function flowChart(months, W, fromSnap) {
      if (!months.length) return "";
      var H = 150, L = 40, R = 6, T = 10, B = 22, mx = Math.max.apply(null, months.map(function (m) { return Math.max(m.income, m.spend); }).concat([1])), tk = ticks(0, mx, 3), top = Math.max(mx, tk[tk.length - 1]);
      var y = function (v) { return T + (H - T - B) * (1 - v / top); }, slot = (W - L - R) / months.length, bw = Math.max(3, Math.min(14, slot * 0.3));
      var g = '<svg class="ch" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Income and spending per month' + (fromSnap ? ", from the monthly snapshot" : "") + '">';
      tk.forEach(function (v) { g += '<line class="' + (v === 0 ? "zero" : "grid") + '" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '"/><text class="ax" x="' + (L - 6) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end">' + kfmt(v) + "</text>"; });
      months.forEach(function (m, i) {
        var cx = L + slot * (i + 0.5), on = m.month === S.month ? " on" : "";
        g += '<rect class="in' + on + '" x="' + (cx - bw - 1).toFixed(1) + '" y="' + y(m.income).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(0, y(0) - y(m.income)).toFixed(1) + '" rx="2"/>';
        g += '<rect class="out' + on + '" x="' + (cx + 1).toFixed(1) + '" y="' + y(m.spend).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(0, y(0) - y(m.spend)).toFixed(1) + '" rx="2"/>';
        if (months.length <= 12 || i % 2 === 0) g += '<text class="ax" x="' + cx.toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(monS(m.month)) + "</text>";
        var t = monL(m.month) + ": income " + eur(m.income) + ", spending " + eur(m.spend);
        g += '<rect class="hit" data-month="' + m.month + '" x="' + (L + slot * i).toFixed(1) + '" y="' + T + '" width="' + slot.toFixed(1) + '" height="' + (H - T - B) + '" tabindex="0" role="button" aria-label="' + esc(t + ". Show this month") + '" data-tip="' + esc(t) + '"/>';
      });
      return g + "</svg>";
    }

    /* ---------- pages ---------- */
    function header(D) {
      var M = D.M, h = '<header class="top"><div><p class="eyebrow">Money</p><h1>' + (M.accounts.length ? eur(M.netWorth) : "Money") + '</h1><p class="sub">' + (M.accounts.length ? "Net worth: what you own minus what you owe" + (M.changeSince ? " · " + trend(M.change, true, "since " + dmy(M.changeSince)) : "") : "Your net worth, accounts, spending, loans and savings") + "</p></div>" +
        '<button class="btn" data-act="history" type="button">Monthly history</button></header>';
      h += '<nav class="tabs" aria-label="Money pages">' + TABS.map(function (t) { return '<button type="button" data-tab="' + t[0] + '" class="' + (S.tab === t[0] ? "on" : "") + '"' + (S.tab === t[0] ? ' aria-current="page"' : "") + ">" + t[1] + "</button>"; }).join("") + "</nav>";
      if (S.msg) h += '<p class="msg" role="status">' + esc(S.msg) + "</p>";
      return h;
    }
    function overview(D) {
      var M = D.M, last = F.stat(M).lastUpdated, lastAge = last ? Math.round((Date.parse(S.today) - Date.parse(last)) / 864e5) : null;
      var cashNote = M.cash == null ? "no checking or savings read yet" : M.cash >= M.cashFloor ? eur(M.cash - M.cashFloor) + " above the floor of " + eur(M.cashFloor) : eur(M.cashFloor - M.cash) + " below the floor of " + eur(M.cashFloor);
      var tm = D.thisM, tmNet = tm ? tm.net : null, pmNet = D.prevM ? D.prevM.net : null;
      var tiles = [
        ["Net worth", eur(M.netWorth), trend(M.change, true)],
        ["Cash on hand", eur(M.cash), '<span class="tn' + (M.cash != null && M.cash < M.cashFloor ? " low" : "") + '">' + esc(cashNote) + "</span>" + trend(M.cash != null && D.prevCash != null ? M.cash - D.prevCash : null, true)],
        ["Total debt", eur(M.debts), trend(M.debts != null && D.prevDebt != null ? M.debts - D.prevDebt : null, false)],
        ["This month", tmNet == null ? "—" : (tmNet >= 0 ? "+" : "−") + eur(Math.abs(tmNet)), tm ? '<span class="tn">income ' + eur(tm.income, 1) + " · spending " + eur(tm.spend, 1) + "</span>" + trend(pmNet != null ? tmNet - pmNet : null, true, "against last month") : '<span class="tn">no transactions read for ' + esc(monL(S.today.slice(0, 7))) + " yet</span>"],
        ["Last updated", last ? dmy(last) : "—", '<span class="tn">' + (last ? esc(ago(lastAge)) : "no bank read yet") + (D.imports[0] ? " · last import " + esc(dm(String(D.imports[0].created_at).slice(0, 10))) : "") + "</span>"]
      ];
      var h = '<section class="status" aria-label="Status">' + tiles.map(function (t) { return '<div class="tile"><p class="lab">' + t[0] + '</p><p class="v">' + t[1] + "</p>" + t[2] + "</div>"; }).join("") + "</section>";
      var s = nwSeries(), anySnap = s.some(function (p) { return p.snap; }), parts = s.filter(function (p) { return p.partial; });
      h += '<section class="card" aria-label="Net worth over time"><header class="sh"><h2>Net worth over time</h2><p class="leg"><span><i class="k as"></i>What you own</span><span><i class="k de"></i>What you owe</span><span><i class="k nl"></i>Net worth</span>' + (parts.length ? '<span><i class="k nl part"></i>Not every account read</span>' : "") + (anySnap ? '<span><i class="k snap"></i>From the monthly snapshot</span>' : "") + '</p></header><div class="chartbox" data-chart="nw"></div>' +
        (parts.length ? '<p class="quiet">On ' + parts.length + (parts.length === 1 ? " date" : " dates") + " not every account had a reading yet (dashed): net worth there leaves out what was not read, so it is not comparable with complete dates. Hover a date to see how many accounts are missing.</p>" : "") +
        (anySnap ? '<p class="quiet">Lighter bars come from the monthly snapshot, before balances were read from the banks.</p>' : "") + "</section>";
      var acts = actionList();
      h += '<section class="card" aria-label="Actions"><header class="sh"><h2>My actions</h2><p class="quiet">' + acts.filter(function (a) { return a.status !== "done"; }).length + " open or waiting</p></header>" +
        (acts.length ? '<ul class="acts">' + acts.map(function (a) {
          return '<li class="' + a.status + '"><span class="at">' + esc(a.title) + (a.note ? "<small>" + esc(a.note) + "</small>" : "") + '</span><span class="seg" role="group" aria-label="Status of ' + esc(a.title) + '">' + ["open", "waiting", "done"].map(function (st) { return '<button type="button" data-action-id="' + esc(a.id) + '" data-status="' + st + '" aria-pressed="' + (a.status === st) + '">' + st[0].toUpperCase() + st.slice(1) + "</button>"; }).join("") + "</span></li>";
        }).join("") + "</ul>" : '<p class="none">No actions yet.</p>') +
        '<form class="add" data-form="action"><label class="sr" for="mnAct">New action</label><input id="mnAct" maxlength="200" placeholder="Add an action from a finance review"><button class="btn" type="submit">Add</button></form></section>';
      return h;
    }
    function accRow(a) {
      var open = S.open === a.id;
      return '<li class="acc' + (open ? " open" : "") + '"><button class="row" type="button" data-acc="' + esc(a.id) + '" aria-expanded="' + open + '"><span class="ic">' + (ICON[a.type] || ICON.checking) + '</span><span class="nm"><b>' + esc(a.name) + "</b><small>" + esc(a.typeName) + (a.shared ? " · " + esc(shareLabel(a)) : "") + (a.last4 ? " · …" + esc(a.last4) : "") + '</small></span><span class="bal' + (a.debt ? " debt" : "") + '"><b>' + (a.debt && a.balance != null ? "−" : "") + eur(a.balance) + "</b><small" + (a.stale ? ' class="stale"' : "") + ">" + (a.asOf ? esc(dm(a.asOf)) + " · " + esc(ago(a.ageDays)) : "never read") + (a.stale ? " · needs a read" : "") + "</small></span></button>" + (open ? accDetail(a) : "") + "</li>";
    }
    function accDetail(a) {
      var d = a.details || {}, rows = [];
      if (a.shared) rows.push(["Whole account", eur(a.balance)], ["My share", Math.round(a.share * 100) + " % · " + eur(a.mine)]);
      if (a.loan) rows.push(["Rate", a.loan.rate == null ? "—" : a.loan.rate + " %"], ["Monthly payment", eur(a.loan.payment)], ["Paid off by", a.loan.payoffDate ? dmy(a.loan.payoffDate) : "—"]);
      if (a.type === "investment") rows.push(["Gain", num(d.gainEur) == null ? "—" : eur(d.gainEur) + (num(d.gainPct) != null ? " · " + d.gainPct + " %" : "")], ["Sparplan", num(d.sparplan) == null ? "—" : eur(d.sparplan) + " a month"]);
      var tx = (S.raw.transactions || []).filter(function (t) { return t.account_id === a.id && !t.archived_at; }).sort(function (x, y) { return x.date < y.date ? 1 : -1; }), list = catNames();
      return '<div class="det">' + (rows.length ? '<dl class="kv">' + rows.map(function (r) { return "<div><dt>" + r[0] + "</dt><dd>" + r[1] + "</dd></div>"; }).join("") + "</dl>" : "") +
        '<p class="lab">' + (a.debt ? "Owed over time" : "Balance over time") + '</p><div class="chartbox" data-chart="acc" data-id="' + esc(a.id) + '"></div>' +
        '<p class="lab">Transactions' + (tx.length ? " · " + tx.length : "") + "</p>" + (tx.length ? '<ul class="tx">' + tx.slice(0, 60).map(function (t) { return txRow(t, list); }).join("") + "</ul>" + (tx.length > 60 ? '<p class="quiet">The latest 60 of ' + tx.length + ".</p>" : "") : '<p class="none">No transactions read for this account yet.</p>') + "</div>";
    }
    function txRow(t, list, showAcc) {
      var internal = t.internal || t.kind === "internal", a = showAcc ? (S.raw.accounts || []).filter(function (x) { return x.id === t.account_id; })[0] : null;
      return '<li><span class="d">' + esc(dm(t.date)) + '</span><span class="w"><b>' + esc(t.counterparty || "—") + "</b>" + (t.purpose || a ? "<small>" + esc([a ? a.name : "", t.purpose].filter(Boolean).join(" · ")) + "</small>" : "") + '</span><span class="c">' +
        (internal ? '<i class="chip">Between my accounts</i>' : t.category ? '<i class="chip">' + esc(t.category) + "</i>" : catPick(t, list)) + '</span><span class="amt' + (+t.amount > 0 ? " in" : "") + '">' + (+t.amount > 0 ? "+" : "−") + eur(Math.abs(+t.amount)) + "</span></li>";
    }
    function catPick(t, list) {
      return '<span class="pick"><select data-cat="' + esc(t.id) + '" aria-label="Category for ' + esc(t.counterparty || "this transaction") + '"><option value="">Choose a category…</option>' + list.map(function (c) { return "<option>" + esc(c) + "</option>"; }).join("") + "</select>" +
        (t.counterparty ? '<label class="sim"><input type="checkbox" data-rule="' + esc(t.id) + '"> Same for “' + esc(t.counterparty.slice(0, 30)) + '” from now on</label>' : "") + "</span>";
    }
    function accounts(D) {
      var M = D.M, h = "";
      if (!M.accounts.length) return '<section class="card empty"><h2>No accounts yet</h2><p>Sign in to a bank in Chrome, then ask Claude to read it, for example “read my Volksbank accounts and update Money”. Balances and transactions appear here.</p></section>';
      if (M.needsRefresh.length) h += '<section class="card warn" aria-label="Needs a fresh read"><h2>Needs a fresh read</h2><p class="quiet">Not updated in the last ' + F.STALE_DAYS + " days, or never read. Sign in to the bank, then ask Claude to read it.</p><ul>" + M.needsRefresh.map(function (a) { return "<li><b>" + esc(F.bankName(a.bank)) + "</b> · " + esc(a.name) + " <span class=\"quiet\">" + (a.never ? "never read" : "last read " + esc(dmy(a.asOf))) + "</span></li>"; }).join("") + "</ul></section>";
      h += '<div class="banks">' + M.banks.map(function (b) {
        return '<section class="card bank" aria-label="' + esc(b.name) + '"><header class="sh"><h2>' + esc(b.name) + '</h2><p class="tot">' + eur(b.total) + "<small>" + (b.shared ? "my share" : "total") + '</small></p></header><ul class="accs">' + b.accounts.map(accRow).join("") + "</ul></section>";
      }).join("") + "</div>";
      var shared = M.accounts.filter(function (a) { return a.shared; });
      h += '<details class="card set"><summary>Settings</summary><form data-form="settings" class="sg"><label>Cash floor (€)<input type="number" min="0" step="100" name="floor" value="' + esc(M.cashFloor) + '"></label>' +
        shared.map(function (a) { return '<label>My share of ' + esc(a.name) + ' (%)<input type="number" min="0" max="100" step="5" data-share="' + esc(a.id) + '" value="' + Math.round(a.share * 100) + '"></label><label>' + esc(a.name) + ' is shared with<input maxlength="40" data-with="' + esc(a.id) + '" value="' + esc((a.details && a.details.sharedWith) || "") + '" placeholder="a first name"></label>'; }).join("") +
        '<div class="end"><button class="btn" type="submit">Save settings</button></div></form></details>';
      return h;
    }
    /* months for Spending: from transactions; before any are read, from the snapshot (marked) */
    function spendMonths(D) {
      if (D.Sp.months.length) return { months: D.Sp.months, snap: false };
      var s = S.snap; if (!s || !(s.monthly || []).length) return { months: [], snap: true };
      var mc = s.monthly_categories || [];
      return { snap: true, months: s.monthly.map(function (m) {
        var cats = {}, fixed = 0, flexible = 0;
        mc.filter(function (c) { return c.month === m.month && num(c.amount); }).forEach(function (c) { var g = D.idx[String(c.category).toLowerCase()], grp = g && g.category_group === "fixed" ? "fixed" : "flexible", v = Math.abs(+c.amount); cats[c.category] = { name: c.category, amount: v, group: grp }; if (grp === "fixed") fixed += v; else flexible += v; });
        var hasCats = Object.keys(cats).length;
        return { month: m.month, income: num(m.income) || 0, spend: num(m.spend) || 0, fixed: hasCats ? r2(fixed) : null, flexible: hasCats ? r2(flexible) : null, categories: cats, internal: 0, net: r2((num(m.income) || 0) - (num(m.spend) || 0)) };
      }) };
    }
    var PERSONAL = /(gaming|steam|hobb|cloth|fashion|shopping|personal|haircut|friseur|fitness|gym|wellhub|sport|mobile|phone|book|music|stream|subs|gift)/i;
    function spending(D) {
      var SM = spendMonths(D), months = SM.months.slice(-12), h = "";
      if (!months.length) return '<section class="card empty"><h2>No spending yet</h2><p>Spending appears once transactions are read from the banks.</p></section>';
      var cur = months.filter(function (m) { return m.month === S.month; })[0] || months[months.length - 1]; S.month = cur.month;
      var past = SM.months.filter(function (m) { return m.month < cur.month; }).slice(-6), avg = function (k) { var l = past.filter(function (m) { return m[k] != null; }); return l.length ? r2(l.reduce(function (s, m) { return s + m[k]; }, 0) / l.length) : null; };
      var vs = function (v, a, lowGood) { if (v == null || a == null || !a) return '<span class="tn">no average yet</span>'; var p = Math.round((v - a) / a * 100); return '<span class="tn">' + (p === 0 ? "the same as" : Math.abs(p) + " % " + (p > 0 ? "above" : "below")) + " your average of " + eur(a, 1) + "</span>"; };
      h += '<section class="card" aria-label="Income and spending"><header class="sh"><h2>' + esc(monL(cur.month)) + '</h2><p class="quiet">' + (SM.snap ? "From the monthly snapshot, until transactions are read from the banks." : "From the transactions read so far. Moves between your own accounts and to or from the shared account are left out.") + "</p></header>" +
        '<div class="chartbox" data-chart="flow"></div><p class="leg"><span><i class="k in"></i>Income</span><span><i class="k out"></i>Spending</span><span class="quiet">Pick a month in the chart</span></p>' +
        '<div class="sum">' + [["Income", cur.income, avg("income")], ["Spending", cur.spend, avg("spend")], ["Fixed costs", cur.fixed, avg("fixed")], ["Flexible", cur.flexible, avg("flexible")]].map(function (r) { return '<div class="tile"><p class="lab">' + r[0] + '</p><p class="v">' + eur(r[1]) + "</p>" + vs(r[1], r[2]) + "</div>"; }).join("") + "</div>" +
        (cur.internal ? '<p class="quiet">Moved between your own accounts this month: ' + eur(cur.internal) + " (not counted).</p>" : "") + (cur.invested ? '<p class="quiet">Put into savings and investments: ' + eur(cur.invested) + " (not counted as spending).</p>" : "") + "</section>";
      var catAvg = {}; past.forEach(function (m) { Object.keys(m.categories).forEach(function (k) { catAvg[k] = (catAvg[k] || 0) + m.categories[k].amount / past.length; }); });
      var col = function (grp, title) {
        var rows = Object.keys(cur.categories).map(function (k) { return cur.categories[k]; }).filter(function (c) { return c.group === grp; }).sort(function (a, b) { return b.amount - a.amount; });
        var mx = Math.max.apply(null, rows.map(function (r) { return Math.max(r.amount, catAvg[r.name] || 0); }).concat([1]));
        return '<section class="card" aria-label="' + title + '"><header class="sh"><h2>' + title + '</h2><p class="tot">' + eur(cur[grp]) + "</p></header>" + (rows.length ? '<ul class="cats">' + rows.map(function (r) {
          var a = catAvg[r.name]; return '<li><span class="cn">' + esc(r.name) + '</span><span class="cb" role="img" aria-label="' + esc(r.name + ": " + eur(r.amount) + (a ? ", average " + eur(a) : "")) + '"><i style="width:' + (r.amount / mx * 100).toFixed(1) + '%"></i>' + (a ? '<b style="left:' + (a / mx * 100).toFixed(1) + '%" title="Average ' + esc(eur(a)) + '"></b>' : "") + '</span><span class="cv">' + eur(r.amount) + "</span></li>";
        }).join("") + "</ul>" : '<p class="none">Nothing in ' + title.toLowerCase() + " this month.</p>") + "</section>";
      };
      h += '<div class="two">' + col("fixed", "Fixed costs") + col("flexible", "Flexible") + '</div><p class="quiet legline"><i class="k avg"></i> The thin mark on each bar is your average over the months before.</p>';
      // shared account and fully-mine categories
      var shared = D.M.accounts.filter(function (a) { return a.shared; });
      if (shared.length) {
        var cats = (S.raw.categories || []).filter(function (c) { return !c.archived_at; }), marked = cats.filter(function (c) { return c.fully_mine; });
        var onShared = {}; (S.raw.transactions || []).forEach(function (t) { if (shared.some(function (a) { return a.id === t.account_id; }) && t.category) onShared[t.category] = 1; });
        var sugg = cats.filter(function (c) { return !c.fully_mine && onShared[c.name] && PERSONAL.test(c.name) && c.category_group !== "income" && c.category_group !== "internal"; });
        h += '<section class="card" aria-label="Shared account"><header class="sh"><h2>' + esc(shared.map(shareLabel).join(", ")) + '</h2></header><p>On the shared account your share (' + shared.map(function (a) { return Math.round(a.share * 100) + " %"; }).join(", ") + ") of each transaction counts. A category marked “fully mine” counts in full.</p>" +
          '<p class="lab">Fully mine</p>' + (marked.length ? '<ul class="chips">' + marked.map(function (c) { return '<li><i class="chip">' + esc(c.name) + '</i><button type="button" class="x" data-mine="' + esc(c.id) + '" data-val="0" aria-label="Stop counting ' + esc(c.name) + ' in full">×</button></li>'; }).join("") + "</ul>" : '<p class="none">No category is marked yet.</p>') +
          '<p class="lab">Suggested</p>' + (sugg.length ? '<p>These look personal and appear on the shared account: <b>' + sugg.map(function (c) { return esc(c.name); }).join(", ") + '</b>.</p><button class="btn" type="button" data-mine-all="' + esc(sugg.map(function (c) { return c.id; }).join(",")) + '">Mark these as fully mine</button>' : '<p class="none">' + (Object.keys(onShared).length ? "Nothing to suggest." : "Suggestions appear once the shared account's transactions are read.") + "</p>") + "</section>";
      }
      // subscriptions
      var subs = F.subscriptions(S.raw.transactions, S.today, S.raw.categories), subSnap = !subs.length && S.snap && (S.snap.subscriptions || []).length;
      if (subSnap) subs = S.snap.subscriptions.map(function (x) { return { name: x.name, monthly: num(x.monthly), lastCharge: x.last_charge || null, note: x.note }; });
      h += '<section class="card" aria-label="Subscriptions"><header class="sh"><h2>Subscriptions</h2><p class="tot">' + (subs.length ? eur(r2(subs.reduce(function (s, x) { return s + (x.monthly || 0); }, 0))) + "<small>a month</small>" : "") + "</p></header>" +
        (subSnap ? '<p class="quiet">From the monthly snapshot.</p>' : !subs.length ? '<p class="none">Repeating charges show here once two months of transactions are read.</p>' : '<p class="quiet">Charged in at least two of the last four months at a similar amount.</p>') +
        (subs.length ? '<ul class="subs">' + subs.map(function (x) { return "<li><b>" + esc(x.name) + "</b><span>" + (x.lastCharge ? "last " + esc(dmy(x.lastCharge)) : "—") + (x.note ? " · " + esc(x.note) : "") + '</span><span class="amt">' + eur(x.monthly) + "</span></li>"; }).join("") + "</ul>" : "") + "</section>";
      // property (as on the earlier page)
      var prop = (S.snap && S.snap.property) || [];
      if (prop.length) h += '<section class="card" aria-label="Property"><header class="sh"><h2>Property</h2><p class="quiet">From the monthly snapshot</p></header><ul class="subs">' + prop.map(function (p) { return "<li><b>" + esc(p.item) + "</b><span>" + esc(p.note || "") + '</span><span class="amt">' + (num(p.monthly) == null ? "—" : eur(p.monthly) + " a month") + "</span></li>"; }).join("") + "</ul></section>";
      // to check
      var tc = D.Sp.toCheck.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }), list = catNames();
      h += '<section class="card" aria-label="To check"><header class="sh"><h2>To check</h2><p class="quiet">' + (tc.length ? tc.length + (tc.length === 1 ? " transaction the rules could not place" : " transactions the rules could not place") : "") + "</p></header>" + (tc.length ? '<ul class="tx">' + tc.slice(0, 80).map(function (t) { return txRow(t, list, true); }).join("") + "</ul>" : '<p class="none">Nothing to check.</p>') + "</section>";
      // categories and their groups
      var cl = (S.raw.categories || []).filter(function (c) { return !c.archived_at; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
      if (cl.length) h += '<details class="card set"><summary>Categories and groups</summary><p class="quiet">Fixed costs are regular bills (rent, insurance, contracts). Change a group here and Spending follows.</p><ul class="cgl">' + cl.map(function (c) {
        return "<li><span>" + esc(c.name) + '</span><select data-group="' + esc(c.id) + '" aria-label="Group for ' + esc(c.name) + '">' + [["fixed", "Fixed"], ["flexible", "Flexible"], ["income", "Income"], ["internal", "Between my accounts"], ["investment", "Savings and investing"], ["loan", "Loan payment"]].map(function (g) { return '<option value="' + g[0] + '"' + (c.category_group === g[0] ? " selected" : "") + ">" + g[1] + "</option>"; }).join("") + "</select></li>";
      }).join("") + "</ul></details>";
      return h;
    }
    function loans(D) {
      var M = D.M; if (!M.loans.length) return '<section class="card empty"><h2>No loans</h2><p>Loans appear here once a bank read includes them.</p></section>';
      var h = '<section class="card" aria-label="Total owed"><header class="sh"><div><h2>Loans</h2><p class="quiet">Sorted by interest rate, highest first: the top one costs the most. The credit card counts in net worth but is not listed here.</p></div><p class="tot">' + eur(M.loanDebt) + "<small>owed · “Reach Net 0” follows this</small></p></header></section>";
      h += '<div class="loans">' + M.loans.map(function (a) {
        var l = a.loan, pr = l.progress == null ? null : Math.round(l.progress * 100), when = S.payoff[a.id] || F.addMonths(S.today, 12), ep = F.earlyPayoff(a.balance, l.rate, l.payment, S.today, when);
        return '<section class="card loan" aria-label="' + esc(a.name) + '"><header class="sh"><h2>' + esc(a.name) + '</h2><p class="rate">' + (l.rate == null ? "rate —" : l.rate.toLocaleString("de-DE") + " %") + "</p></header>" + (l.lender ? '<p class="quiet">' + esc(l.lender) + " · " + esc(F.bankName(a.bank)) + "</p>" : '<p class="quiet">' + esc(F.bankName(a.bank)) + "</p>") +
          '<dl class="kv"><div><dt>Left to pay</dt><dd>' + eur(a.balance) + "</dd></div><div><dt>Monthly payment</dt><dd>" + eur(l.payment) + "</dd></div><div><dt>Paid off by</dt><dd>" + (l.payoffDate ? esc(dmy(l.payoffDate)) : "—") + "</dd></div><div><dt>Interest still to pay</dt><dd>" + eur(l.futureInterest) + "</dd></div></dl>" +
          '<div class="prog" role="img" aria-label="' + esc(pr == null ? "Paid-off share unknown" : pr + " percent paid off") + '"><i style="width:' + (pr || 0) + '%"></i></div><p class="quiet">' + (pr == null ? "Paid-off share appears once the original amount is known." : pr + " % paid off" + (l.original ? " of " + eur(l.original) : "")) + (a.never ? " · No reading yet: ask Claude to read it at the next bank read." : a.asOf ? " · read " + esc(dmy(a.asOf)) : "") + "</p>" +
          '<div class="early"><p class="lab">Pay it off early</p><label>On<input type="date" data-payoff="' + esc(a.id) + '" value="' + esc(when) + '" min="' + esc(F.addMonths(S.today, 1)) + '"></label>' +
          (ep ? '<p>Left on that date: <b>' + eur(ep.balance) + "</b> · interest saved: <b>" + eur(ep.interestSaved) + '</b></p><p class="quiet">An estimate from the rate and monthly payment. The bank\'s payoff quote is the real number.</p>' : '<p class="none">Needs the balance, rate and monthly payment.</p>') + "</div></section>";
      }).join("") + "</div>";
      return h;
    }
    function savings(D) {
      var M = D.M, list = M.accounts.filter(function (a) { return !a.debt && (a.type === "savings" || a.type === "investment" || a.type === "share" || a.type === "building_savings"); });
      if (!list.length) return '<section class="card empty"><h2>No savings or investments yet</h2><p>They appear here once a bank read includes them.</p></section>';
      var tot = list.filter(function (a) { return a.mine != null; }), H = {};
      (S.raw.holdings || []).forEach(function (x) { if (x.archived_at) return; var k = x.account_id; if (!H[k] || x.as_of > H[k].d) H[k] = { d: x.as_of, rows: [] }; if (x.as_of === H[k].d) H[k].rows.push(x); });
      var h = '<section class="card"><header class="sh"><h2>Savings and investments</h2><p class="tot">' + (tot.length ? eur(r2(tot.reduce(function (s, a) { return s + a.mine; }, 0))) : "—") + "<small>together</small></p></header></section><div class=\"savs\">";
      h += list.map(function (a) {
        var d = a.details || {}, val = num(d.value) != null ? +d.value : a.balance, gain = num(d.gainEur), pct = num(d.gainPct), putIn = val != null && gain != null ? r2(val - gain) : null;
        var hold = H[a.id] ? H[a.id].rows.map(function (x) { return { name: x.name, isin: x.isin, quantity: x.quantity, value: x.value }; }) : Array.isArray(d.holdings) ? d.holdings : [];
        return '<section class="card sav" aria-label="' + esc(a.name) + '"><header class="sh"><h2>' + esc(a.name) + '</h2><p class="tot">' + eur(val) + "<small>" + esc(a.typeName) + (a.asOf ? " · " + esc(dm(a.asOf)) : "") + "</small></p></header>" +
          '<dl class="kv"><div><dt>Put in</dt><dd>' + eur(putIn) + "</dd></div><div><dt>Earned</dt><dd>" + (gain == null ? "—" : (gain >= 0 ? "+" : "−") + eur(Math.abs(gain))) + (pct == null ? "" : " · " + (pct >= 0 ? "+" : "") + pct.toLocaleString("de-DE") + " %") + "</dd></div>" + (num(d.sparplan) != null ? "<div><dt>Sparplan</dt><dd>" + eur(d.sparplan) + " a month</dd></div>" : "") + "</dl>" +
          '<p class="lab">Value over time</p><div class="chartbox" data-chart="acc" data-id="' + esc(a.id) + '"></div>' +
          (hold.length ? '<p class="lab">Holdings' + (H[a.id] ? " · " + esc(dmy(H[a.id].d)) : "") + '</p><ul class="subs">' + hold.map(function (x) { return "<li><b>" + esc(x.name) + "</b><span>" + (x.isin ? esc(x.isin) : "") + (num(x.quantity) != null ? " · " + esc(x.quantity) + " units" : "") + '</span><span class="amt">' + eur(x.value) + "</span></li>"; }).join("") + "</ul>" : (a.type === "investment" ? '<p class="none">Holdings show when a read includes them.</p>' : "")) + "</section>";
      }).join("");
      return h + "</div>";
    }

    /* ---------- draw ---------- */
    function draw() {
      mn.dataset.theme = S.theme; tip.dataset.theme = S.theme; tip.hidden = true;
      var D = model(), body = S.tab === "accounts" ? accounts(D) : S.tab === "spending" ? spending(D) : S.tab === "loans" ? loans(D) : S.tab === "savings" ? savings(D) : overview(D);
      mn.innerHTML = '<div class="wrap">' + header(D) + '<div class="page">' + body + "</div></div>";
      charts(D);
    }
    function charts(D) {
      root.querySelectorAll(".chartbox").forEach(function (box) {
        var W = Math.max(240, Math.floor(box.clientWidth || 600)), k = box.dataset.chart;
        if (k === "nw") box.innerHTML = nwChart(W);
        else if (k === "flow") { var SM = spendMonths(D); box.innerHTML = flowChart(SM.months.slice(-12), W, SM.snap); }
        else if (k === "acc") { var a = D.M.accounts.filter(function (x) { return x.id === box.dataset.id; })[0]; box.innerHTML = a ? line(a.history, W, a.debt ? "Owed" : "Value") : ""; }
        box.dataset.w = W;
      });
      if (window.ResizeObserver && !ro) { ro = new ResizeObserver(function () { var need = [].some.call(root.querySelectorAll(".chartbox"), function (b) { return Math.abs((+b.dataset.w || 0) - Math.floor(b.clientWidth)) > 8; }); if (need) charts(model()); }); ro.observe(mn); }
    }
    function run(p, msg) { S.busy = true; return Promise.resolve(p).then(function (d) { if (d) S.raw = d; S.msg = msg || ""; }, function (e) { S.msg = "That could not be saved. Check your connection and try again."; if (window.console) console.warn(e); }).then(function () { S.busy = false; draw(); }); }
    function showTip(el) { var t = el.getAttribute("data-tip"); if (!t) return; tip.textContent = t; tip.hidden = false; var r = el.getBoundingClientRect(), hr = host.getBoundingClientRect(); var x = r.left + r.width / 2 - hr.left, y = r.top - hr.top; tip.style.left = Math.max(8, Math.min(hr.width - 8 - tip.offsetWidth, x - tip.offsetWidth / 2)) + "px"; tip.style.top = Math.max(4, y - tip.offsetHeight - 8) + "px"; }
    function hideTip() { tip.hidden = true; }
    /* one card's status: shown at once and saved by its id. One card's saves run one after another, in click order, so the
       database ends on the last click; the page shows the last click until that card's saves are done and agree. */
    var actChain = {}, actQueued = {};
    function setAction(id, status, keyboard) {
      actPend[id] = status; actQueued[id] = (actQueued[id] || 0) + 1;
      draw(); if (keyboard) { var b = root.querySelector('[data-action-id="' + id + '"][data-status="' + status + '"]'); if (b) b.focus(); }
      actChain[id] = (actChain[id] || Promise.resolve()).then(function () { return o.onAction ? o.onAction({ id: id, status: status }) : null; }).then(function (d) {
        if (d) S.raw = d; S.msg = "Marked " + status + ".";
      }, function (er) { S.msg = "That could not be saved. Check your connection and try again."; if (window.console) console.warn(er); }).then(function () {
        actQueued[id]--;
        if (!actQueued[id]) { var now = (S.raw.actions || []).filter(function (a) { return a.id === id; })[0]; if (!now || now.status === actPend[id]) delete actPend[id]; }
        var f = root.activeElement && root.activeElement.dataset ? root.activeElement.dataset : null; draw();
        if (f && f.actionId) { var b2 = root.querySelector('[data-action-id="' + f.actionId + '"][data-status="' + f.status + '"]'); if (b2) b2.focus(); }
      });
    }
    mn.addEventListener("pointerover", function (e) { var t = e.target.closest && e.target.closest("[data-tip]"); if (t) showTip(t); });
    mn.addEventListener("pointerout", function (e) { if (e.target.closest && e.target.closest("[data-tip]")) hideTip(); });
    mn.addEventListener("focusin", function (e) { if (e.target.getAttribute && e.target.getAttribute("data-tip")) showTip(e.target); });
    mn.addEventListener("focusout", hideTip);
    mn.addEventListener("click", function (e) {
      var t = e.target.closest && e.target.closest("[data-tab],[data-acc],[data-act],[data-month],[data-action-id],[data-mine],[data-mine-all]"); if (!t) return; var d = t.dataset;
      if (d.actionId) { setAction(d.actionId, d.status, e.detail === 0); return; }
      if (S.busy) return;
      if (d.tab) { S.tab = d.tab; S.msg = ""; try { localStorage.setItem("pp.money.tab", d.tab); } catch (x) { /* ignore */ } draw(); var b = root.querySelector('[data-tab="' + d.tab + '"]'); if (b && e.detail === 0) b.focus(); }
      else if (d.acc) { S.open = S.open === d.acc ? null : d.acc; draw(); var a = root.querySelector('[data-acc="' + d.acc + '"]'); if (a && e.detail === 0) a.focus(); }
      else if (d.month) { S.month = d.month; draw(); var m = root.querySelector('[data-month="' + d.month + '"]'); if (m && e.detail === 0) m.focus(); }
      else if (d.act === "history") { if (o.onHistory) o.onHistory(); }
      else if (d.mine) run(o.onFullyMine ? o.onFullyMine({ ids: [d.mine], value: d.val === "1" }) : null, "Saved.");
      else if (d.mineAll) run(o.onFullyMine ? o.onFullyMine({ ids: d.mineAll.split(","), value: true }) : null, "Marked as fully mine.");
    });
    mn.addEventListener("keydown", function (e) { var t = e.target; if ((e.key === "Enter" || e.key === " ") && t.dataset && t.dataset.month && t.tagName.toLowerCase() === "rect") { e.preventDefault(); S.month = t.dataset.month; draw(); } });
    mn.addEventListener("change", function (e) {
      var el = e.target, d = el.dataset || {};
      if (d.cat && el.value) {
        var tx = (S.raw.transactions || []).filter(function (x) { return String(x.id) === d.cat; })[0]; if (!tx) return;
        var box = root.querySelector('[data-rule="' + d.cat + '"]'), rule = box && box.checked, sim = rule ? F.similar(tx, S.raw.transactions).filter(function (x) { return !x.category; }) : [];
        run(o.onCategory ? o.onCategory({ id: tx.id, category: el.value, similarIds: sim.map(function (x) { return x.id; }), rule: rule && tx.counterparty ? tx.counterparty : null }) : null, "Filed under " + el.value + (sim.length ? ", with " + sim.length + " more from " + tx.counterparty : "") + (rule ? ". A rule now files the next ones too." : "."));
      } else if (d.group) run(o.onCategoryGroup ? o.onCategoryGroup({ id: d.group, group: el.value }) : null, "Group saved.");
      else if (d.payoff) { S.payoff[d.payoff] = el.value; draw(); var p = root.querySelector('[data-payoff="' + d.payoff + '"]'); if (p) p.focus(); }
    });
    mn.addEventListener("submit", function (e) {
      e.preventDefault(); var f = e.target, k = f.dataset.form;
      if (k === "action") { var v = f.querySelector("input").value.trim(); if (!v) return; run(o.onAddAction ? o.onAddAction({ title: v.slice(0, 200) }) : null, "Action added."); }
      if (k === "settings") {
        var fl = num(f.querySelector('[name="floor"]').value); if (fl == null || fl < 0) { S.msg = "The cash floor needs to be a number of 0 or more."; draw(); return; }
        var shares = [].map.call(f.querySelectorAll("[data-share]"), function (i) { return { id: i.dataset.share, share: Math.max(0, Math.min(100, num(i.value) == null ? 50 : +i.value)) / 100, sharedWith: (f.querySelector('[data-with="' + i.dataset.share + '"]') || {}).value || "" }; });
        run(o.onSettings ? o.onSettings({ cashFloor: fl, shares: shares }) : null, "Settings saved.");
      }
    });
    draw();
    return {
      update: function (u) { if (u.data) S.raw = u.data; if (u.snapshot !== undefined) S.snap = u.snapshot; if (u.theme) S.theme = u.theme; if (u.today) S.today = u.today; if (u.tab) S.tab = u.tab; draw(); },
      state: function () { return { tab: S.tab, open: S.open, month: S.month }; }, tab: function (t) { S.tab = t; draw(); }
    };
  };
})();
