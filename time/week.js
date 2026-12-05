/* The Week (Time › Past › Week): the date range in big light numerals, pillar counters with small ring gauges, and
   seven day columns (Monday to Sunday, today marked) of cards: each task, event, workout and habit is a card in its
   pillar colour with its time, title, project or goal, and duration. Done cards are filled ("settled"), planned ones
   outlined. The work block is one card per work day, once the work hours are set. A counter filters the week to its
   pillar. A phone shows one day at a time with the counters on top. */
(function () {
  var W = window.PPWeek = {};
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var PAD = function (n) { return (n < 10 ? "0" : "") + n; };
  var hhmm = function (m) { m = ((Math.round(m) % 1440) + 1440) % 1440; return Math.floor(m / 60) + ":" + PAD(m % 60); };
  var dur = function (min) { return min >= 60 ? (Math.round(min / 6) / 10 + " h").replace(".", ",") : Math.round(min) + " min"; };
  var NAME = { health: "Health", money: "Money", time: "Time and Place", work: "Work", people: "People", spirit: "Spirit", skills: "Skills" };
  var KIND = { task: "Task", event: "Event", habit: "Habit", workout: "Workout", work: "Work block" };
  function ring(v, max, col) {
    var r = 15, c = 2 * Math.PI * r, f = max ? Math.max(0, Math.min(1, v / max)) : 0;
    return '<svg class="wk-ring" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="' + r + '" class="wk-rt"/><circle cx="20" cy="20" r="' + r + '" class="wk-rv" style="stroke:' + col + '" stroke-dasharray="' + (c * f).toFixed(1) + " " + c.toFixed(1) + '" transform="rotate(-90 20 20)"/></svg>';
  }
  W.mount = function (el, o) {
    var S = { d: null, filter: null, day: null };
    function render() {
      var d = S.d; if (!d) return;
      var days = []; for (var i = 0; i < 7; i++) days.push(d.dates[i]);
      if (!S.day || days.indexOf(S.day) < 0) S.day = days.indexOf(d.today) >= 0 ? d.today : days[0];
      var narrow = el.clientWidth < 700, a = days[0], b = days[6];
      var h = '<header class="wk-head"><div class="wk-range"><span class="wk-big">' + a.slice(8, 10) + " <i>→</i> " + b.slice(8, 10) + '</span><span class="wk-mo">' + esc(new Date(a + "T12:00:00").toLocaleDateString("en-GB", { month: "long" }) + (a.slice(5, 7) !== b.slice(5, 7) ? " – " + new Date(b + "T12:00:00").toLocaleDateString("en-GB", { month: "long" }) : "") + " " + b.slice(0, 4)) + "</span></div>" +
        '<div class="wk-nav"><button type="button" class="pp-btn br sm" data-wk="-7" aria-label="Previous week">‹</button><button type="button" class="pp-btn br sm" data-wk="0"' + (d.isThis ? " disabled" : "") + '>This week</button><button type="button" class="pp-btn br sm" data-wk="7" aria-label="Next week">›</button></div></header>';
      h += '<div class="wk-counters" role="group" aria-label="Filter the week by pillar">' + d.counters.map(function (c) {
        var on = S.filter === c.pillar;
        return '<button type="button" class="wk-ctr" data-filter="' + c.pillar + '" aria-pressed="' + on + '" style="--c:var(--p-' + c.pillar + ')" title="' + esc(c.title) + '">' + ring(c.value || 0, c.target, "var(--p-" + c.pillar + ")") +
          '<span class="wk-cv"><b>' + esc(c.display) + "</b>" + (c.targetText ? "<small>/ " + esc(c.targetText) + "</small>" : "") + '</span><span class="wk-cl">' + esc(c.label) + "</span></button>";
      }).join("") + "</div>";
      if (d.note) h += '<p class="wk-note">' + d.note + "</p>";
      if (narrow) h += '<div class="wk-pills" role="tablist" aria-label="Day">' + days.map(function (x) { var on = x === S.day; return '<button type="button" role="tab" data-day-pick="' + x + '" aria-selected="' + on + '" class="' + (x === d.today ? "today" : "") + '">' + new Date(x + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short" }) + " " + +x.slice(8, 10) + "</button>"; }).join("") + "</div>";
      h += '<div class="wk-cols' + (narrow ? " one" : "") + '">' + (narrow ? [S.day] : days).map(function (x) {
        var items = d.cards.filter(function (c) { return c.date === x && (!S.filter || c.pillar === S.filter); });
        var dn = new Date(x + "T12:00:00"), isT = x === d.today;
        return '<section class="wk-col' + (isT ? " today" : "") + (x < d.today ? " past" : "") + '" aria-label="' + esc(dn.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) + (isT ? ", today" : "")) + '">' +
          '<button type="button" class="wk-dh" data-open-day="' + x + '" title="Open the Day page"><span>' + dn.toLocaleDateString("en-GB", { weekday: "short" }).toUpperCase() + "</span><b>" + +x.slice(8, 10) + "</b>" + (isT ? "<em>today</em>" : "") + "</button>" +
          (items.length ? '<ul class="wk-cards">' + items.map(card).join("") + "</ul>" : '<p class="wk-empty">' + (S.filter ? "Nothing for " + NAME[S.filter] + "." : "Nothing on this day.") + "</p>") + "</section>";
      }).join("") + "</div>";
      el.innerHTML = h;
    }
    function card(c) {
      var t = c.time != null ? hhmm(c.time) + (c.kind === "work" || c.kind === "event" || c.kind === "habit" || c.kind === "workout" ? "–" + hhmm(c.time + c.min) : "") : "";
      var col = c.pillar ? "var(--p-" + c.pillar + ")" : "var(--ui-faint)";
      var lab = [t, c.title, c.parent, dur(c.min), c.done ? "done" : "planned", c.pillar ? NAME[c.pillar] : "No pillar", c.assumed ? "date assumed" : ""].filter(Boolean).join(", ");
      return '<li><button type="button" class="wk-card ' + (c.done ? "done" : "plan") + (c.kind === "work" ? " work" : "") + '" style="--c:' + col + '" data-card-day="' + c.date + '" aria-label="' + esc(lab) + '" title="' + esc(lab) + '">' +
        '<span class="wk-ct">' + esc(t || KIND[c.kind] || "") + '</span><b class="wk-cn">' + esc(c.title) + "</b>" + (c.parent ? '<span class="wk-cp">' + esc(c.parent) + "</span>" : "") +
        '<span class="wk-cd">' + esc(dur(c.min)) + (c.assumed ? " · date assumed" : "") + (c.def ? " · usual length" : "") + "</span></button></li>";
    }
    el.addEventListener("click", function (e) {
      var t = e.target.closest("button"); if (!t) return; var dd = t.dataset;
      if (dd.filter) { S.filter = S.filter === dd.filter ? null : dd.filter; render(); var b = el.querySelector('[data-filter="' + dd.filter + '"]'); if (b) b.focus(); return; }
      if (dd.dayPick) { S.day = dd.dayPick; render(); var p = el.querySelector('[data-day-pick="' + dd.dayPick + '"]'); if (p) p.focus(); return; }
      if (dd.wk != null && o.onWeek) { o.onWeek(+dd.wk); return; }
      if ((dd.openDay || dd.cardDay) && o.onDay) o.onDay(dd.openDay || dd.cardDay);
    });
    var ro = window.ResizeObserver ? new ResizeObserver(function () { var n = el.clientWidth < 700, was = !!el.querySelector(".wk-cols.one"); if (S.d && n !== was) render(); }) : null; if (ro) ro.observe(el);
    return { set: function (d) { S.d = d; render(); }, state: function () { return { filter: S.filter, day: S.day }; }, destroy: function () { if (ro) ro.disconnect(); el.innerHTML = ""; } };
  };
})();
