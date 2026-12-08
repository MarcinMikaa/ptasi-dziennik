// =========================================================
//  app.js – Ptasi Dziennik
//
//  kolejkaDB.dodaj(obiekt)  – dodaje obserwację (obiekt musi mieć pole id)
//  kolejkaDB.wszystkie()    – zwraca tablicę obserwacji w kolejce
//  kolejkaDB.usun(id)       – usuwa obserwację z kolejki
// =========================================================

const $ = (sel) => document.querySelector(sel);
let gatunkiPoId = {};
let wysylanieTrwa = false;

// ---------- 1. Service Worker ----------
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js')
    .catch((err) => console.error('[app] Błąd rejestracji SW:', err));

  // BONUS: odświeżenie listy, gdy kolejkę wysłał Background Sync
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.typ === 'kolejka-wyslana') wczytajObserwacje();
  });
}

// ---------- 2. Status sieci ----------
function pokazStatus() {
  const el = $('#status-sieci');
  el.textContent = navigator.onLine ? 'online' : 'offline';
  el.className = `znaczek ${navigator.onLine ? 'online' : 'offline'}`;
}
window.addEventListener('online', pokazStatus);
window.addEventListener('offline', pokazStatus);
pokazStatus();

// TODO 9 (poziom 4): gdy sieć wróci, wyślij kolejkę
window.addEventListener('online', wyslijKolejke);

function komunikat(tekst, typ = '') {
  const el = $('#komunikat');
  el.textContent = tekst;
  el.className = `komunikat ${typ}`;
}

// ---------- 3. Gatunki (atlas + lista wyboru) ----------
async function wczytajGatunki() {
  const res = await fetch('data/gatunki.json');
  const gatunki = await res.json();
  gatunkiPoId = Object.fromEntries(gatunki.map((g) => [g.id, g]));

  $('#gatunek').innerHTML = gatunki
    .map((g) => `<option value="${g.id}">${g.nazwa}</option>`).join('');

  const atlas = $('#gatunki');
  atlas.innerHTML = '';
  for (const g of gatunki) {
    const fig = document.createElement('figure');
    fig.innerHTML = `<img src="${g.obrazek}" alt="" loading="lazy"><figcaption></figcaption>`;
    fig.querySelector('figcaption').innerHTML = `${g.nazwa}<i>${g.lacina}</i>`;
    atlas.append(fig);
  }
}

// ---------- 4. Obserwacje ----------
async function wczytajObserwacje() {
  let zSerwera = [];
  try {
    const res = await fetch('api/obserwacje');
    if (!res.ok) throw new Error(`Serwer odpowiedział ${res.status}`);
    const dane = await res.json();
    zSerwera = Array.isArray(dane) ? dane : [];
    $('#ostatnia-aktualizacja').textContent = res.headers.get('X-Z-Cache')
      ? 'Brak połączenia – pokazuję ostatnio zapisane dane.'
      : `Zaktualizowano: ${new Date().toLocaleTimeString('pl-PL')}`;
  } catch {
    $('#ostatnia-aktualizacja').textContent = 'Nie udało się pobrać obserwacji.';
  }

  // TODO 8 (poziom 4): obserwacje oczekujące z kolejki
  let oczekujace = [];
  try {
    oczekujace = await kolejkaDB.wszystkie();
  } catch (err) {
    console.error('[app] Nie udało się odczytać kolejki:', err);
  }

  rysujObserwacje(zSerwera, oczekujace);
  pokazPamiec();
}

// Rysuje listę: najpierw oczekujące (data-status="oczekuje"), potem te z serwera
function rysujObserwacje(zSerwera, oczekujace) {
  const lista = $('#lista-obserwacji');
  lista.innerHTML = '';
  const idSerwera = new Set(zSerwera.map((o) => o.id));
  const wszystkie = [
    ...oczekujace.filter((o) => !idSerwera.has(o.id)).map((o) => ({ ...o, oczekuje: true })),
    ...zSerwera,
  ];
  for (const o of wszystkie) {
    const g = gatunkiPoId[o.gatunek];
    const li = document.createElement('li');
    li.dataset.status = o.oczekuje ? 'oczekuje' : 'wyslana';
    li.innerHTML = `<img src="${g ? g.obrazek : 'img/zastepczy.svg'}" alt="">
      <div><strong></strong><div class="szczegoly"></div></div>
      ${o.oczekuje ? '<span class="stan">oczekuje na wysłanie</span>' : ''}`;
    li.querySelector('strong').textContent = `${g ? g.nazwa : o.gatunek} × ${o.liczba}`;
    li.querySelector('.szczegoly').textContent =
      `${o.miejsce} · ${new Date(o.data).toLocaleString('pl-PL')}`;
    lista.append(li);
  }
  // BONUS: licznik oczekujących
  $('#licznik-kolejki').textContent = oczekujace.length ? `Do wysłania: ${oczekujace.length}` : '';
}

// ---------- 5. Zapis obserwacji ----------
$('#formularz').addEventListener('submit', async (e) => {
  e.preventDefault();
  const obserwacja = {
    // TODO 10 (poziom 4): stałe id nadane przy tworzeniu, chroni przed duplikatami
    id: crypto.randomUUID(),
    gatunek: $('#gatunek').value,
    liczba: Number($('#liczba').value),
    miejsce: $('#miejsce').value.trim(),
    data: new Date().toISOString(),
  };
  const przycisk = e.submitter || $('#formularz button');
  przycisk.disabled = true;
  try {
    await wyslij(obserwacja);
    komunikat('Zapisano obserwację.', 'ok');
  } catch {
    // TODO 7 (poziom 4): zamiast porzucać obserwację, dodaj ją do kolejki
    try {
      await kolejkaDB.dodaj(obserwacja);
      komunikat('Brak połączenia. Obserwacja czeka w kolejce i wyśle się sama, gdy wróci sieć.');
      await zaplanujSynchronizacje();
    } catch (err) {
      console.error('[app] Nie udało się dodać do kolejki:', err);
      komunikat('Nie udało się zapisać obserwacji ani dodać jej do kolejki.', 'blad');
    }
  } finally {
    przycisk.disabled = false;
  }
  $('#miejsce').value = '';
  await wczytajObserwacje();
});

async function wyslij(obserwacja) {
  const res = await fetch('api/obserwacje', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(obserwacja),
  });
  // TODO 7: fetch() nie zgłasza błędu przy 503, więc sprawdzamy res.ok
  if (!res.ok) throw new Error(`Serwer odpowiedział ${res.status}`);
  return res.json();
}

// TODO 9 (poziom 4): wysyłanie kolejki po kolei, usuwanie dopiero po sukcesie
async function wyslijKolejke() {
  if (wysylanieTrwa) return;
  wysylanieTrwa = true;
  try {
    for (const obserwacja of await kolejkaDB.wszystkie()) {
      await wyslij(obserwacja);
      await kolejkaDB.usun(obserwacja.id);
    }
  } catch (err) {
    console.warn('[app] Kolejka poczeka na sieć:', err.message);
  } finally {
    wysylanieTrwa = false;
    await wczytajObserwacje();
  }
}

// BONUS: rejestracja Background Sync po dodaniu do kolejki
async function zaplanujSynchronizacje() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    if ('sync' in reg) await reg.sync.register('wyslij-kolejke');
  } catch (err) {
    console.warn('[app] Background Sync niedostępny:', err.message);
  }
}

// BONUS: zajętość pamięci
async function pokazPamiec() {
  if (!navigator.storage?.estimate) return;
  try {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    const zajete = (usage / 1024 / 1024).toLocaleString('pl-PL', { maximumFractionDigits: 2 });
    const dostepne = (quota / 1024 / 1024 / 1024).toLocaleString('pl-PL', { maximumFractionDigits: 1 });
    $('#pamiec').textContent = `Zajęta pamięć: ${zajete} MB z ${dostepne} GB dostępnych`;
  } catch (err) {
    console.warn('[app] Nie udało się odczytać zajętości pamięci:', err.message);
  }
}

// ---------- Start ----------
(async () => {
  try {
    await wczytajGatunki();
  } catch {
    komunikat('Nie udało się wczytać listy gatunków.', 'blad');
  }
  await wyslijKolejke();
})();
