// App-shell service worker for the planner PWA. Scope is deliberately narrow: this only caches the
// static shell (index.html, manifest, icons) so the app installs, loads instantly, and opens even
// offline â€” it does NOT intercept Supabase API calls, Google Fonts, or the Supabase/Google CDN
// scripts, since caching those would risk serving stale auth/data logic or breaking third-party
// requests this app doesn't control the caching semantics of. Real data still needs a network
// connection; this just gets the UI itself on screen fast and offline-tolerant.
// Bump BUILD on every release (the old caches are dropped on activate). Code files go network-first anyway, so a new
// deploy shows on a normal reload even if this is forgotten; the bump only clears out old copies.
var BUILD = "2026-12-10-v2.9.10";
var CACHE_NAME = "planner-shell-v7-" + BUILD;
var SHELL_FILES = ["./index.html", "./manifest.json", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/apple-touch-icon.png"];

// V2.9.1: first open. Network-first still, but when the network has not answered within a moment and a cached copy
// exists, the cached copy is shown and the network answer only refreshes the cache (the next open has it). On a good
// connection nothing changes; on a slow one the page no longer waits seconds for a file it already has.
var SHELL_WAIT_MS = 1200, CODE_WAIT_MS = 900;
function netOrCache(req, opts, key, waitMs){
  var net = fetch(req, opts).then(function(res){
    if(res && res.ok){ var copy = res.clone(); caches.open(CACHE_NAME).then(function(cache){ cache.put(key, copy); }); }
    return res;
  });
  var late = new Promise(function(resolve){
    setTimeout(function(){ caches.match(key).then(function(c){ if(c) resolve(c); }); }, waitMs);
  });
  return Promise.race([net.catch(function(){ return caches.match(key); }), late]).then(function(r){ return r || net; });
}
// The app's own folder (GitHub Pages serves it under /personal-planner/, the dev server at /).
function scopePath(){ try{ return new URL(self.registration.scope).pathname; }catch(e){ return "/"; } }

self.addEventListener("install", function(event){
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache){ return cache.addAll(SHELL_FILES); })
  );
});

self.addEventListener("activate", function(event){
  event.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.filter(function(k){ return k !== CACHE_NAME; }).map(function(k){ return caches.delete(k); }));
    }).then(function(){ return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function(event){
  var req = event.request;
  if(req.method !== "GET") return;
  var url = new URL(req.url);
  if(url.origin !== self.location.origin) return; // let cross-origin requests (Supabase, fonts, CDN scripts) pass through untouched

  // Dynamic, server-computed endpoints (currently just the Integrations page's local directory
  // listing) must never be cached â€” a cache-first strategy here would permanently freeze whatever
  // response happened to come back the very first time (e.g. a 404 from before this endpoint or a
  // project folder existed), even after the underlying data changes. "/__" is reserved for this kind
  // of internal, always-fresh endpoint; let it go straight to the network uncached, same as
  // cross-origin requests above.
  if(url.pathname.indexOf("/__") === 0) return;

  // Local project files (goal daily-report panel, Integrations page) live under _Memory/_projects/
  // and get written to on their own schedule by an external routine â€” a cache-first strategy would
  // permanently freeze the first response for any given date/file (almost always a 404, checked
  // before that day's file existed) and never notice it show up later. Same reasoning as the "/__"
  // bypass above; always hit the network for anything under _Memory/.
  if(url.pathname.indexOf("/_Memory/") === 0) return;

  // Navigations (loading the app itself) go network-first so a deployed update is picked up
  // immediately when online, falling back to the cached shell when offline. This must only apply to
  // the actual app shell (path "/" or "/index.html") â€” NOT to every navigation-mode request. Typing
  // any other URL directly into the address bar (e.g. the Integrations listing endpoint, or a report
  // file under _Memory/) is also "mode: navigate", and previously got wrongly treated as a request
  // for the shell: its response got cached under the "./index.html" key (corrupting the shell cache
  // with unrelated content) and, on any failure, fell back to a possibly very stale cached shell
  // instead of just failing normally. Bypass the shell logic entirely for anything else.
  if(req.mode === "navigate"){
    var base = scopePath();
    if(url.pathname === base || url.pathname === base + "index.html" || url.pathname === "/" || url.pathname === "/index.html"){
      // "no-store" here, not just this handler's own network-first intent: GitHub Pages serves
      // index.html with Cache-Control: max-age=600, so a plain fetch(req) can silently return the
      // browser's own HTTP-cached (stale) response for up to 10 minutes after a deploy â€” the app
      // never touches the network at all, and a just-shipped feature looks "missing" until that
      // window expires. Forcing no-store makes every load actually hit the network, matching what
      // "network-first" is supposed to mean.
      event.respondWith(netOrCache(req, { cache: "no-store" }, "./index.html", SHELL_WAIT_MS));
      return;
    }
    event.respondWith(fetch(req, { cache: "no-store" }));
    return;
  }

  // App code (scripts, stylesheets, data and page fragments): network-first, revalidated with the server ("no-cache"
  // sends If-None-Match, so an unchanged file is a cheap 304), falling back to the cached copy only when offline.
  // Before this, code was cache-first: a file whose URL did not change (no ?v bump) stayed old until a hard refresh.
  if(/\.(js|mjs|css|json|html|svg|md)$/i.test(url.pathname) || url.search){
    event.respondWith(netOrCache(req, { cache: "no-cache" }, req, CODE_WAIT_MS));
    return;
  }

  // Everything else same-origin (icons, images, fonts): cache-first, filling the cache on first fetch.
  event.respondWith(
    caches.match(req).then(function(cached){
      if(cached) return cached;
      return fetch(req).then(function(res){
        var copy = res.clone();
        caches.open(CACHE_NAME).then(function(cache){ cache.put(req, copy); });
        return res;
      });
    })
  );
});

// Reminders: show a notification when the server pushes one, and bring the app forward when it is tapped.
self.addEventListener("push", function(event){
  var d = {};
  try{ d = event.data ? event.data.json() : {}; }catch(e){ d = { title: "Planner", body: event.data ? event.data.text() : "" }; }
  event.waitUntil(self.registration.showNotification(d.title || "Planner", {
    body: d.body || "", tag: d.tag || undefined, icon: "./icons/icon-192.png", badge: "./icons/icon-192.png", data: { url: d.url || "./index.html" }
  }));
});
self.addEventListener("notificationclick", function(event){
  event.notification.close();
  var url = (event.notification.data && event.notification.data.url) || "./index.html";
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function(list){
    for(var i = 0; i < list.length; i++){ if("focus" in list[i]) return list[i].focus(); }
    return self.clients.openWindow(url);
  }));
});
