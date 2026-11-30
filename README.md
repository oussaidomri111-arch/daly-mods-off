# DALY MODS — single access key edition

This version has a single access-key screen. Visitors do not create accounts or sign in.

## Render settings
- Runtime: Node
- Build command: `npm install`
- Start command: `npm start`
- Root directory: leave blank when the repository root contains `server.js` and `package.json`.

## Required environment variables
In Render → your service → Environment, add:
- `ACCESS_KEY`: the private key you want visitors to enter. Set it in Render, not in `public/app.js` or `public/index.html`.
- `SESSION_SECRET`: a long random secret.
- `NODE_ENV`: `production`

The access key is checked on the server and is not sent to the browser.
