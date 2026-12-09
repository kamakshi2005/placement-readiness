# Deploy checklist (Vercel + Render + Atlas, all free tiers)

**Live since 2026-12-09:** site https://placement-readiness-zeta.vercel.app, API https://placement-readiness-api-yy6s.onrender.com (Render service `placement-readiness-api`, database `placement-readiness-prod`). All checks of section 4 passed except the cold-start check, which is still to do.

Accounts and secrets are created by Kamakshi; nothing here needs a card. If any service asks for one, stop.

## 1. Atlas (database)
1. In the existing cluster, open **Database Access → Add New Database User**:
   - authentication: password; generate a **long random password**;
   - role: **Specific Privileges → `readWrite` on database `placement-readiness-prod`** (not `atlasAdmin`, not
     "read and write to any database").
2. **Network Access → Add IP Address → `0.0.0.0/0`** (Render's free tier has no fixed IP; access is protected by
   the user and password).
3. Build the connection string with that user and the database name, e.g.
   `mongodb+srv://<user>:<password>@<cluster-host>/placement-readiness-prod?retryWrites=true&w=majority`.
4. Also recommended: change the user in your **local** `.env` from `atlasAdmin` to `readWrite` on
   `placement-readiness` (the check on 2026-12-03 found `atlasAdmin`).

## 2. Render (API)
1. Sign in to Render with GitHub and choose **New → Blueprint**, using this repository (`render.yaml`).
2. Enter the secret environment variables when asked:
   - `MONGO_URI`: from step 1;
   - `JWT_SECRET`: generate one with
     `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`;
   - `GEMINI_API_KEY`;
   - `SIGNUP_CODE`: an invite code you choose;
   - `CLIENT_URL`: fill in after step 3 (the Vercel URL), then redeploy.
3. Wait for the first deploy. `https://<service>.onrender.com/api/health` should say
   `"database":"connected"`.
4. Prepare the production database (no AI) from your machine, with `MONGO_URI` pointing to the prod database:
   - `npm run seed:demo`: loads the demo's bank items;
   - `npm run seed:admin`: creates the admin with a strong password.

## 3. Vercel (client)
1. Edit `client/vercel.json` and replace the service name in the `/api` rewrite with the Render service name (done 2026-12-09: `placement-readiness-api-yy6s`). Commit.
2. Vercel: **Add New → Project**, choose this repository, set **Root Directory = `client`**. The framework preset
   is Vite (build `npm run build`, output `dist`).
3. Deploy, copy the URL into Render's `CLIENT_URL`, and redeploy Render.

## 4. Smoke test after deployment
- Open the site cold (after more than 15 min idle): the "Waking up the server…" screen appears, then the login
  page within about 1 minute.
- **Try the demo** opens the demo dashboard with the analysis, the scored interview and mastery.
- One adaptive practice answer returns feedback.
- Sign-up without the invite code is refused; with the code it works (use an `@example.test` address and delete it
  afterwards on the Account page).
- `curl -i https://<vercel-url>/api/health` shows the security headers.
- Rate limits see real client IPs: after 21 quick wrong logins from your machine you get 429, but a different
  network is not blocked. If everyone is blocked together, change `TRUST_PROXY_HOPS`.

## 5. Before a live demo
Open the site 1–2 minutes before you start, so the free server is awake. Check that the Atlas cluster is not paused.

## Demo data
`server/demo/seed.json` is built once from **fictional** inputs with the real engine:
`npm run demo:build -- --live` (about 4–7 flash and ~40 lite requests). It needs `GEMINI_API_KEY` in
`server/.env`. Re-run it only if the data model changes.
