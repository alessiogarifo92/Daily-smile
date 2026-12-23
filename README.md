# Daily Smile

Ogni giorno un messaggio gentile e un bouquet di fiori sempre diverso, in stile fotografico, acquerello o 3D, composto con i fiori e i colori che preferisci. La notifica arriva all'orario che scegli tu. Funziona dal browser e si installa sul telefono come app (PWA).

## Sviluppo

```bash
cd /home/user/Daily-smile      # o la cartella dove hai clonato il repo
npm install
npm run dev                    # http://localhost:5173 (solo interfaccia)
npm run verify                 # typecheck + unit test + build + e2e (obbligatorio prima di ogni push)
```

## Flower sprites

The *Fotografico* and *Acquerello* styles draw pre-rendered sprites from `web/public/sprites/<style>/`. Both come from the same procedural flowers in `scripts/sprites/geometry.mjs`, which the *3D* style also builds in the browser (with the `lite` option, that sprites do not use): a change there shows in all three; variants, sizes and colours are listed in `catalogue.mjs` and `names.mjs`. They are committed: run the generators only after changing a flower, a colour or a variant. `--only` takes a regular expression on the sprite's name.

```bash
cd /path/to/Daily-smile        # the folder of your clone
# Watercolour: about 2 minutes, uses Playwright's Chromium
node scripts/sprites/watercolour/render.mjs [--only '^rosa-']
# Photo: about 1 hour on 4 cores, needs Python with: pip install bpy numpy pillow
node scripts/sprites/photo/export.mjs /tmp/meshes
python3 scripts/sprites/photo/render.py /tmp/meshes web/public/sprites/fotografico [--only '^rosa-']
# Pictures of Preferences: about 10 seconds, uses Playwright's Chromium
node scripts/sprites/thumbs.mjs
# Several sprites side by side
python3 scripts/sprites/sheet.py /tmp/sheet.png 9 200 '#F7EEE4' web/public/sprites/acquerello/rosa-*-1.webp
```

Without `--only`, `render.py` skips the files that already exist, so an interrupted run can be resumed; delete the old ones to start over. `render.py ... --calibrate` measures the colours again and rewrites `calibration.json`. Then check with `npx playwright test e2e/colors.spec.ts`. The address of every sprite changes with its content, so there is no cache to bump.

The pictures of Preferences, `web/public/sprites/thumbs/` (one bouquet per style, taken from the app itself, and the eight flowers in both sprite styles), weigh 236 KB in all: about 150 KB are downloaded the first time Preferences is opened and about 90 KB more on the first change between photo and watercolour. Run `thumbs.mjs` again after changing the sprites, the 3D flowers or the way a bouquet is arranged; the flowers and the bouquet shown are `THUMB_COLORS` and `THUMB_BOUQUET` in `catalogue.mjs`.

## Deploy su Cloudflare (automatico da GitHub Actions, gratuito)

Il job `deploy` in `.github/workflows/ci.yml` parte dopo che `npm run verify` è verde, solo sui push in questo repo:
- push su `main` → **produzione** (`https://daily-smile-for-me.<tuo-sottodominio>.workers.dev`);
- push su un altro branch → **anteprima** con un suo URL, la produzione non cambia;
- il primo deploy crea il Worker e genera le chiavi VAPID dentro il runner, salvandole come segreti del Worker (nessuno le vede).

Configurazione una tantum, tutta dal browser (anche da telefono):
1. Cloudflare → *My Profile → API Tokens → Create Token* → template **Edit Cloudflare Workers**, aggiungi il permesso **Account → D1 → Edit**, limita all'account; crea e copia il token.
2. GitHub → repo → *Settings → Secrets and variables → Actions → New repository secret*: `CLOUDFLARE_API_TOKEN` (l'Account ID è già in `worker/wrangler.toml`). Non condividere il token altrove.
3. Rilancia l'ultima esecuzione di *CI* (o fai un push): il riepilogo del job `deploy` mostra l'URL e il risultato dello smoke test (`scripts/smoke.sh`).

Il database D1 `daily-smile` esiste già (ID in `worker/wrangler.toml`). Le migrazioni in `worker/migrations/` sono solo additive e vengono applicate a ogni deploy.

Rollback: *Worker → Deployments* → versione precedente → *Rollback* (oppure `npx wrangler rollback -c worker/wrangler.toml`). Le migrazioni sono solo additive, quindi una versione precedente funziona sullo stesso database.

Test locale completo (PWA + API, senza cron reale): `node scripts/gen-vapid.mjs > worker/.dev.vars`, aggiungi `VAPID_SUBJECT=https://github.com/alessiogarifo92/Daily-smile`, poi `npm run build && npx wrangler d1 migrations apply DB --local -c worker/wrangler.toml && npx wrangler dev -c worker/wrangler.toml` e `bash scripts/smoke.sh http://localhost:8787`.

Su iPhone le notifiche funzionano solo dopo **Condividi → Aggiungi alla schermata Home** (iOS 16.4+).
