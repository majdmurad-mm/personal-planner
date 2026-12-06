/* PPZip (Planner V2.8): read the files inside a .zip in the browser, with no library and nothing uploaded.
   Used by the Timeline upload (Places) and the Spotify history upload (Spirit › Music): the raw file is read here,
   parsed, and dropped; it is never stored.
   PPZip.entries(arrayBuffer) -> [{ name, size, text(): Promise<string> }]  (stored and deflate entries; others skipped)
   Uses the central directory, so it works whatever the order of the local headers. Zip64 archives are not read. */
(function (g) {
  "use strict";
  var Z = {};
  var u16 = function (v, o) { return v.getUint16(o, true); }, u32 = function (v, o) { return v.getUint32(o, true); };
  Z.isZip = function (buf) { var v = new DataView(buf); return buf.byteLength > 22 && u32(v, 0) === 0x04034b50; };
  Z.entries = function (buf) {
    var v = new DataView(buf), n = buf.byteLength, eocd = -1;
    for (var i = n - 22; i >= Math.max(0, n - 65557); i--) if (u32(v, i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error("This is not a zip file the planner can read.");
    var count = u16(v, eocd + 10), off = u32(v, eocd + 16), out = [], dec = new TextDecoder("utf-8");
    for (var k = 0; k < count; k++) {
      if (u32(v, off) !== 0x02014b50) break;
      var method = u16(v, off + 10), csize = u32(v, off + 20), usize = u32(v, off + 24), nlen = u16(v, off + 28), xlen = u16(v, off + 30), clen = u16(v, off + 32), lho = u32(v, off + 42);
      var name = dec.decode(new Uint8Array(buf, off + 46, nlen));
      off += 46 + nlen + xlen + clen;
      if (/\/$/.test(name) || (method !== 0 && method !== 8)) continue;
      (function (name, method, csize, usize, lho) {
        out.push({ name: name, size: usize, text: function () {
          var start = lho + 30 + u16(v, lho + 26) + u16(v, lho + 28), data = new Uint8Array(buf, start, csize);
          if (method === 0) return Promise.resolve(dec.decode(data));
          if (typeof DecompressionStream === "undefined") return Promise.reject(new Error("This browser cannot unzip files; unzip it first and upload the JSON."));
          var ds = new DecompressionStream("deflate-raw");
          return new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer().then(function (b) { return dec.decode(b); });
        } });
      })(name, method, csize, usize, lho);
    }
    return out;
  };
  // every file of an upload (one or more Files; zips opened) as { name, text } — only names matching `want`
  Z.readAll = async function (files, want) {
    var out = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i], buf = await f.arrayBuffer();
      if (Z.isZip(buf)) { var es = Z.entries(buf); for (var j = 0; j < es.length; j++) if (!want || want.test(es[j].name)) out.push({ name: es[j].name, text: await es[j].text() }); }
      else if (!want || want.test(f.name)) out.push({ name: f.name, text: new TextDecoder("utf-8").decode(buf) });
    }
    return out;
  };
  g.PPZip = Z;
  if (typeof module !== "undefined" && module.exports) module.exports = Z;
})(typeof globalThis !== "undefined" ? globalThis : this);
