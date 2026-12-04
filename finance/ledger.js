/* Data › Numbers › Money: the raw ledger (Planner V2.1). Read-only. Every transaction saved from every bank and
   account, grouped by day (newest first) with the day's money in and out; a second tab lists every dated balance
   reading per account. Filters: bank or account, category, in or out, a date range and a search. "Hide €" is the same
   switch as Money and Home (pp_hide_amounts). Never a full IBAN or card number: account numbers show as their last 4
   at most, and free text passes PPFin.scrub once more. Phones: one day at a time, as cards.
   The host passes { data: { accounts, transactions, balances, imports, categories }, today, theme }. */
(function () {
  var L = window.PPLedger = {}, F = window.PPFin;
  var HIDE_KEY = "pp_hide_amounts";
  var hidden = function () { try { return localStorage.getItem(HIDE_KEY) === "1"; } catch (e) { return false; } };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var num = function (v) { return v == null || v === "" || isNaN(+v) ? null : +v; };
  var day = function (d) { return String(d || "").slice(0, 10); };
  var r2 = function (v) { return Math.round(v * 100) / 100; };
  var fmt = function (v) { return Math.abs(v).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €"; };
  var dlong = function (d) { return new Date(d + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }); };
  var SRC = function (s) { s = String(s || "").toLowerCase(); return /manual|^me$|voice/.test(s) ? "manual" : /csv|import|snapshot|file/.test(s) ? "import" : s ? "bank read" : "—"; };
  var PAGE_DAYS = 40;

  L.mount = function (host, o) {
    var root = host.shadowRoot || host.attachShadow({ mode: "open" }), ui = o.uiBase || "shared/ui/", q = o.ver ? "?v=" + o.ver : "";
    if (!document.getElementById("ppuiFonts")) { var fl = document.createElement("link"); fl.id = "ppuiFonts"; fl.rel = "stylesheet"; fl.href = ui + "fonts.css" + q; document.head.appendChild(fl); }
    root.innerHTML = '<link rel="stylesheet" href="' + ui + "tokens.css" + q + '"><link rel="stylesheet" href="' + ui + "components.css" + q + '"><link rel="stylesheet" href="' + esc(o.css || "finance/ledger.css") + '"><div class="lg ppui"></div>';
    var el = root.querySelector(".lg");
    var S = { raw: o.data || {}, today: o.today, theme: o.theme || "light", tab: o.tab === "balances" ? "balances" : "tx", hide: hidden(), f: { acc: "", cat: "", dir: "", from: "", to: "", q: "" }, days: PAGE_DAYS, phoneDay: 0, msg: "" };

    function model() {
      var raw = S.raw, M = F.model(raw, S.today), accM = {}; M.accounts.forEach(function (a) { accM[a.id] = a; });
      var accs = {}; (raw.accounts || []).forEach(function (a) { accs[a.id] = a; });
      var imps = {}; (raw.imports || []).forEach(function (i) { imps[i.id] = i; });
      var catIdx = F.catIndex(raw.categories || []);
      var label = function (a) { if (!a) return "Unknown account"; return F.bankName(a.bank) + " · " + a.name + (a.iban_last4 ? " …" + String(a.iban_last4).slice(-4) : ""); };
      var tx = (raw.transactions || []).filter(function (t) { return !t.archived_at && num(t.amount) != null; }).map(function (t) {
        var a = accs[t.account_id], am = accM[t.account_id], shared = !!(am ? am.shared : a && (a.type === "shared" || num(a.my_share) < 1));
        var c = t.category ? catIdx[String(t.category).toLowerCase()] : null, share = am ? am.share : a && num(a.my_share) != null ? +a.my_share : 1;
        var mine = shared ? r2(+t.amount * (c && c.fully_mine ? 1 : share)) : null;
        var imp = t.import_id ? imps[t.import_id] : null;
        return { id: t.id, date: day(t.date), acc: t.account_id, accLabel: label(a), bank: a ? a.bank : "other", who: F.scrub(t.counterparty || ""), what: F.scrub(t.purpose || ""), amount: +t.amount,
          cat: t.internal || t.kind === "internal" ? "Between my accounts" : t.category || "", src: SRC(t.source || (imp && imp.source)), shared: shared, mine: mine };
      });
      var bals = (raw.balances || []).filter(function (b) { return num(b.balance) != null; }).map(function (b) {
        var a = accs[b.account_id], am = accM[b.account_id], imp = b.import_id ? imps[b.import_id] : null, debt = am ? am.debt : false;
        return { acc: b.account_id, accLabel: label(a), date: day(b.as_of), balance: debt ? Math.abs(+b.balance) : +b.balance, debt: debt, src: SRC(b.source || (imp && imp.source)), shared: !!(am && am.shared), archived: !!(a && a.archived_at) };
      });
      return { M: M, accs: accs, tx: tx, bals: bals, label: label };
    }
    function A(v, signed) {
      if (num(v) == null) return '<span class="nv">—</span>';
      var t = (signed ? (v > 0 ? "+" : v < 0 ? "−" : "") : "") + fmt(v);
      return '<span class="mv' + (S.hide ? " hid" : "") + '"' + (S.hide ? ' aria-hidden="true"' : "") + ">" + esc(t) + "</span>" + (S.hide ? '<span class="sr">amount hidden</span>' : "");
    }
    function filtered(D) {
      var f = S.f, ql = f.q.trim().toLowerCase();
      return D.tx.filter(function (t) {
        if (f.acc && (f.acc.indexOf("bank:") === 0 ? t.bank !== f.acc.slice(5) : t.acc !== f.acc)) return false;
        if (f.cat && (f.cat === "(none)" ? t.cat : t.cat !== f.cat)) return false;
        if (f.dir === "in" && t.amount <= 0) return false; if (f.dir === "out" && t.amount >= 0) return false;
        if (f.from && t.date < f.from) return false; if (f.to && t.date > f.to) return false;
        if (ql && (t.who + " " + t.what + " " + t.cat + " " + t.accLabel).toLowerCase().indexOf(ql) < 0) return false;
        return true;
      });
    }
    function byDay(list) {
      var g = {}; list.forEach(function (t) { (g[t.date] = g[t.date] || []).push(t); });
      return Object.keys(g).sort().reverse().map(function (d) { var l = g[d].sort(function (a, b) { return b.amount - a.amount; }); return { d: d, list: l, inn: r2(l.filter(function (t) { return t.amount > 0; }).reduce(function (s, t) { return s + t.amount; }, 0)), out: r2(l.filter(function (t) { return t.amount < 0; }).reduce(function (s, t) { return s - t.amount; }, 0)) }; });
    }
    function filters(D) {
      var banks = {}; (S.raw.accounts || []).forEach(function (a) { (banks[a.bank] = banks[a.bank] || []).push(a); });
      var accOpts = '<option value="">All banks and accounts</option>' + Object.keys(banks).map(function (b) { return '<optgroup label="' + esc(F.bankName(b)) + '"><option value="bank:' + esc(b) + '"' + (S.f.acc === "bank:" + b ? " selected" : "") + ">All of " + esc(F.bankName(b)) + "</option>" + banks[b].map(function (a) { return '<option value="' + esc(a.id) + '"' + (S.f.acc === a.id ? " selected" : "") + ">" + esc(a.name + (a.iban_last4 ? " …" + String(a.iban_last4).slice(-4) : "") + (a.archived_at ? " (archived)" : "")) + "</option>"; }).join("") + "</optgroup>"; }).join("");
      var cats = {}; D.tx.forEach(function (t) { if (t.cat) cats[t.cat] = 1; });
      var catOpts = '<option value="">All categories</option><option value="(none)"' + (S.f.cat === "(none)" ? " selected" : "") + ">Not categorised</option>" + Object.keys(cats).sort().map(function (c) { return '<option' + (S.f.cat === c ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("");
      return '<form class="lg-f" data-form="filters" role="search" aria-label="Filter the ledger">' +
        '<label>Bank or account<select class="pp-input" name="acc">' + accOpts + "</select></label>" +
        '<label>Category<select class="pp-input" name="cat">' + catOpts + "</select></label>" +
        '<label>In or out<select class="pp-input" name="dir"><option value="">Both</option><option value="in"' + (S.f.dir === "in" ? " selected" : "") + '>Money in</option><option value="out"' + (S.f.dir === "out" ? " selected" : "") + ">Money out</option></select></label>" +
        '<label>From<input class="pp-input" type="date" name="from" value="' + esc(S.f.from) + '"></label><label>To<input class="pp-input" type="date" name="to" value="' + esc(S.f.to) + '"></label>' +
        '<label class="grow">Search<input class="pp-input" type="search" name="q" value="' + esc(S.f.q) + '" placeholder="counterparty, purpose, category"></label>' +
        '<button class="pp-btn br sm" type="button" data-act="clear">Clear filters</button></form>';
    }
    function txTab(D) {
      var list = filtered(D), days = byDay(list), anyShared = list.some(function (t) { return t.shared; });
      var tin = r2(list.filter(function (t) { return t.amount > 0; }).reduce(function (s, t) { return s + t.amount; }, 0)), tout = r2(list.filter(function (t) { return t.amount < 0; }).reduce(function (s, t) { return s - t.amount; }, 0));
      var sum = '<p class="lg-sum" role="status">' + list.length + (list.length === 1 ? " transaction" : " transactions") + " on " + days.length + (days.length === 1 ? " day" : " days") + " · in " + A(tin) + " · out " + A(tout) + "</p>";
      if (!days.length) return sum + '<p class="none">' + (D.tx.length ? "Nothing matches these filters." : "No transactions saved yet. They arrive when Claude reads a bank.") + "</p>";
      var phone = (el.clientWidth || 1000) < 700;
      if (phone) {
        S.phoneDay = Math.max(0, Math.min(days.length - 1, S.phoneDay)); var dd = days[S.phoneDay];
        return sum + '<nav class="lg-pnav" aria-label="Day"><button class="pp-btn br sm" data-pday="1"' + (S.phoneDay >= days.length - 1 ? " disabled" : "") + '>‹ Older</button><span><b>' + esc(dlong(dd.d)) + "</b><small>" + (S.phoneDay + 1) + " of " + days.length + '</small></span><button class="pp-btn br sm" data-pday="-1"' + (S.phoneDay <= 0 ? " disabled" : "") + ">Newer ›</button></nav>" +
          '<p class="lg-dt">in ' + A(dd.inn) + " · out " + A(dd.out) + '</p><ul class="lg-cards">' + dd.list.map(function (t) {
            return '<li class="lg-card ' + (t.amount > 0 ? "in" : "out") + '"><div class="r1"><b>' + esc(t.who || "—") + "</b>" + A(t.amount, true) + "</div>" + (t.what ? '<p class="pu">' + esc(t.what) + "</p>" : "") +
              '<p class="mt">' + esc(t.accLabel) + (t.cat ? " · " + esc(t.cat) : "") + " · " + esc(t.src) + "</p>" + (t.shared ? '<p class="mt">counted as mine ' + A(t.mine, true) + "</p>" : "") + "</li>";
          }).join("") + "</ul>";
      }
      var show = days.slice(0, S.days);
      return sum + '<div class="lg-tw"><table class="lg-t"><caption class="sr">Transactions by day, newest first</caption><thead><tr><th scope="col">Date</th><th scope="col">Bank and account</th><th scope="col">Counterparty</th><th scope="col">Purpose</th><th scope="col" class="n">Amount</th><th scope="col">Category</th><th scope="col">Source</th>' + (anyShared ? '<th scope="col" class="n">Mine</th>' : "") + "</tr></thead>" +
        show.map(function (dd) {
          return '<tbody><tr class="dh"><th scope="rowgroup" colspan="' + (anyShared ? 8 : 7) + '"><span>' + esc(dlong(dd.d)) + '</span><span class="dt">in ' + A(dd.inn) + " · out " + A(dd.out) + " · " + dd.list.length + "</span></th></tr>" +
            dd.list.map(function (t) {
              return '<tr class="' + (t.amount > 0 ? "in" : "out") + '"><td class="d">' + esc(t.date.slice(8, 10) + "." + t.date.slice(5, 7)) + '</td><td class="ac">' + esc(t.accLabel) + '</td><td class="w">' + esc(t.who || "—") + '</td><td class="p">' + esc(t.what) + '</td><td class="n amt">' + A(t.amount, true) + '</td><td class="c">' + (t.cat ? '<span class="pp-chip">' + esc(t.cat) + "</span>" : '<span class="nv">—</span>') + '</td><td class="s">' + esc(t.src) + "</td>" + (anyShared ? '<td class="n">' + (t.shared ? A(t.mine, true) : "") + "</td>" : "") + "</tr>";
            }).join("") + "</tbody>";
        }).join("") + "</table></div>" + (days.length > S.days ? '<p class="lg-more"><button class="pp-btn br" data-act="more">Show ' + Math.min(PAGE_DAYS, days.length - S.days) + " more days</button> <small>" + (days.length - S.days) + " older days</small></p>" : "");
    }
    function balTab(D) {
      var by = {}; D.bals.forEach(function (b) { (by[b.acc] = by[b.acc] || []).push(b); });
      var accs = Object.keys(by).filter(function (id) { var f = S.f.acc; return !f || (f.indexOf("bank:") === 0 ? (D.accs[id] || {}).bank === f.slice(5) : id === f); });
      if (!accs.length) return '<p class="none">No balance readings saved yet.</p>';
      accs.sort(function (a, b) { return D.label(D.accs[a]).localeCompare(D.label(D.accs[b])); });
      return accs.map(function (id) {
        var l = by[id].filter(function (b) { return (!S.f.from || b.date >= S.f.from) && (!S.f.to || b.date <= S.f.to); }).sort(function (a, b) { return a.date < b.date ? 1 : -1; }), a = D.accs[id] || {}, am = D.M.accounts.filter(function (x) { return x.id === id; })[0];
        return '<section class="pp-frame lg-acc" aria-label="' + esc(D.label(a)) + '"><span class="pp-frame-l">' + esc(D.label(a)) + (a.archived_at ? " (archived)" : "") + "</span>" + (am && am.shared ? '<p class="mt">Shared account · ' + esc(F.shareText(am)) + "</p>" : "") +
          (l.length ? '<table class="lg-t bal"><thead><tr><th scope="col">Date</th><th scope="col" class="n">' + (l[0].debt ? "Owed" : "Balance") + '</th><th scope="col">Source</th></tr></thead><tbody>' + l.map(function (b) { return '<tr><td class="d">' + esc(dlong(b.date)) + '</td><td class="n">' + A(b.balance) + '</td><td class="s">' + esc(b.src) + "</td></tr>"; }).join("") + "</tbody></table>" : '<p class="none">No reading in this date range.</p>') + "</section>";
      }).join("");
    }
    function draw() {
      var D = model(), focus = root.activeElement && root.activeElement.name;
      el.dataset.theme = S.theme;
      el.innerHTML = '<header class="lg-h"><div><p class="eyebrow">Data › Numbers</p><h1 tabindex="-1">Money: the raw ledger</h1><p class="sub">Every transaction and balance reading saved from your banks, as read. Read-only: nothing here moves money.</p></div>' +
        '<div class="acts"><button class="pp-btn br sm" data-act="hide" aria-pressed="' + S.hide + '">' + (S.hide ? "Show €" : "Hide €") + '</button><button class="pp-btn br sm" data-act="money">The Money page</button></div></header>' +
        '<nav class="pp-tabs lg-tabs" role="tablist" aria-label="Ledger"><button class="pp-tab" role="tab" data-tab="tx" aria-selected="' + (S.tab === "tx") + '">Transactions</button><button class="pp-tab" role="tab" data-tab="balances" aria-selected="' + (S.tab === "balances") + '">Balances</button></nav>' +
        filters(D) + '<div class="lg-body" role="tabpanel">' + (S.tab === "balances" ? balTab(D) : txTab(D)) + "</div>";
      if (focus) { var back = root.querySelector('[name="' + focus + '"]'); if (back) { back.focus(); if (back.type === "search" || back.type === "text") { var v = back.value; back.setSelectionRange && back.setSelectionRange(v.length, v.length); } } }
    }
    var qT = null;
    el.addEventListener("input", function (e) { var t = e.target; if (t.name === "q") { clearTimeout(qT); qT = setTimeout(function () { S.f.q = t.value; S.days = PAGE_DAYS; S.phoneDay = 0; draw(); }, 250); } });
    el.addEventListener("change", function (e) { var t = e.target; if (t.name && t.name !== "q" && S.f.hasOwnProperty(t.name)) { S.f[t.name] = t.value; S.days = PAGE_DAYS; S.phoneDay = 0; draw(); } });
    el.addEventListener("submit", function (e) { e.preventDefault(); });
    el.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return; var d = b.dataset;
      if (d.tab) { S.tab = d.tab; draw(); var tb = root.querySelector('[data-tab="' + d.tab + '"]'); if (tb) tb.focus(); if (o.onTab) o.onTab(d.tab); return; }
      if (d.pday) { S.phoneDay += +d.pday; draw(); return; }
      if (d.act === "more") { S.days += PAGE_DAYS; draw(); return; }
      if (d.act === "clear") { S.f = { acc: "", cat: "", dir: "", from: "", to: "", q: "" }; S.days = PAGE_DAYS; draw(); return; }
      if (d.act === "hide") { S.hide = !S.hide; try { localStorage.setItem(HIDE_KEY, S.hide ? "1" : "0"); } catch (x) { /* private window */ } draw(); var hb = root.querySelector('[data-act="hide"]'); if (hb) hb.focus(); return; }
      if (d.act === "money" && o.onMoney) o.onMoney();
    });
    el.addEventListener("keydown", function (e) { var t = e.target; if (t.getAttribute && t.getAttribute("role") === "tab" && (e.key === "ArrowRight" || e.key === "ArrowLeft")) { e.preventDefault(); S.tab = S.tab === "tx" ? "balances" : "tx"; draw(); var tb = root.querySelector('[data-tab="' + S.tab + '"]'); if (tb) tb.focus(); } });
    var lastW = 0, ro = window.ResizeObserver ? new ResizeObserver(function () { var w = el.clientWidth, ph = w < 700; if ((lastW < 700) !== ph || !lastW) { lastW = w; draw(); } lastW = w; }) : null; if (ro) ro.observe(el);
    draw();
    return { update: function (u) { if (u.data) S.raw = u.data; if (u.theme) S.theme = u.theme; if (u.today) S.today = u.today; if (u.tab) S.tab = u.tab === "balances" ? "balances" : "tx"; S.hide = hidden(); draw(); }, state: function () { return { tab: S.tab, f: S.f, hide: S.hide }; } };
  };
})();
