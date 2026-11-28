# NameVault AI — varianta Web

Aceasta este varianta web a platformei NameVault AI. Interfata este scrisa in HTML, CSS si JavaScript, iar functionalitatile reale folosesc un server Node.js local sau gazduit. Nu este doar o macheta statica.

## Pornire pe Windows

1. Instaleaza Node.js 20 sau mai nou: https://nodejs.org/
2. Dezarhiveaza proiectul.
3. Dublu-click pe `START-WEB-WINDOWS.bat`.
4. Deschide `http://127.0.0.1:8787` daca browserul nu se deschide automat.
5. Pentru verificari live, configureaza cheile API in fisierul `.env` (vezi `.env.example`).

## Pornire pe macOS / Linux

```bash
chmod +x START-WEB-MAC-LINUX.sh
./START-WEB-MAC-LINUX.sh
```

Apoi deschide `http://127.0.0.1:8787`.

## Ce contine

- Interfata HTML responsiva pentru desktop si mobil.
- Generator de domenii si strategii de investitie.
- Bulk scanner, watchlist si portofoliu.
- Motor local de scoring explicabil.
- Adaptoare server-side pentru Porkbun si GoDaddy.
- Export CSV si raport imprimabil/PDF.

## Important: de ce nu este suficient un singur fisier HTML

Un fisier HTML deschis direct poate afisa interfata, dar nu poate pastra in siguranta cheile registrarilor si nu poate inlocui backendul care comunica cu API-urile. Pentru disponibilitate si preturi reale, porneste aplicatia prin Node.js. Cheile API trebuie pastrate numai in `.env` pe server, niciodata in HTML sau JavaScript-ul din browser.

## Publicare online

Aplicatia poate fi gazduita pe un serviciu care suporta Node.js. Pentru acces public, adauga inainte autentificare, HTTPS, rate limiting, backup si izolarea datelor utilizatorilor. Versiunea curenta este destinata unei instante personale/local host si nu trebuie expusa direct pe internet fara aceste protectii.

## Date si limite

Fara chei registrar valide, domeniile apar `UNVERIFIED`; nu sunt simulate rezultate `AVAILABLE`. Integrarile juridice WIPO/EUIPO/USPTO nu sunt activate. Scorurile sunt indicii euristice, nu evaluari garantate de revanzare.

## Testare

```bash
npm test
```
