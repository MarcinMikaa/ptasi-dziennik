# Naprawy

Zmieniałem tylko pliki sw.js i app.js.

## 1. Start bez sieci

Bez internetu aplikacja w ogóle się nie otwierała. Service Worker przekazywał każde żądanie prosto do sieci przez `event.respondWith(fetch(request))`. Dodałem router, który dobiera osobną strategię dla danych z API, obrazków, stron i pozostałych plików.

## 2. Pliki aplikacji w cache

Cache był pusty, więc offline nie było skąd wziąć plików. Zdarzenie `install` wołało tylko `skipWaiting()` i niczego nie zapisywało. Teraz zapisuje przez `cache.addAll(APP_SHELL)` listę 12 plików potrzebnych do startu.

## 3. Otwieranie z ikony

Aplikacja otwarta z ikony nie startowała offline. Adres z manifestu ma dopisany parametr `?source=pwa`, a cache porównuje cały adres razem z parametrami. Stronę szukam teraz z opcją `{ ignoreSearch: true }`.

## 4. Strona offline

Nieznany adres offline kończył się błędem przeglądarki. Nawigacja nie miała żadnego zapasowego wariantu. Teraz sprawdzam najpierw cache, potem sieć, a gdy obie zawiodą, pokazuję offline.html.

## 5. Stare cache

Po zmianie wersji stare cache zostawały w przeglądarce. Zdarzenie `activate` niczego nie sprzątało. Teraz usuwa każdy cache, którego nazwy nie ma na liście aktualnych, a wersję podbiłem do `v2`, żeby `activate` się wykonało.

## 6. Limit obrazków

Cache obrazków rósł bez końca. Nic nie ograniczało liczby wpisów. Dodałem funkcję `przytnijCache`, która po każdym zapisie usuwa najstarsze obrazki ponad limit 10.

## 7. Obrazek zastępczy

Brakujący obrazek offline pokazywał się jako zepsuta ikonka. Przy błędzie sieci żądanie obrazka po prostu kończyło się błędem. Teraz w takiej sytuacji oddaję `img/zastepczy.svg`, który jest zapisany razem z resztą aplikacji.

## 8. Lista obserwacji offline

Offline lista obserwacji była pusta. Odpowiedzi z API nigdzie się nie zapisywały, więc nie było kopii. Teraz każda udana odpowiedź trafia do cache, a bez sieci pokazuję ostatnią kopię z nagłówkiem `X-Z-Cache`, po którym aplikacja wie, że dane nie są świeże.

## 9. Wolna sieć

Przy słabym łączu lista ładowała się bardzo długo. Aplikacja czekała na serwer bez żadnego limitu czasu. Teraz żądanie ściga się z timerem przez `Promise.race`, i jeśli serwer nie odpowie w 3 sekundy, pokazuję kopię z cache.

## 10. Zapis offline

Obserwacja zapisana bez sieci przepadała. Przy błędzie aplikacja tylko wyświetlała komunikat. Teraz obserwacja trafia do kolejki w IndexedDB przez `kolejkaDB.dodaj()` i widać ją na liście jako oczekującą.

## 11. Błąd serwera

Gdy serwer zwracał 503, aplikacja i tak pisała, że zapisała obserwację. `fetch()` zgłasza błąd tylko przy braku sieci, a odpowiedź z kodem błędu traktuje jak udaną. Teraz sprawdzam `res.ok` i przy błędzie obserwacja idzie do kolejki.

## 12. Wysyłanie kolejki

Obserwacje z kolejki nie wysyłały się po powrocie sieci. Nie było ani funkcji do wysyłki, ani nasłuchu na zdarzenie `online`. Teraz funkcja `wyslijKolejke` wysyła je po kolei i usuwa każdą dopiero po sukcesie, a flaga `wysylanieTrwa` pilnuje, żeby kolejka nie poszła dwa razy naraz.

## 13. Duplikaty

Ponowne wysłanie tej samej obserwacji tworzyło na serwerze jej kopię. Gdy serwer zapisał wpis, a odpowiedź nie dotarła, aplikacja wysyłała go jeszcze raz jako nowy. Teraz każda obserwacja dostaje przy zapisie stałe `id` z `crypto.randomUUID()`, po którym serwer rozpoznaje powtórkę.

## 14. Stara wersja app.js

Po zmianach w app.js przeglądarka dalej uruchamiała starą wersję. Pliki JS idą przez cache first, więc bez zmiany nazwy cache plik brany był z cache, a nie z serwera. Podbiłem wersję do `v3` i pliki pobrały się od nowa.

## 15. Live Server

Na Live Server nie przechodziły testy danych z API. Live Server serwuje tylko pliki statyczne i nie ma endpointu `/api/obserwacje`. Aplikację uruchamiam przez `python server.py`, i wtedy panel pokazał 14 z 14.

## 16. Bonus: wysyłka w tle

Kolejka wysyłała się tylko przy otwartej karcie. Cała wysyłka siedziała w app.js. Dodałem Background Sync, czyli rejestrację `reg.sync.register('wyslij-kolejke')` i obsługę zdarzenia `sync` w Service Workerze, które działa w Chrome i Edge.

## 17. Bonus: licznik i pamięć

Nie było widać, ile obserwacji czeka na wysłanie ani ile pamięci zajmuje aplikacja. Pola na te informacje były na stronie, ale nic ich nie wypełniało. Dodałem licznik „Do wysłania: N” i odczyt zajętej pamięci przez `navigator.storage.estimate()`.
