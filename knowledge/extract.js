/* Knowledge page: reads the text out of a file inside the browser, so nothing has to be sent
   anywhere to be understood. PDF (text layer, or OCR for scans), images (OCR), EPUB, DOCX, TXT/MD.
   The helper libraries are loaded from a CDN only when a file of that kind is first added. */
(function () {
  var X = window.PPKnowledgeExtract = {};
  var LIBS = {
    pdf: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
    pdfWorker: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js",
    zip: "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js",
    ocr: "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js"
  };
  var loading = {};
  function script(url) {
    if (!loading[url]) loading[url] = new Promise(function (ok, bad) { var el = document.createElement("script"); el.src = url; el.crossOrigin = "anonymous"; el.onload = ok; el.onerror = function () { delete loading[url]; bad(new Error("Could not load a helper needed to read this file. Check the connection and try again.")); }; document.head.appendChild(el); });
    return loading[url];
  }
  X.MAX_OCR_PAGES = 30;
  X.kind = function (file) {
    var n = String(file.name || "").toLowerCase(), t = String(file.type || "");
    if (/\.pdf$/.test(n) || t === "application/pdf") return "pdf";
    if (/\.(png|jpe?g|webp|bmp|gif)$/.test(n) || /^image\//.test(t)) return "image";
    if (/\.epub$/.test(n)) return "epub";
    if (/\.docx$/.test(n)) return "docx";
    if (/\.pptx$/.test(n)) return "pptx";
    if (/\.xlsx$/.test(n)) return "xlsx";
    if (/\.(txt|md|markdown|csv)$/.test(n) || /^text\//.test(t)) return "text";
    return "";
  };
  X.hash = async function (file) {
    var buf = await file.arrayBuffer(), d = await crypto.subtle.digest("SHA-256", buf);
    return Array.prototype.map.call(new Uint8Array(d), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
  };
  /* V2.9.8: text recognition (Tesseract, in this browser: the scan never leaves the device; only the engine and its
     language models are downloaded). German and English first; when that reads poorly, Arabic (with English) is
     tried too and the better reading is kept. Each page gets a confidence (0–100); a page under X.POOR_CONF, or with
     almost no letters, is marked as poorly read. One worker per language set is kept for the whole session. */
  X.POOR_CONF = 60; X.TRY_ARABIC_BELOW = 55; X.MAX_PIXELS = 12e6;
  var workers = {}, progressFn = null;
  function worker(langs) {
    if (!workers[langs]) workers[langs] = script(LIBS.ocr).then(function () {
      return window.Tesseract.createWorker(langs.split("+"), 1, { logger: function (m) { if (progressFn && m && m.status === "recognizing text") progressFn(m.progress); } });
    }).catch(function (e) { delete workers[langs]; throw e; });
    return workers[langs];
  }
  var letters = function (t) { return (String(t || "").match(/[A-Za-zÀ-ÿ\u0600-\u06FF0-9]/g) || []).length; };
  // very large pictures are scaled down first (the engine is slow on them and gains nothing past ~12 megapixels)
  async function fit(image) {
    if (!(image instanceof Blob) || !window.createImageBitmap) return image;
    var bm = await createImageBitmap(image), px = bm.width * bm.height;
    if (px <= X.MAX_PIXELS) { bm.close && bm.close(); return image; }
    var k = Math.sqrt(X.MAX_PIXELS / px), cv = document.createElement("canvas"); cv.width = Math.round(bm.width * k); cv.height = Math.round(bm.height * k);
    cv.getContext("2d").drawImage(bm, 0, 0, cv.width, cv.height); bm.close && bm.close(); return cv;
  }
  async function ocrRead(image, progress) {
    progressFn = progress ? function (f) { progress("Reading the scan", f); } : null;
    var img = await fit(image), w = await worker("deu+eng"), r = await w.recognize(img), d = (r && r.data) || {};
    var best = { text: d.text || "", conf: Math.round(d.confidence || 0), langs: "deu+eng" };
    if (best.conf < X.TRY_ARABIC_BELOW) {
      try { var wa = await worker("ara+eng"), ra = await wa.recognize(img), da = (ra && ra.data) || {}; if ((da.confidence || 0) > best.conf + 5 && letters(da.text) >= 10) best = { text: da.text || "", conf: Math.round(da.confidence || 0), langs: "ara+eng" }; }
      catch (e) { /* Arabic model not available: keep the first reading */ }
    }
    progressFn = null;
    best.text = best.text.trim(); best.chars = letters(best.text);
    best.poor = best.conf < X.POOR_CONF || best.chars < 25;
    return best;
  }
  async function ocr(image, progress) { return (await ocrRead(image, progress)).text; }
  X.ocrRead = ocrRead;
  // V2.9.8: a read that never finishes (a stuck engine worker) is given up; the workers are closed and made fresh
  X.resetOcr = function () { Object.keys(workers).forEach(function (k) { var w = workers[k]; delete workers[k]; Promise.resolve(w).then(function (x) { try { x.terminate(); } catch (e) { /* already gone */ } }, function () {}); }); };
  var strip = function (html) { var d = new DOMParser().parseFromString(html, "text/html"); [].forEach.call(d.querySelectorAll("script,style,nav"), function (e) { e.remove(); }); return (d.body ? d.body.textContent : "").replace(/[ \t]+/g, " ").replace(/\n\s*\n\s*\n+/g, "\n\n").trim(); };
  async function pdf(file, progress, noOcr, maxOcr) {
    await script(LIBS.pdf);
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = LIBS.pdfWorker;
    var doc = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise, pages = [], scanned = 0, usedOcr = false, skipped = 0, info = [], cap = maxOcr || X.MAX_OCR_PAGES;
    for (var p = 1; p <= doc.numPages; p++) {
      var page = await doc.getPage(p), tc = await page.getTextContent(), last = null, text = "";
      tc.items.forEach(function (it) { if (last != null && Math.abs(it.transform[5] - last) > 2) text += "\n"; else if (text && !/\s$/.test(text)) text += " "; text += it.str; last = it.transform[5]; });
      text = text.trim();
      if (text.replace(/\s/g, "").length < 20) {
        if (!noOcr && scanned < cap) {
          scanned++; usedOcr = true;
          var vp = page.getViewport({ scale: 2 }), cv = document.createElement("canvas"); cv.width = vp.width; cv.height = vp.height;
          await page.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
          var o = await ocrRead(cv, function (l, f) { if (progress) progress("Reading scanned page " + p + " of " + doc.numPages, f); });
          text = o.text; info.push({ page: p, conf: o.conf, chars: o.chars, langs: o.langs, poor: o.poor });
          cv.width = cv.height = 0;
        } else skipped++;
      }
      pages.push({ page: p, text: text });
      if (progress) progress("Reading page " + p + " of " + doc.numPages, p / doc.numPages);
    }
    return { pages: pages, pageCount: doc.numPages, ocr: usedOcr, ocrPages: info, ocrSkipped: skipped, note: skipped ? skipped + " scanned pages were not read (only the first " + cap + " scanned pages are)." : "" };
  }
  async function epub(file) {
    await script(LIBS.zip);
    var zip = await window.JSZip.loadAsync(await file.arrayBuffer()), cont = zip.file("META-INF/container.xml"), meta = {}, order = [];
    if (cont) {
      var opfPath = (/full-path="([^"]+)"/.exec(await cont.async("string")) || [])[1], opf = opfPath && zip.file(opfPath);
      if (opf) {
        var x = new DOMParser().parseFromString(await opf.async("string"), "application/xml"), base = opfPath.replace(/[^/]*$/, ""), man = {};
        var pick = function (tag) { var e = x.getElementsByTagName(tag)[0] || x.getElementsByTagNameNS("*", tag.replace(/^dc:/, ""))[0]; return e ? e.textContent.trim() : ""; };
        meta.title = pick("dc:title"); meta.author = pick("dc:creator"); meta.language = pick("dc:language").slice(0, 2);
        [].forEach.call(x.getElementsByTagName("item"), function (i) { man[i.getAttribute("id")] = i.getAttribute("href"); });
        [].forEach.call(x.getElementsByTagName("itemref"), function (i) { var h = man[i.getAttribute("idref")]; if (h) order.push(base + decodeURIComponent(h)); });
      }
    }
    if (!order.length) order = Object.keys(zip.files).filter(function (n) { return /\.x?html?$/i.test(n); }).sort();
    var pages = [];
    for (var i = 0; i < order.length; i++) { var f = zip.file(order[i]); if (!f) continue; var t = strip(await f.async("string")); if (t) pages.push({ page: pages.length + 1, text: t }); }
    return { pages: pages, pageCount: pages.length, meta: meta, pageWord: "section" };
  }
  async function docx(file) {
    await script(LIBS.zip);
    var zip = await window.JSZip.loadAsync(await file.arrayBuffer()), f = zip.file("word/document.xml");
    if (!f) throw new Error("This Word file has no readable text.");
    var x = new DOMParser().parseFromString(await f.async("string"), "application/xml"), paras = [];
    [].forEach.call(x.getElementsByTagNameNS("*", "p"), function (p) { var t = ""; [].forEach.call(p.getElementsByTagNameNS("*", "t"), function (n) { t += n.textContent; }); if (t.trim()) paras.push(t.trim()); });
    return { pages: [{ page: 1, text: paras.join("\n") }], pageCount: 1 };
  }
  // -> { kind, pages:[{page,text}], pageCount, ocr, note, meta }
  // PowerPoint without conversion: the text of each slide, numbered like the slides.
  async function pptx(file) {
    await script(LIBS.zip);
    var zip = await window.JSZip.loadAsync(await file.arrayBuffer()), names = Object.keys(zip.files).filter(function (k) { return /^ppt\/slides\/slide\d+\.xml$/.test(k); });
    names.sort(function (a, b) { return +a.match(/(\d+)\.xml$/)[1] - +b.match(/(\d+)\.xml$/)[1]; });
    var pages = [];
    for (var i = 0; i < names.length; i++) { var xml = await zip.file(names[i]).async("string"), t = (xml.match(/<a:t>[^<]*<\/a:t>/g) || []).map(function (x) { return x.replace(/<\/?a:t>/g, ""); }).join(" "); pages.push({ page: i + 1, text: new DOMParser().parseFromString("<b>" + t + "</b>", "text/html").body.textContent.trim() }); }
    return { pages: pages, pageCount: names.length };
  }
  // Excel: only the sheet names and the first row of each sheet (the headers), never the cell data.
  async function xlsx(file) {
    await script(LIBS.zip);
    var zip = await window.JSZip.loadAsync(await file.arrayBuffer()), wb = zip.file("xl/workbook.xml"), ss = zip.file("xl/sharedStrings.xml");
    var dec = function (x) { return new DOMParser().parseFromString("<b>" + x + "</b>", "text/html").body.textContent; };
    var shared = ss ? ((await ss.async("string")).match(/<si>[\s\S]*?<\/si>/g) || []).map(function (si) { return dec((si.match(/<t[^>]*>[^<]*<\/t>/g) || []).map(function (t) { return t.replace(/<[^>]+>/g, ""); }).join("")); }) : [];
    var sheets = wb ? ((await wb.async("string")).match(/<sheet [^>]*name="[^"]*"/g) || []).map(function (m) { return dec(m.match(/name="([^"]*)"/)[1]); }) : [];
    var pages = [];
    for (var i = 0; i < sheets.length; i++) {
      var f = zip.file("xl/worksheets/sheet" + (i + 1) + ".xml"), head = [];
      if (f) { var xml = await f.async("string"), row = xml.match(/<row [^>]*>[\s\S]*?<\/row>/); if (row) (row[0].match(/<c [^>]*>[\s\S]*?<\/c>/g) || []).forEach(function (c) { var v = (c.match(/<v>([^<]*)<\/v>/) || [])[1], is = (c.match(/<t[^>]*>([^<]*)<\/t>/) || [])[1]; if (/t="s"/.test(c) && v != null) head.push(shared[+v] || ""); else if (is != null) head.push(dec(is)); else if (v != null) head.push(v); }); }
      pages.push({ page: i + 1, text: "Sheet: " + sheets[i] + (head.length ? "\nColumns: " + head.filter(Boolean).join(", ") : "") });
    }
    return { pages: pages, pageCount: sheets.length };
  }
  X.read = async function (file, progress, opts) {
    var kind = X.kind(file), out, noOcr = !!(opts && opts.ocr === false), maxOcr = opts && opts.maxOcrPages;
    if (!kind) throw new Error("This kind of file is not supported yet. Use PDF, an image, EPUB, DOCX, PPTX, XLSX, TXT or MD.");
    if (kind === "image" && noOcr) throw new Error("Reading images is switched off for this source.");
    if (kind === "pdf") out = await pdf(file, progress, noOcr, maxOcr);
    else if (kind === "pptx") out = await pptx(file);
    else if (kind === "xlsx") out = await xlsx(file);
    else if (kind === "image") { var oi = await ocrRead(file, progress); out = { pages: [{ page: 1, text: oi.text }], pageCount: 1, ocr: true, ocrPages: [{ page: 1, conf: oi.conf, chars: oi.chars, langs: oi.langs, poor: oi.poor }] }; }
    else if (kind === "epub") out = await epub(file);
    else if (kind === "docx") out = await docx(file);
    else out = { pages: [{ page: 1, text: await file.text() }], pageCount: 1 };
    out.kind = kind; out.text = out.pages.map(function (p) { return p.text; }).join("\n\n"); out.meta = out.meta || {};
    if (out.ocrPages && out.ocrPages.length) out.ocrInfo = X.ocrSummary(out.ocrPages, out.ocrSkipped || 0);
    return out;
  };
  /* V2.9.8: what is kept on the item (meta.ocr): engine, when, per page confidence, the poorly read pages */
  X.ocrSummary = function (pages, skipped) {
    var conf = pages.map(function (p) { return p.conf; }), avg = conf.length ? Math.round(conf.reduce(function (a, b) { return a + b; }, 0) / conf.length) : null;
    return { engine: "tesseract.js 5 (in the browser)", at: new Date().toISOString(), avg: avg, langs: Array.from(new Set(pages.map(function (p) { return p.langs; }))),
      pages: pages.map(function (p) { return { page: p.page, conf: p.conf, chars: p.chars, langs: p.langs }; }),
      poor: pages.filter(function (p) { return p.poor; }).map(function (p) { return p.page; }), skipped: skipped || 0 };
  };
  /* V2.9.8: suggestions for a newly read letter: a name (date, sender, subject), a pillar, and a task with a due date when
     the letter names one. Only suggestions: nothing is created. German and English wording. */
  var MONTHS = { januar: 1, jan: 1, january: 1, februar: 2, feb: 2, february: 2, "märz": 3, maerz: 3, mar: 3, march: 3, april: 4, apr: 4, mai: 5, may: 5, juni: 6, jun: 6, june: 6, juli: 7, jul: 7, july: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9, oktober: 10, okt: 10, october: 10, oct: 10, november: 11, nov: 11, dezember: 12, dez: 12, december: 12, dec: 12 };
  var iso = function (y, m, d) { y = +y; if (y < 100) y += 2000; if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1990 && y <= 2100)) return null; return y + "-" + ("0" + m).slice(-2) + "-" + ("0" + d).slice(-2); };
  function dates(t) {
    var out = [], m, re1 = /\b(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{2,4})\b/g, re2 = /\b(\d{1,2})\.?\s+([A-Za-zä]{3,9})\.?\s+(\d{4})\b/g, re3 = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
    while ((m = re1.exec(t))) { var a = iso(m[3], +m[2], +m[1]); if (a) out.push({ at: m.index, d: a }); }
    while ((m = re2.exec(t))) { var mo = MONTHS[m[2].toLowerCase()]; var b = mo && iso(m[3], mo, +m[1]); if (b) out.push({ at: m.index, d: b }); }
    while ((m = re3.exec(t))) { var c = iso(m[1], +m[2], +m[3]); if (c) out.push({ at: m.index, d: c }); }
    return out.sort(function (x, y) { return x.at - y.at; });
  }
  var PILLAR_WORDS = [["money", /\b(bank|sparkasse|konto|kredit|darlehen|rechnung|zahlung|überweisung|mahnung|lastschrift|invoice|payment|steuer\w*|finanzamt|versicherung|beitrag)/i],
    ["health", /\b(arzt|ärztin|praxis|klinik|krankenhaus|krankenkasse|befund|termin.*(arzt|praxis)|rezept|aok|tk\b|barmer|doctor|clinic|hospital)/i],
    ["work", /\b(arbeitgeber|gehalt|lohnabrechnung|arbeitsvertrag|kündigung des arbeits|employer|salary|payslip)/i],
    ["admin", /\b(miet\w*|vermieter|hausverwaltung|vertrag|amt\b|bürgeramt|ausländerbehörde|rundfunk|beitragsservice|behörde|antrag|bescheid|kündigung|landlord|contract)/i]];
  X.suggest = function (text, fileName) {
    var t = String(text || ""); if (letters(t) < 40) return null;
    var lines = t.split(/\n+/).map(function (l) { return l.replace(/\s+/g, " ").trim(); }).filter(function (l) { return l.length >= 3; });
    var subj = null; lines.some(function (l) { var m = /^(betreff|betr\.|subject|re|ihr zeichen)\s*[:.]?\s*(.{4,90})$/i.exec(l); if (m && !/^ihr zeichen/i.test(m[1])) { subj = m[2]; return true; } return false; });
    if (!subj) subj = lines.filter(function (l) { return /^(ihre|your|mahnung|rechnung|bescheid|kündigung|vertrag|bestätigung|erinnerung|invoice|reminder|notice)/i.test(l) && l.length < 90; })[0] || null;
    var sender = lines.slice(0, 12).filter(function (l) { return /\b(gmbh|ag|kg|e\.v\.|bank|sparkasse|versicherung|amt|behörde|verwaltung|kasse|service|ltd|inc|praxis|klinik)\b/i.test(l) && l.length < 70; })[0] || null;
    if (sender) sender = sender.replace(/\s*[·|,]\s*.*$/, "").slice(0, 60);
    var ds = dates(t), letterDate = ds.length ? ds[0].d : null;
    var due = null, dm = /(bis (zum|spätestens)?|spätestens (am|bis)?|frist|fällig|zahlbar bis|due (by|on|date)|deadline|until)\s*:?\s*(\d{1,2}\.\s?\d{1,2}\.\s?\d{2,4}|\d{1,2}\.?\s+[A-Za-zä]{3,9}\.?\s+\d{4}|\d{4}-\d{2}-\d{2})/i.exec(t);
    if (dm) { var dd = dates(dm[dm.length - 1]); if (dd.length) due = dd[0].d; }
    var pillar = null; for (var i = 0; i < PILLAR_WORDS.length; i++) if (PILLAR_WORDS[i][1].test(t)) { pillar = PILLAR_WORDS[i][0]; break; }
    var name = [letterDate, sender, subj].filter(Boolean).join(" · ").slice(0, 120) || null;
    var task = due ? { title: "Answer " + (sender || "the letter") + (subj ? ": " + subj : ""), due: due } : null;
    if (task) task.title = task.title.slice(0, 120);
    return name || pillar || task ? { name: name, date: letterDate, sender: sender, subject: subj, pillar: pillar, task: task } : null;
  };
})();
