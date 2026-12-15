// Keeps a copy of the site so it opens without a connection (e.g. on a phone next to
// the game). Network first: online, every request goes to the server as usual and the
// answer is saved; offline, the saved copy is used. So the site is never older than
// the last visit online.
//
// It sits next to index.html because a service worker only covers its own folder.
// Deploy stamps VERSION with the commit (.github/stamp-version.sh), so the files below
// get the same ?v= addresses the page asks for, and each release starts a fresh cache.

const VERSION = "dev";
const CACHE = "enchantment-calculator-" + VERSION;

// Loaded up front, so the site works offline after one visit.
const FILES = [
    "css/Style.css", "js/Logic.js", "js/Text.js", "js/Calculator.js", "js/Engine.js",
    "js/App.js", "js/Store.js", "js/Dom.js", "js/Motion.js", "js/Wanted.js", "js/Books.js", "js/Ranking.js", "js/Options.js",
    "js/Results.js", "js/Calc.js", "js/Link.js", "js/Tips.js", "js/Tour.js", "js/Graph.js", "js/Languages.js", "js/Feedback.js",
    "json/metadata.json", "json/text/en_us.json"
].map(file => (VERSION === "dev" ? file : file + "?v=" + VERSION));
// Files the page may load but a first visit doesn't need: not precached (they cost every visitor about 125 KB); the fetch handler below
// saves each one the first time it is used, so it works offline from then on.
const LATER = ["json/text/es_es.json", "json/mods/fancy_enchantments.json", "json/mods/spellbound.json", "json/mods/infinity_hoe.json"];
const PAGES = ["./", "index.html", "manifest.webmanifest", "font/minecraft.woff"];
// Every item picture (about 36 KB in all): the first visit's page isn't controlled by the worker yet, so the item grid's pictures it
// showed were never saved, and the first screen opened offline with none. (A test keeps this list equal to img/*.svg.)
const IMAGES = [
    "img/anvil.svg", "img/book.svg", "img/bow.svg", "img/brush.svg", "img/carrot_on_a_stick.svg", "img/carved_pumpkin.svg",
    "img/compass.svg", "img/crossbow.svg", "img/diamond_axe.svg", "img/diamond_boots.svg", "img/diamond_chestplate.svg", "img/diamond_helmet.svg",
    "img/diamond_hoe.svg", "img/diamond_leggings.svg", "img/diamond_pickaxe.svg", "img/diamond_shovel.svg", "img/diamond_sword.svg", "img/elytra.svg", "img/missing.svg",
    "img/enchanting_table.svg", "img/experience_orb.svg", "img/fishing_rod.svg", "img/flint_and_steel.svg", "img/mace.svg", "img/name_tag.svg",
    "img/netherite_axe.svg", "img/netherite_boots.svg", "img/netherite_chestplate.svg", "img/netherite_helmet.svg", "img/netherite_hoe.svg", "img/netherite_leggings.svg",
    "img/netherite_pickaxe.svg", "img/netherite_shovel.svg", "img/netherite_sword.svg", "img/rank_levels.svg", "img/rank_max_step.svg", "img/recovery_compass.svg",
    "img/shears.svg", "img/shield.svg", "img/spear.svg", "img/trident.svg", "img/turtle_helmet.svg", "img/warped_fungus_on_a_stick.svg"
];

// (Each asked for past the browser's own cache: a page or list kept there from the last release would point at files this cache doesn't hold.)
self.addEventListener("install", event => {
    const fresh = [...PAGES, ...FILES, ...IMAGES].map(url => new Request(url, { cache: "no-cache" }));
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(fresh)).then(() => self.skipWaiting()));
});

// Older releases' copies are no longer needed.
self.addEventListener("activate", event => {
    event.waitUntil(caches.keys()
        .then(names => Promise.all(names.filter(name => name.startsWith("enchantment-calculator-") && name !== CACHE).map(name => caches.delete(name))))
        .then(() => self.clients.claim()));
});

self.addEventListener("fetch", event => {
    const request = event.request;
    if (request.method !== "GET" || new URL(request.url).origin !== location.origin) return;
    // "no-cache": always check with the server (an unchanged file is a short "not
    // modified" reply), so the browser's own cache cannot hand back an old copy.
    // A page request can't be copied with options, so it is rebuilt from its address.
    // A released file's address carries its version (?v=<commit>, stamp-version.sh), so a cached copy can't be stale: it is answered
    // from the cache at once, with no round trip; the network only when it isn't saved yet. (Not in development, where nothing is versioned.)
    if (VERSION !== "dev" && new URL(request.url).searchParams.get("v") === VERSION) {
        event.respondWith(caches.open(CACHE).then(cache => cache.match(request).then(saved => saved || fetch(request).then(response => {
            if (response.ok) event.waitUntil(cache.put(request, response.clone()));
            return response;
        }))));
        return;
    }
    const fresh = request.mode === "navigate"
        ? new Request(request.url, { cache: "no-cache", credentials: "same-origin" })
        : new Request(request, { cache: "no-cache" });
    event.respondWith(fetch(fresh)
        .then(response => {
            if (response.ok) {
                const copy = response.clone();
                event.waitUntil(caches.open(CACHE).then(cache => cache.put(request, copy)));
            }
            return response;
        })
        .catch(async () => {
            const cache = await caches.open(CACHE);
            // The page itself may be asked for with a query (a share link opens with one).
            const saved = await cache.match(request) ||
                (request.mode === "navigate" ? await cache.match("./") : await cache.match(request, { ignoreSearch: true }));
            return saved || Response.error();
        }));
});
