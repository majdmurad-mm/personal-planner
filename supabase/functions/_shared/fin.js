/* Finance by bank and account. Shared by the Finance page (browser) and the connector, so both always agree.
   Pure functions: rows in, a model out. Balances are readings (one per account per date) kept forever, so
   "over time" and month-end figures come from real readings. Loans, credit cards and a building-savings
   contract in its loan phase are debts: their balance is what is owed, stored as a positive number.
   A shared account counts with "my share" (0–1) in net worth. Nothing here knows a full IBAN. */
(function (g) {
  var F = {};
  F.BANKS = { volksbank: "Berliner Volksbank", scalable: "Scalable Capital", dkb: "DKB", consors: "Consors Finanz", other: "Other" };
  F.BANK_ORDER = ["volksbank", "scalable", "dkb", "other"];
  F.TYPES = { checking: "Checking", savings: "Savings", credit_card: "Credit card", investment: "Investment", building_savings: "Building savings", loan: "Loan", share: "Membership share", shared: "Shared account" };
  F.STALE_DAYS = 14;
  var num = function (v) { return v == null || v === "" || isNaN(+v) ? null : +v; };
  var day = function (d) { return String(d || "").slice(0, 10); };
  var diff = function (a, b) { return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5); };
  var r2 = function (v) { return Math.round(v * 100) / 100; };
  F.bankName = function (id) { return F.BANKS[id] || String(id || "Other").replace(/^./, function (c) { return c.toUpperCase(); }); };
  F.slug = function (s) { return String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "account"; };
  /* never keep a full IBAN or card number: anything that looks like one is cut to its last 4 characters */
  F.scrub = function (s) {
    return String(s == null ? "" : s).replace(/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g, function (m) { var c = m.replace(/\s/g, ""); return "…" + c.slice(-4); })
      .replace(/\b(?:\d[ -]?){13,19}\b/g, function (m) { var c = m.replace(/\D/g, ""); return "…" + c.slice(-4); }).replace(/\s+/g, " ").trim();
  };
  F.last4 = function (s) { var c = String(s == null ? "" : s).replace(/\s/g, "").toUpperCase(); return /^[0-9A-Z]{4,}$/.test(c) ? c.slice(-4) : null; };
  F.isDebt = function (a, det) { return a.type === "loan" || a.type === "credit_card" || (a.type === "building_savings" && String((det && det.phase) || (a.details && a.details.phase) || "") === "loan"); };

  /* months left and the interest still to pay, from balance, yearly rate (%) and monthly payment */
  F.payoff = function (balance, ratePct, payment) {
    var B = num(balance), P = num(payment), r = num(ratePct); if (B == null || !P || B <= 0) return { months: B === 0 ? 0 : null, interest: B === 0 ? 0 : null };
    if (r == null) return { months: Math.ceil(B / P), interest: null };   // rate unknown: an end date, but no interest figure
    if (r === 0) return { months: Math.ceil(B / P), interest: 0 };
    var i = r / 100 / 12; if (P <= B * i) return { months: null, interest: null };   // the payment does not cover the interest
    var n = -Math.log(1 - i * B / P) / Math.log(1 + i); return { months: Math.ceil(n), interest: r2(Math.max(0, n * P - B)) };
  };

  /* V2.1: how a shared account's share reads: "assumed 50 %", "yours: 60 %" or "yours: 1.234 € (fixed)" */
  F.shareText = function (a, money) {
    if (!a || !a.shared) return "";
    if (a.shareAssumed) return "assumed " + Math.round(a.share * 100) + " %";
    if (a.shareMode === "amount") return "yours: " + (money ? money(a.shareAmount) : a.shareAmount + " €") + " (fixed" + (a.balance != null && a.shareAmount > a.balance ? ", capped at the balance" : "") + ")";
    return "yours: " + Math.round(a.share * 100) + " %";
  };
  /* everything the page and get_finance show: accounts with their latest reading, banks, net worth, cash, loans */
  F.model = function (raw, today) {
    raw = raw || {}; today = day(today);
    // loan terms live in fin_loans (V2); they win over the older keys in details
    var LT = {}; (raw.loans || []).forEach(function (l) { LT[l.account_id] = l; });
    var prevEnd = (function () { var d = new Date(today.slice(0, 7) + "-01T12:00:00Z"); d.setUTCDate(0); return d.toISOString().slice(0, 10); })();
    var byAcc = {}; (raw.balances || []).forEach(function (b) { (byAcc[b.account_id] = byAcc[b.account_id] || []).push(b); });
    var accounts = (raw.accounts || []).filter(function (a) { return !a.archived_at; }).map(function (a) {
      var hist = (byAcc[a.id] || []).slice().sort(function (x, y) { return day(x.as_of) < day(y.as_of) ? -1 : 1; });
      var last = hist[hist.length - 1] || null, prev = null; hist.forEach(function (h) { if (day(h.as_of) <= prevEnd) prev = h; });
      var det = Object.assign({}, a.details || {}, (last && last.details) || {}), lt = LT[a.id];
      if (lt) { if (num(lt.rate_pct) != null) det.rate = +lt.rate_pct; if (num(lt.monthly_payment) != null) det.monthlyPayment = +lt.monthly_payment; if (num(lt.original_amount) != null) det.original = +lt.original_amount; if (lt.end_date) det.endDate = day(lt.end_date); if (lt.start_date) det.startDate = day(lt.start_date); if (lt.lender) det.lender = lt.lender; }
      var debt = F.isDebt(a, det), share = num(a.my_share) == null ? 1 : +a.my_share;
      // V2.1: a shared account's share is a percentage or a fixed amount (capped at the balance); never set = assumed
      var isShared = share < 1 || a.type === "shared", mode = a.share_mode === "amount" || a.share_mode === "percent" ? a.share_mode : null, amt = num(a.my_share_amount);
      if (mode === "amount" && (amt == null || debt)) mode = null;
      // a debt is what is owed, whichever sign the bank or an import used
      var owed = function (v) { v = num(v); return v == null ? null : debt ? Math.abs(v) : v; };
      var bal = last ? owed(last.balance) : null, sign = debt ? -1 : 1, age = last ? diff(day(last.as_of), today) : null;
      var mineOf = function (v) { return v == null ? null : mode === "amount" ? r2(Math.max(0, Math.min(amt, v))) : r2(sign * v * share); };
      if (mode === "amount" && bal != null) share = bal > 0 ? Math.min(1, mineOf(bal) / bal) : 0;
      var o = { id: a.id, bank: a.bank || "other", key: a.key, name: a.name, type: a.type, typeName: F.TYPES[a.type] || a.type, last4: a.iban_last4 || null, currency: a.currency || "EUR", share: share, shared: isShared, shareMode: isShared ? mode : null, shareAmount: mode === "amount" ? amt : null, shareAssumed: isShared && !mode, shareSetAt: a.share_set_at || null,
        debt: debt, balance: bal, asOf: last ? day(last.as_of) : null, ageDays: age, stale: age == null || age > F.STALE_DAYS, never: !last, details: det,
        mine: mineOf(bal), prevMine: prev && num(prev.balance) != null ? mineOf(owed(prev.balance)) : null, prevAsOf: prev ? day(prev.as_of) : null,
        history: hist.map(function (h) { return { d: day(h.as_of), v: owed(h.balance) }; }).filter(function (h) { return h.v != null; }) };
      if (debt && a.type !== "credit_card") {
        var p = F.payoff(bal, det.rate, det.monthlyPayment), orig = num(det.original) != null ? +det.original : (o.history.length > 1 ? Math.max.apply(null, o.history.map(function (h) { return h.v; })) : null);
        o.loan = { rate: num(det.rate), payment: num(det.monthlyPayment), monthsLeft: num(det.monthsLeft) != null ? +det.monthsLeft : p.months, futureInterest: num(det.futureInterest) != null ? +det.futureInterest : p.interest, original: orig, progress: orig && bal != null ? Math.max(0, Math.min(1, 1 - bal / orig)) : null, lender: det.lender || null };
        o.loan.payoffDate = o.loan.monthsLeft != null ? F.addMonths(today, o.loan.monthsLeft) : (det.endDate || null);
        // the original amount unknown: how much of the term has passed (start to payoff), marked as time, not money
        var t0 = det.startDate, t1 = o.loan.payoffDate || det.endDate;
        o.loan.timeProgress = o.loan.progress == null && t0 && t1 && t1 > t0 ? Math.max(0, Math.min(1, diff(t0, today) / diff(t0, t1))) : null;
      }
      return o;
    });
    var order = function (b) { var i = F.BANK_ORDER.indexOf(b); return i < 0 ? 98 : i; };
    var bankIds = accounts.map(function (a) { return a.bank; }).filter(function (b, i, l) { return l.indexOf(b) === i; }).sort(function (a, b) { return order(a) - order(b); });
    var sumMine = function (list) { var have = list.filter(function (a) { return a.mine != null; }); return have.length ? r2(have.reduce(function (s, a) { return s + a.mine; }, 0)) : null; };
    var banks = bankIds.map(function (b) { var list = accounts.filter(function (a) { return a.bank === b; }).sort(function (x, y) { return (num(x.position) || 0) - (num(y.position) || 0); }); return { id: b, name: F.bankName(b), accounts: list, total: sumMine(list), shared: list.length > 0 && list.every(function (a) { return a.shared; }) }; });
    var comparable = accounts.filter(function (a) { return a.mine != null && a.prevMine != null; });
    var own = accounts.filter(function (a) { return !a.shared && (a.type === "checking" || a.type === "savings") && a.balance != null; });
    var loans = accounts.filter(function (a) { return a.loan; }).sort(function (x, y) { return (y.loan.rate == null ? -1 : y.loan.rate) - (x.loan.rate == null ? -1 : x.loan.rate); });
    var debtHave = loans.filter(function (a) { return a.balance != null; });
    var floor = num(raw.settings && raw.settings.cash_floor); if (floor == null) floor = 3000;
    var assets = accounts.filter(function (a) { return !a.debt && a.mine != null; }), debts = accounts.filter(function (a) { return a.debt && a.mine != null; });
    return {
      today: today, accounts: accounts, banks: banks,
      netWorth: sumMine(accounts), assets: assets.length ? r2(assets.reduce(function (s, a) { return s + a.mine; }, 0)) : null, debts: debts.length ? r2(-debts.reduce(function (s, a) { return s + a.mine; }, 0)) : null,
      change: comparable.length ? r2(comparable.reduce(function (s, a) { return s + a.mine - a.prevMine; }, 0)) : null, changeSince: comparable.length ? prevEnd : null,
      cash: (function () { var sh = accounts.filter(function (a) { return a.shared && !a.debt && (a.type === "shared" || a.type === "checking" || a.type === "savings") && a.mine != null; }), l = own.concat(sh); return l.length ? r2(own.reduce(function (s, a) { return s + a.balance; }, 0) + sh.reduce(function (s, a) { return s + a.mine; }, 0)) : null; })(), cashFloor: floor,
      cashShared: accounts.filter(function (a) { return a.shared && !a.debt && a.mine != null; }).map(function (a) { return { name: a.name, mine: a.mine, assumed: a.shareAssumed }; }),
      loans: loans, loanDebt: debtHave.length ? r2(debtHave.reduce(function (s, a) { return s + a.balance * a.share; }, 0)) : null,
      // net worth is complete only when every account has a reading from the last F.STALE_DAYS days
      incomplete: accounts.some(function (a) { return a.stale; }), missing: accounts.filter(function (a) { return a.stale; }).map(function (a) { return (a.bank && a.bank !== "other" ? F.bankName(a.bank) + " " : "") + a.name; }),
      needsRefresh: accounts.filter(function (a) { return a.stale; }).sort(function (x, y) { return (y.ageDays == null ? 1e9 : y.ageDays) - (x.ageDays == null ? 1e9 : x.ageDays); })
    };
  };

  /* net worth per month for the hero bars. A month shows its last COMPLETE date (every account read on or before it);
     a date with accounts missing is left out, never drawn as a drop. Months known only from the older snapshot show
     what you owned that month (snapshot: true), labelled, because the snapshot did not hold every debt. */
  F.nwHistory = function (rows, balances) {
    var src = {}; (balances || []).forEach(function (b) { var d = day(b.as_of); src[d] = src[d] || { snap: 0, other: 0 }; src[d][b.source === "snapshot" ? "snap" : "other"]++; });
    var by = {};
    (rows || []).slice().sort(function (a, b) { return day(a.as_of) < day(b.as_of) ? -1 : 1; }).forEach(function (r) {
      var d = day(r.as_of), m = d.slice(0, 7), snap = !!(src[d] && src[d].snap && !src[d].other), complete = num(r.accounts) != null && +r.accounts_with_value >= +r.accounts;
      if (snap) { if (num(r.assets) != null && (!by[m] || by[m].snapshot)) by[m] = { month: m, date: d, snapshot: true, own: r2(+r.assets), owe: null, netWorth: null }; return; }
      if (complete) by[m] = { month: m, date: d, snapshot: false, own: num(r.assets) == null ? null : r2(+r.assets), owe: num(r.debts) == null ? null : r2(+r.debts), netWorth: num(r.net_worth) == null ? null : r2(+r.net_worth) };
    });
    return Object.keys(by).sort().map(function (k) { return by[k]; });
  };
  /* a monthly snapshot category that holds rent AND a one-off deposit (named "Rent+deposit: <place>"): the rent part is
     the place's monthly figure from the snapshot's property list and stays a fixed cost; the rest is a one-off deposit,
     not a fixed cost. Without a monthly figure for the place, the line stays whole and is marked. */
  F.splitDeposit = function (cats, property) {
    var placeOf = function (s) { var i = String(s).indexOf(":"); return F.norm(i < 0 ? "" : String(s).slice(i + 1)); };
    var rentFor = function (place) { var p = (property || []).filter(function (x) { return place && F.norm(x.item).indexOf(place) === 0 && num(x.monthly) != null; })[0]; return p ? Math.abs(+p.monthly) : null; };
    var out = [];
    (cats || []).forEach(function (c) {
      var name = String(c.category || ""), v = num(c.amount);
      if (!/^\s*rent\s*\+\s*deposit\b/i.test(name) || v == null) { out.push(c); return; }
      var place = name.indexOf(":") < 0 ? "" : name.slice(name.indexOf(":") + 1).trim(), rent = rentFor(placeOf(name)), abs = Math.abs(v), sg = v < 0 ? -1 : 1;
      if (rent == null) { out.push(Object.assign({}, c, { mixed: true })); return; }
      var r = Math.min(abs, rent), dep = r2(abs - r);
      out.push(Object.assign({}, c, { category: "Rent" + (place ? ": " + place : ""), amount: r2(sg * r), splitFrom: name }));
      if (dep > 0) out.push(Object.assign({}, c, { category: "Deposit" + (place ? ": " + place : ""), amount: r2(sg * dep), oneOff: true, splitFrom: name }));
    });
    return out;
  };

  /* ---------- transactions ---------- */
  var norm = function (s) { return String(s == null ? "" : s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim(); };
  F.norm = norm;
  /* the same transaction pushed twice gets the same fingerprint; two truly identical ones on one day are numbered */
  F.fingerprints = function (list) {
    var seen = {};
    return (list || []).map(function (t) { var base = day(t.date) + "|" + (num(t.amount) == null ? "" : (+t.amount).toFixed(2)) + "|" + norm(t.counterparty) + "|" + norm(t.purpose); seen[base] = (seen[base] || 0) + 1; return base + "|" + seen[base]; });
  };
  /* categories by rules on counterparty and purpose. The owner's rules come first, then these general ones. */
  F.DEFAULT_RULES = [
    ["lieferando|wolt|uber eats|delivery hero|flink|gorillas", "Food delivery"], ["rewe|edeka|lidl|aldi|penny|netto|kaufland|dm drogerie|rossmann|denns|bio company", "Groceries & drugstore"],
    ["netflix|spotify|disney|apple com bill|youtube premium|prime video|audible", "Streaming & subs"], ["amazon|amzn", "Amazon"], ["paypal", "PayPal (various)"],
    ["bvg|deutsche bahn|db vertrieb|deutschlandticket", "Transit pass"], ["vattenfall|stromio|e on|eprimo|strom", "Electricity"], ["telekom|vodafone|o2|1und1|1 1|congstar", "Mobile"],
    ["miete|rent", "Rent"], ["steam", "Gaming (Steam)"], ["wellhub|urban sports|fitness", "Wellhub"], ["geldautomat|bargeld|cash withdrawal|atm", "Cash withdrawals"],
    ["entgelt|kontofuhrung|zinsen|sollzins", "Bank fees & interest"], ["gehalt|lohn|salary", "Salary"], ["restaurant|cafe|bar |bistro|imbiss", "Dining & going out"], ["sparplan|depot|wertpapier", "Investing"]
  ];
  /* V2.9.9 (DECISIONS "PayPal payments get their shop"): a PayPal line that does not name the shop ("PayPal (merchant
     not shown)", or a bank line with only PayPal's name) is To check, never a category: the placeholder "PayPal (various)"
     counts as no category. A line that names its shop ("PayPal · Wolt") is filed by the rules on that shop. */
  F.PAYPAL_PLACEHOLDER = "PayPal (various)";
  F.paypalBlind = function (t) {
    if (!t) return false;
    var cp = String(t.counterparty || ""), hay = norm(cp) + " " + norm(t.purpose);
    if (!/(^| )paypal( |$)/.test(hay)) return false;
    if (/·/.test(cp) && !/merchant not shown/i.test(cp)) return false;
    return !t.category || t.category === F.PAYPAL_PLACEHOLDER;
  };
  F.catOf = function (t, rules) { return F.paypalBlind(t) ? null : t.category || F.categorize(t, rules); };
  /* a PayPal receipt email (English or German) → { amount (positive, euros), shop } or null. Only the receipt's own
     sentence counts: "You sent a payment of €50.00 EUR to Shop", "You paid €12.15 EUR to Shop", "Receipt for your payment
     to Shop" with "Total €50.00", "Sie haben eine Zahlung über 50,00 € EUR an Shop gesendet", "Ihre Zahlung an Shop". */
  F.paypalReceipt = function (subject, body) {
    var txt = (String(subject || "") + "\n" + String(body || "")).replace(/ /g, " ").replace(/[ \t]+/g, " ");
    var money = function (s) { if (!s) return null; s = String(s).replace(/[€\s]|EUR/g, ""); if (/,\d{2}$/.test(s)) s = s.replace(/\./g, "").replace(",", "."); else s = s.replace(/,/g, ""); var n = parseFloat(s); return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null; };
    var pats = [
      /(?:sent a payment of|paid|payment of)\s(€\s?[\d.,]+|[\d.,]+\s?€)(?:\s?EUR)?\s(?:EUR\s)?to\s([^\n.!]{2,80}?)(?:\s(?:for|on|using|with)\b|[.!\n]|$)/i,
      /Zahlung (?:über|von|in Höhe von)\s(€\s?[\d.,]+|[\d.,]+\s?€)(?:\s?EUR)?\s(?:EUR\s)?an\s([^\n.!]{2,80}?)(?:\s(?:gesendet|geleistet|autorisiert)|[.!\n]|$)/i,
      /(?:Sie haben|du hast)\s(€\s?[\d.,]+|[\d.,]+\s?€)(?:\s?EUR)?\s(?:EUR\s)?an\s([^\n.!]{2,80}?)\s(?:gesendet|gezahlt|bezahlt)/i
    ];
    for (var i = 0; i < pats.length; i++) { var m = pats[i].exec(txt); if (m) { var a = money(m[1]), s = String(m[2]).trim(); if (a && s && !/^paypal$/i.test(s)) return { amount: a, shop: s.slice(0, 80) }; } }
    var to = /(?:Receipt for your payment to|payment to|Ihre Zahlung an|Zahlung an)\s([^\n.!]{2,80}?)(?:\s*[\n.!]|$)/i.exec(txt), tot = /(?:Total|Gesamt(?:betrag)?|Betrag|Amount)[:\s]+(€\s?[\d.,]+|[\d.,]+\s?€)/i.exec(txt);
    if (to && tot) { var a2 = money(tot[1]), s2 = to[1].trim(); if (a2 && s2 && !/^paypal$/i.test(s2)) return { amount: a2, shop: s2.slice(0, 80) }; }
    return null;
  };
  /* which receipt belongs to a bank line: the same amount (to the cent) within `slack` days (default 4) either side.
     Exactly one receipt → it; none or several → null (never a guess). receipts: [{ date: "YYYY-MM-DD", amount, shop }] */
  F.paypalPick = function (t, receipts, slack) {
    slack = slack == null ? 4 : slack; var amt = Math.round(Math.abs(+t.amount) * 100), d0 = new Date(String(t.date).slice(0, 10) + "T12:00:00Z").getTime();
    var hit = (receipts || []).filter(function (r) { return r && Math.round(r.amount * 100) === amt && Math.abs(new Date(String(r.date).slice(0, 10) + "T12:00:00Z").getTime() - d0) <= slack * 864e5; });
    var shops = {}; hit.forEach(function (r) { shops[norm(r.shop)] = r; });
    var keys = Object.keys(shops);
    return keys.length === 1 && hit.length === 1 ? shops[keys[0]] : null;
  };
  F.categorize = function (t, rules) {
    if (F.paypalBlind({ counterparty: t.counterparty, purpose: t.purpose, category: null })) return null;
    var hay = " " + norm(t.counterparty) + " " + norm(t.purpose) + " ";
    for (var i = 0; i < (rules || []).length; i++) { var r = rules[i]; if (!r || r.archived_at || !r.match) continue; if (hay.indexOf(norm(r.match)) >= 0) return r.category; }
    for (var j = 0; j < F.DEFAULT_RULES.length; j++) { if (new RegExp("(^| )(" + F.DEFAULT_RULES[j][0] + ")").test(hay)) return F.DEFAULT_RULES[j][1]; }
    return null;
  };
  /* transfers between my own accounts (the shared one included): the same amount leaving one and arriving in another within 3 days */
  F.internalIds = function (txs) {
    var out = {}, used = {}, list = (txs || []).filter(function (t) { return !t.archived_at && num(t.amount) != null; });
    list.forEach(function (t) { if (t.internal) out[t.id] = 1; });
    var ins = list.filter(function (t) { return +t.amount > 0; });
    list.filter(function (t) { return +t.amount < 0; }).forEach(function (o) {
      for (var i = 0; i < ins.length; i++) { var n = ins[i]; if (used[n.id] || n.account_id === o.account_id) continue; if (Math.abs(+n.amount + +o.amount) < 0.005 && Math.abs(diff(day(o.date), day(n.date))) <= 3) { used[n.id] = 1; out[o.id] = 1; out[n.id] = 1; break; } }
    });
    return out;
  };
  /* income and spending per month with categories; the shared account's flows are kept apart so nothing counts twice */
  F.cashflow = function (txs, accounts, rules) {
    var acc = {}; (accounts || []).forEach(function (a) { acc[a.id] = a; });
    var internal = F.internalIds(txs), months = {}, toCheck = [];
    (txs || []).forEach(function (t) {
      if (t.archived_at || num(t.amount) == null) return;
      var a = acc[t.account_id] || {}, shared = a.type === "shared" || (num(a.my_share) != null && +a.my_share < 1), m = day(t.date).slice(0, 7);
      var M = months[m] = months[m] || { month: m, income: 0, spend: 0, categories: {}, shared: { in: 0, out: 0 }, internal: 0 };
      if (internal[t.id]) { M.internal = r2(M.internal + Math.abs(+t.amount) / 2); return; }
      if (shared) { if (+t.amount > 0) M.shared.in = r2(M.shared.in + +t.amount); else M.shared.out = r2(M.shared.out - +t.amount); return; }
      var cat = F.catOf(t, rules);
      if (+t.amount > 0) M.income = r2(M.income + +t.amount); else { M.spend = r2(M.spend - +t.amount); var k = cat || "To check"; M.categories[k] = r2((M.categories[k] || 0) - +t.amount); }
      if (!cat) toCheck.push(t);
    });
    return { months: Object.keys(months).sort().map(function (k) { return months[k]; }), toCheck: toCheck, internal: internal };
  };
  /* ---------- V2: kinds, imports, spending, subscriptions, early payoff, the stat ---------- */
  F.addMonths = function (d, n) { var x = new Date(day(d) + "T12:00:00Z"), dd = x.getUTCDate(); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n); var last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate(); x.setUTCDate(Math.min(dd, last)); return x.toISOString().slice(0, 10); };
  var monthsBetween = function (a, b) { var out = [], y = +a.slice(0, 4), m = +a.slice(5, 7); while (true) { var k = y + "-" + (m < 10 ? "0" : "") + m; if (k > b) break; out.push(k); m++; if (m > 12) { m = 1; y++; } } return out; };
  F.monthsBetween = monthsBetween;
  /* name -> category row (case-insensitive) */
  F.catIndex = function (cats) { var o = {}; (cats || []).forEach(function (c) { if (!c.archived_at && c.name) o[String(c.name).toLowerCase()] = c; }); return o; };
  /* what a transaction is: income, spending, internal, investment or loan_payment */
  F.kindOf = function (t, catIdx) {
    if (t.internal) return "internal";
    var c = t.category && catIdx ? catIdx[String(t.category).toLowerCase()] : null, g = c ? c.category_group : null;
    if (g === "internal") return "internal"; if (g === "investment") return "investment"; if (g === "loan") return "loan_payment"; if (g === "income") return "income";
    return num(t.amount) != null && +t.amount > 0 ? "income" : "spending";
  };
  /* what one push of transactions covered, and the months it did not: months inside its range with no rows, and
     months between the account's previous import and this one. "No guessing": these are reported, never filled. */
  F.coverage = function (dates, prevTo) {
    var ds = (dates || []).map(day).filter(Boolean).sort(); if (!ds.length) return { from: null, to: null, months: [], missing: [] };
    var from = ds[0], to = ds[ds.length - 1], have = {}; ds.forEach(function (d) { have[d.slice(0, 7)] = 1; });
    var span = monthsBetween(from.slice(0, 7), to.slice(0, 7)), missing = span.filter(function (m) { return !have[m]; });
    if (prevTo && day(prevTo) < from) { var gap = monthsBetween(day(prevTo).slice(0, 7), from.slice(0, 7)).slice(1, -1); missing = gap.concat(missing); }
    return { from: from, to: to, months: Object.keys(have).sort(), missing: missing.filter(function (m, i, l) { return l.indexOf(m) === i; }) };
  };
  /* accounts at a bank that a balances push did not include */
  F.missingAccounts = function (accounts, bank, seenIds) { var s = {}; (seenIds || []).forEach(function (id) { s[id] = 1; }); return (accounts || []).filter(function (a) { return !a.archived_at && a.bank === bank && !s[a.id]; }).map(function (a) { return a.name; }); };
  /* Spending by month. Internal moves (between my accounts, to and from the shared one) and money put into savings
     are neither income nor spending. On a shared account my share of each transaction counts, or all of it when the
     category is marked fully mine. Groups come from fin_categories: fixed, flexible, income. */
  F.spending = function (txs, accounts, cats, rules) {
    var acc = {}; (accounts || []).forEach(function (a) { acc[a.id] = a; });
    var idx = F.catIndex(cats), internal = F.internalIds(txs), months = {}, toCheck = [];
    (txs || []).forEach(function (t) {
      if (t.archived_at || num(t.amount) == null) return;
      var cat = F.catOf(t, rules), tt = { internal: t.internal || internal[t.id], category: cat, amount: t.amount };
      var kind = t.kind && t.kind !== "spending" && t.kind !== "income" ? t.kind : F.kindOf(tt, idx), m = day(t.date).slice(0, 7);
      var M = months[m] = months[m] || { month: m, income: 0, spend: 0, fixed: 0, flexible: 0, categories: {}, internal: 0, invested: 0, loans: 0, count: 0 };
      M.count++;
      if (kind === "internal") { M.internal = r2(M.internal + Math.abs(+t.amount)); return; }
      var a = acc[t.account_id] || {}, share = num(a.my_share) == null ? 1 : +a.my_share, c = cat ? idx[String(cat).toLowerCase()] : null;
      var f = (share < 1 && !(c && c.fully_mine)) ? share : 1, v = r2(+t.amount * f);
      if (kind === "investment") { M.invested = r2(M.invested - v); return; }
      if (kind === "income") { M.income = r2(M.income + v); if (!cat) toCheck.push(t); return; }
      var out = -v, grp = kind === "loan_payment" ? "fixed" : c && c.category_group === "fixed" ? "fixed" : "flexible", k = cat || "To check";
      if (kind === "loan_payment") M.loans = r2(M.loans + out);
      M.spend = r2(M.spend + out); M[grp] = r2(M[grp] + out);
      var C = M.categories[k] = M.categories[k] || { name: k, amount: 0, group: grp }; C.amount = r2(C.amount + out);
      if (!cat) toCheck.push(t);
    });
    var list = Object.keys(months).sort().map(function (k) { var M = months[k]; M.net = r2(M.income - M.spend); return M; });
    var avg = function (key) { var full = list.slice(0, -1); if (!full.length) return null; return r2(full.reduce(function (s, M) { return s + M[key]; }, 0) / full.length); };
    var catAvg = {}; list.slice(0, -1).forEach(function (M) { Object.keys(M.categories).forEach(function (k) { catAvg[k] = (catAvg[k] || 0) + M.categories[k].amount; }); });
    var n = Math.max(1, list.length - 1); Object.keys(catAvg).forEach(function (k) { catAvg[k] = r2(catAvg[k] / n); });
    return { months: list, toCheck: toCheck, internal: internal, average: { income: avg("income"), spend: avg("spend"), fixed: avg("fixed"), flexible: avg("flexible"), categories: catAvg } };
  };
  /* subscriptions: the same counterparty charged in at least 2 of the last 4 months at a similar amount, in a fixed-cost
     category (or not yet categorised). Rent, loan payments, transfers and savings are regular too, but not subscriptions. */
  var NOT_SUB = /\b(rent|miete|kaltmiete|warmmiete|loan|kredit|darlehen|tilgung)\b/i;
  F.subscriptions = function (txs, today, cats) {
    var since = F.addMonths(day(today), -4), by = {}, idx = F.catIndex(cats);
    (txs || []).forEach(function (t) {
      if (t.archived_at || num(t.amount) == null || +t.amount >= 0 || day(t.date) < since || t.internal || (t.kind && t.kind !== "spending")) return;
      var c = t.category ? idx[String(t.category).toLowerCase()] : null;
      if (t.category && (!c || c.category_group !== "fixed" || NOT_SUB.test(t.category))) return;
      var k = norm(t.counterparty); if (!k) return; (by[k] = by[k] || []).push(t);
    });
    return Object.keys(by).map(function (k) {
      var l = by[k].slice().sort(function (a, b) { return day(a.date) < day(b.date) ? 1 : -1; }), months = {}; l.forEach(function (t) { months[day(t.date).slice(0, 7)] = 1; });
      var last = -l[0].amount, similar = l.filter(function (t) { return Math.abs(-t.amount - last) <= Math.max(1, last * 0.15); }).length;
      return Object.keys(months).length >= 2 && similar >= 2 ? { name: l[0].counterparty, monthly: r2(last), lastCharge: day(l[0].date), charges: l.length, category: l[0].category || null } : null;
    }).filter(Boolean).sort(function (a, b) { return b.monthly - a.monthly; });
  };
  /* early payoff estimate: the balance left on a chosen date if the plan runs as now, and the interest that paying it
     off then would save. An estimate: the bank's payoff quote is the real number. */
  F.earlyPayoff = function (balance, ratePct, payment, today, date) {
    var B = num(balance), P = num(payment), r = num(ratePct); today = day(today); date = day(date);
    if (B == null || !P || r == null || !date || date <= today) return null;
    var i = r / 100 / 12, months = monthsBetween(today.slice(0, 7), date.slice(0, 7)).length - 1, paidInterest = 0;
    for (var k = 0; k < months && B > 0; k++) { var it = B * i; paidInterest += it; B = Math.max(0, B + it - P); }
    var full = F.payoff(balance, ratePct, payment);
    return { date: date, months: months, balance: r2(B), interestUntilThen: r2(paidInterest), interestSaved: full.interest == null ? null : r2(Math.max(0, full.interest - paidInterest)), estimate: true };
  };
  /* the Money stat (the Character page will read this later) */
  F.stat = function (M) {
    return { netWorth: M.netWorth, complete: !M.incomplete, accountsNotRead: M.missing.length, changeSinceLastMonth: M.change, cash: M.cash, cashFloor: M.cashFloor, cashAboveFloor: M.cash == null ? null : r2(M.cash - M.cashFloor), debt: M.debts, loanDebt: M.loanDebt,
      lastUpdated: M.accounts.reduce(function (m, a) { return a.asOf && (!m || a.asOf > m) ? a.asOf : m; }, null) };
  };
  F.similar = function (t, txs) { var c = norm(t.counterparty); return c ? (txs || []).filter(function (x) { return x.id !== t.id && !x.archived_at && norm(x.counterparty) === c; }) : []; };
  /* a short form for Claude: names and amounts, no ids, no account numbers */
  F.brief = function (M) {
    return { netWorth: M.netWorth, changeSinceLastMonth: M.change, cash: M.cash, cashFloor: M.cashFloor, loanDebt: M.loanDebt,
      banks: M.banks.map(function (b) { return { bank: b.name, total: b.total, accounts: b.accounts.map(function (a) { var o = { name: a.name, type: a.typeName, balance: a.balance, asOf: a.asOf, daysOld: a.ageDays }; if (a.shared) { o.myShare = a.share; o.mine = a.mine; o.share = F.shareText(a); o.shareMode = a.shareMode || "assumed"; if (a.shareMode === "amount") o.shareAmount = a.shareAmount; } if (a.debt) o.debt = true; if (a.type === "investment") { o.gainEur = num(a.details.gainEur); o.gainPct = num(a.details.gainPct); o.sparplan = num(a.details.sparplan); } if (a.stale) o.needsRefresh = true; return o; }) }; }),
      loans: M.loans.map(function (a) { return { name: a.name, balance: a.balance, ratePct: a.loan.rate, monthlyPayment: a.loan.payment, monthsLeft: a.loan.monthsLeft, futureInterest: a.loan.futureInterest, paidOffPct: a.loan.progress == null ? null : Math.round(a.loan.progress * 100) }; }),
      needsRefresh: M.needsRefresh.map(function (a) { return F.bankName(a.bank) + ": " + a.name + (a.never ? " (never read)" : " (" + a.ageDays + " days old)"); }) };
  };
  g.PPFin = F;
})(typeof globalThis !== "undefined" ? globalThis : this);
