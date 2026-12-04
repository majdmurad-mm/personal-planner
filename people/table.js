/* People page, part 3: the Table view. Photo, name, group, band, score with its trend, last mention or contact,
   open threads, birthday. Each row carries its group colour on the left edge and a group chip. Sortable by any
   column (click or Enter on the header), filtered by the same filters as the map. On a phone it becomes cards.
   A click (or Enter on the name) opens the person in the right panel. */
(function () {
  "use strict";
  var C = window.PPPeopleCore, K = window.PPPeopleSky, esc = K.esc, av = K.av, BANDS = C.BANDS;
  var COLS = [
    { k: "photo", t: "", sort: null },
    { k: "name", t: "Name", sort: function (p) { return p.name.toLowerCase(); } },
    { k: "group", t: "Group", sort: function (p) { return (p.gLabel || "~").toLowerCase(); } },
    { k: "band", t: "Closeness", sort: function (p) { return p.close == null ? 1e9 : -p.close; } },   // Data pass: the owner's number
    { k: "score", t: "Computed", sort: function (p) { return -p.score; } },
    { k: "last", t: "Last mention or contact", sort: function (p) { return p.daysSince == null ? 1e9 : p.daysSince; } },
    { k: "threads", t: "Open threads", sort: function (p) { return -p.threads.length; } },
    { k: "bday", t: "Birthday", sort: function (p) { return p.bday == null ? 1e9 : p.bday; } }
  ];
  function trend(p) { return p.arrow === "in" ? '<span class="tr in" title="Moved in a band in the last 30 days"><i aria-hidden="true">↑</i><span class="pp-sr">moved in</span></span>' : p.arrow === "out" ? '<span class="tr out" title="Drifted out a band in the last 30 days"><i aria-hidden="true">↓</i><span class="pp-sr">drifted out</span></span>' : '<span class="tr flat" aria-hidden="true">·</span>'; }
  function last(p) { return p.daysSince == null ? '<span class="soft">—</span>' : esc(C.ago(p.daysSince)); }
  function chip(p) { return '<span class="gchip" style="--gc:' + esc(p.color) + '">' + esc(p.gLabel || "No group") + "</span>"; }
  function band(p) { return p.close == null ? '<span class="soft">—</span>' : "<b>" + p.close + '</b> <span class="soft">' + esc(BANDS[p.band].toLowerCase()) + "</span>" + (p.strain ? ' <span class="tone t-' + p.strain + '"><i aria-hidden="true"></i>' + p.strain + "</span>" : ""); }
  function bday(p) { return p.bdayText ? esc(p.bdayText) + (p.bday != null && p.bday <= 30 ? ' <span class="soft">· ' + esc(C.inDays(p.bday)) + "</span>" : "") : '<span class="soft">—</span>'; }

  function rows(M, st) {
    var list = M.P.filter(function (p) { return (st.flt.archived ? p.archived : !p.archived) && K.match(p, st); });
    var col = COLS.filter(function (c) { return c.k === st.sort.k; })[0] || COLS[3], dir = st.sort.dir || 1;
    list.sort(function (a, b) { var x = col.sort(a), y = col.sort(b); return (x < y ? -1 : x > y ? 1 : 0) * dir || b.score - a.score || (a.name < b.name ? -1 : 1); });
    return list;
  }
  function html(M, st) {
    var list = rows(M, st);
    if (!list.length) return '<p class="none">Nobody matches. Clear the search or the filters to see everyone.</p>';
    if (st.narrow) return '<ul class="cards" aria-label="People">' + list.map(function (p) {
      return '<li><button class="card' + (st.sel === p.id ? " on" : "") + (p.off ? " off" : "") + '" data-id="' + p.id + '" style="--gc:' + esc(p.color) + '">' + av(p) + '<span class="cn"><b>' + esc(p.name) + "</b>" + chip(p) + '</span><span class="cm"><span>' + band(p) + " · " + p.score + " " + trend(p) + "</span><span>" + last(p) + (p.threads.length ? " · " + p.threads.length + " open" : "") + (p.bdayText ? " · " + esc(p.bdayText) : "") + "</span></span></button></li>";
    }).join("") + "</ul>";
    var head = COLS.map(function (c) {
      if (!c.sort) return '<th scope="col"><span class="pp-sr">Photo</span></th>';
      var on = st.sort.k === c.k, as = on ? (st.sort.dir === -1 ? "descending" : "ascending") : "none";
      return '<th scope="col" aria-sort="' + as + '"' + (c.k === "score" || c.k === "threads" || c.k === "band" ? ' class="num"' : "") + '><button class="sorth" data-sort="' + c.k + '">' + esc(c.t) + '<i aria-hidden="true">' + (on ? (st.sort.dir === -1 ? "▾" : "▴") : "") + "</i></button></th>";
    }).join("");
    return '<table class="ptable"><caption class="pp-sr">People, ' + list.length + ' rows. Sort with the column headers.</caption><thead><tr>' + head + "</tr></thead><tbody>" + list.map(function (p) {
      return '<tr data-id="' + p.id + '" class="' + (st.sel === p.id ? "on" : "") + (p.off ? " off" : "") + '" style="--gc:' + esc(p.color) + '"><td class="ph">' + av(p) + '</td><th scope="row"><button class="nmb" data-id="' + p.id + '">' + esc(p.name) + "</button>" + (p.off ? ' <span class="soft">' + (p.archived ? "archived" : p.inMemory ? "in memory" : "cut off") + "</span>" : "") + "</th><td>" + chip(p) + "</td><td>" + band(p) + '</td><td class="num">' + p.score + " " + trend(p) + "</td><td>" + last(p) + '</td><td class="num">' + (p.threads.length || '<span class="soft">—</span>') + "</td><td>" + bday(p) + "</td></tr>";
    }).join("") + "</tbody></table>";
  }
  window.PPPeopleTable = { html: html, rows: rows, COLS: COLS };
})();
