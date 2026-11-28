# NameVault AI — configurare exclusiv de pe Android

## Ce conține
- frontend: public/index.html, public/app.js, public/styles.css
- backend Node.js: src/server.js
- scoring: src/scoring.js
- package.json
- render.yaml pentru Render
- .env.example

## Fluxul recomandat
1. Descarcă ZIP-ul pe telefon.
2. Creează un repository GitHub din Chrome.
3. În GitHub, încarcă fișierele proiectului în structura lor.
4. În Render creează un Web Service conectat la repository.
5. Setează Build Command: npm install
6. Setează Start Command: npm start
7. După deploy verifică /api/health.
8. În Render > Environment adaugă cheile Porkbun:
   PORKBUN_API_KEY
   PORKBUN_SECRET_API_KEY
9. Pentru prima versiune poți folosi frontend-ul servit direct de backend-ul Render. Nu este necesar PC.

IMPORTANT:
- Nu pune cheile Porkbun în app.js sau index.html.
- Pentru disponibilitate LIVE și prețuri exacte este necesar un registrar configurat.
- Fără chei registrar, aplicația poate genera domenii, dar disponibilitatea rămâne UNVERIFIED.
