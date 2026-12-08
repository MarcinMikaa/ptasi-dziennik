// =========================================================
//  ▼▼▼ NIE USUWAJ – symulacja sieci dla panelu testów ▼▼▼
//  Panel może „wyłączyć sieć” albo ją spowolnić. Działa to na
//  każde wywołanie fetch() w tym pliku, więc testuje TWOJE strategie.
// =========================================================
let symulacja = { offline: false, opoznienieMs: 0 };
const prawdziwyFetch = self.fetch.bind(self);
self.fetch = async (...argumenty) => {
  if (symulacja.offline) throw new TypeError('Symulowany brak sieci (panel testów)');
  if (symulacja.opoznienieMs) await new Promise((r) => setTimeout(r, symulacja.opoznienieMs));
  return prawdziwyFetch(...argumenty);
};
const prawdziweRespondWith = FetchEvent.prototype.respondWith;
FetchEvent.prototype.respondWith = function (odpowiedz) {
  this.__obsluzone = true;
  return prawdziweRespondWith.call(this, odpowiedz);
};
self.addEventListener('message', (event) => {
  if (event.data?.typ === 'symulacja') {
    symulacja = { offline: Boolean(event.data.offline), opoznienieMs: Number(event.data.opoznienieMs) || 0 };
    event.ports[0]?.postMessage('ok');
  }
});
// ▲▲▲ koniec bloku NIE USUWAJ ▲▲▲


// BONUS: kolejkaDB dostępna w Service Workerze (Background Sync)
importScripts('./js/db.js');

// TODO 1 (poziom 1–2): stałe, czyli wersja, nazwy cache z wersją i lista app shell
const WERSJA = 'v3';
const CACHE_STATYCZNY = `ptasi-statyczny-${WERSJA}`;
const CACHE_DANE = `ptasi-dane-${WERSJA}`;
const CACHE_OBRAZY = `ptasi-obrazy-${WERSJA}`;
const AKTUALNE_CACHE = [CACHE_STATYCZNY, CACHE_DANE, CACHE_OBRAZY];

const LIMIT_OBRAZKOW = 10;
const LIMIT_CZASU_MS = 3000;

const APP_SHELL = [
  './',
  './index.html',
  './offline.html',
  './css/style.css',
  './js/app.js',
  './js/db.js',
  './js/panel-testow.js',
  './data/gatunki.json',
  './img/zastepczy.svg',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

// TODO 2 (poziom 1): install, zapis app shell w cache
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_STATYCZNY)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

// TODO 3 (poziom 2): activate, usuwanie cache poprzednich wersji
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const nazwa of await caches.keys()) {
      if (!AKTUALNE_CACHE.includes(nazwa)) await caches.delete(nazwa);
    }
    await self.clients.claim();
  })());
});

// TODO 4: fetch, router strategii (API, obrazki, strony, pozostałe pliki)
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api/')) {
    event.respondWith(networkFirstZLimitem(request));
  } else if (request.destination === 'image') {
    event.respondWith(obrazekCacheFirst(request));
  } else if (request.mode === 'navigate') {
    event.respondWith(nawigacja(request));
  } else {
    event.respondWith(cacheFirst(request));
  }
});

// TODO 4 (poziom 1): strony, czyli app shell z cache (ignoreSearch), potem sieć, na końcu offline.html
async function nawigacja(request) {
  const zCache = await caches.match(request, { ignoreSearch: true });
  if (zCache) return zCache;
  try {
    return await fetch(request);
  } catch {
    return (await caches.match('./offline.html')) || Response.error();
  }
}

// TODO 4 (poziom 1): pozostałe pliki (CSS, JS, JSON), cache first
async function cacheFirst(request) {
  const zCache = await caches.match(request);
  if (zCache) return zCache;
  const zSieci = await fetch(request);
  if (zSieci.ok) {
    const cache = await caches.open(CACHE_STATYCZNY);
    await cache.put(request, zSieci.clone());
  }
  return zSieci;
}

// TODO 4 i 5 (poziom 2): obrazki, cache first z limitem 10 wpisów i obrazkiem zastępczym
async function obrazekCacheFirst(request) {
  const zCache = await caches.match(request);
  if (zCache) return zCache;
  try {
    const zSieci = await fetch(request);
    if (!zSieci.ok) return obrazekZastepczy();
    const cache = await caches.open(CACHE_OBRAZY);
    await cache.put(request, zSieci.clone());
    await przytnijCache(CACHE_OBRAZY, LIMIT_OBRAZKOW);
    return zSieci;
  } catch {
    return obrazekZastepczy();
  }
}

async function obrazekZastepczy() {
  return (await caches.match('./img/zastepczy.svg')) || Response.error();
}

// TODO 5 (poziom 2): przycinanie cache, najstarsze wpisy ponad limit są usuwane
async function przytnijCache(nazwa, max) {
  const cache = await caches.open(nazwa);
  const klucze = await cache.keys();
  const nadmiar = klucze.length - max;
  for (let i = 0; i < nadmiar; i++) {
    await cache.delete(klucze[i]);
  }
}

// TODO 6 (poziom 3): dane z API, network first z limitem czasu 3 s
async function networkFirstZLimitem(request) {
  const cache = await caches.open(CACHE_DANE);
  const zSieci = fetch(request).then(async (res) => {
    if (res.ok) await cache.put(request, res.clone());
    return res;
  });
  zSieci.catch(() => {});

  let odpowiedz = null;
  try {
    odpowiedz = await Promise.race([zSieci, limitCzasu(LIMIT_CZASU_MS)]);
    if (odpowiedz.ok) return odpowiedz;
  } catch {
    odpowiedz = null;
  }

  const kopia = await cache.match(request);
  if (kopia) return oznaczJakoKopie(kopia);
  return odpowiedz ?? zSieci.catch(() => pustaLista());
}

function limitCzasu(ms) {
  return new Promise((_, odrzuc) => setTimeout(() => odrzuc(new Error('Przekroczono limit czasu')), ms));
}

function oznaczJakoKopie(kopia) {
  const naglowki = new Headers(kopia.headers);
  naglowki.set('X-Z-Cache', '1');
  return new Response(kopia.body, { status: kopia.status, statusText: kopia.statusText, headers: naglowki });
}

function pustaLista() {
  return new Response('[]', { headers: { 'Content-Type': 'application/json', 'X-Z-Cache': '1' } });
}

// BONUS: Background Sync, wysyłka kolejki w tle po powrocie sieci
self.addEventListener('sync', (event) => {
  if (event.tag === 'wyslij-kolejke') {
    event.waitUntil(wyslijKolejkeZSW());
  }
});

async function wyslijKolejkeZSW() {
  for (const obserwacja of await kolejkaDB.wszystkie()) {
    const res = await fetch('./api/obserwacje', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(obserwacja),
    });
    if (!res.ok) throw new Error(`Serwer odpowiedział ${res.status}`);
    await kolejkaDB.usun(obserwacja.id);
  }
  const okna = await self.clients.matchAll({ type: 'window' });
  okna.forEach((okno) => okno.postMessage({ typ: 'kolejka-wyslana' }));
}

// =========================================================
//  ▼▼▼ NIE USUWAJ – musi zostać NA KOŃCU pliku ▼▼▼
//  Żądania, których nie obsłużył Twój kod, w trybie symulacji
//  offline kończą się błędem sieci – tak jak naprawdę bez internetu.
// =========================================================
self.addEventListener('fetch', (event) => {
  if (symulacja.offline && !event.__obsluzone && new URL(event.request.url).origin === self.location.origin) {
    event.respondWith(Response.error());
  }
});
// ▲▲▲ koniec bloku NIE USUWAJ ▲▲▲
