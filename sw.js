const CACHE_NAME = "quake-watch-v10";
const APP_SHELL = [
    "./",
    "./index.html",
    "./css/style.css",
    "./js/utils.js",
    "./js/api.js",
    "./js/map.js",
    "./js/shelters.js",
    "./js/notifications.js",
    "./js/ui.js",
    "./js/app.js",
    "./assets/quake-mark.svg",
    "./assets/quake-mark-180.png",
    "./assets/quake-mark-192.png",
    "./assets/quake-mark-512.png",
    "./manifest.webmanifest"
];

self.addEventListener("install", event => {
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL))
    );
    self.skipWaiting();
});

self.addEventListener("activate", event => {
    event.waitUntil(
        caches.keys().then(keys =>
            Promise.all(
                keys
                    .filter(key => key !== CACHE_NAME)
                    .map(key => caches.delete(key))
            )
        )
    );
    self.clients.claim();
});

self.addEventListener("fetch", event => {
    if (event.request.method !== "GET") return;

    const requestUrl = new URL(event.request.url);

    if (requestUrl.origin === self.location.origin) {
        if (event.request.mode === "navigate") {
            event.respondWith(
                fetch(event.request).catch(() => caches.match("./index.html"))
            );
            return;
        }

        event.respondWith(
            caches.match(event.request).then(cached =>
                cached || fetch(event.request)
            )
        );
    }
});
