# NameVault AI — Node.js deployment

This is the full application: the HTML/CSS/JS frontend **and** the Node.js API backend.

## Required runtime

- Node.js 20 or newer (Node 22 recommended)
- A hosting plan that can run a persistent Node.js web service
- The host must pass its assigned port in `PORT` (this project reads `process.env.PORT`)

## Start command

```bash
npm start
```

The server serves the website and the `/api/*` endpoints from the same origin. The app must be deployed from the **project root**, not just the `public/` folder.

## Render deployment example

A `render.yaml` file is included. Create a new Web Service from this repository and let Render read the Blueprint, or set:

- Runtime: Node
- Build command: `npm install`
- Start command: `npm start`
- Environment: `HOST=0.0.0.0`
- Node version: 22

The service's `PORT` is provided by the platform.

## Health check

After deployment, open:

```text
https://YOUR-HOST/api/health
```

A working backend returns JSON similar to:

```json
{"ok":true,"name":"NameVault AI","version":"1.0.0"}
```

Also test `https://YOUR-HOST/api/status`; it should return provider configuration in JSON. The discovery button sends `POST /api/discover`, so a static-only host will not be sufficient.

## Registrar API credentials

Without API keys, local name generation still works and registrar status is `UNVERIFIED`. For live checks, configure server-side environment variables:

- `PORKBUN_API_KEY`
- `PORKBUN_SECRET_API_KEY`

Never put registrar secrets in `public/app.js`, HTML, or any browser-side file.

## Important security warning

This project is a personal-instance starter and currently has no user authentication or per-user data isolation. Do **not** expose it publicly with sensitive keys or personal portfolio data until you add authentication, rate limiting, persistent backups, and access control. The watchlist and portfolio are shared by this single instance.
