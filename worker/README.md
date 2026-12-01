# SxS Tools push service

Sends the site's alarms (Cart Upgrade Timer, level-up alarm) as web push notifications, so they reach
iPhones (with the site added to the Home Screen), Android phones and desktop browsers. It runs on
Cloudflare Workers at `push.lmthings.com`, with one Durable Object holding the alarms and waking
exactly when the next one is due.

It also keeps **loadout sync codes**: "Sync between devices" on the Loadouts page keeps My loadouts the
same on a player's devices (the SxS Overlay app and a browser, say). `POST /sync` makes a code holding
that device's loadouts; `PUT /sync/CODE` merges a device's loadouts into the code's and returns the
result (the merge rules are in `src/lib/loadoutMerge.ts` in the site, shared with this Worker). It
stores only the loadouts and when deleted ones were deleted, under the code; there's no account, and
a code nobody has used for a year is deleted.

For alarms, it stores only what an alarm needs: the browser's push address and keys, the alarm's time, title,
text and page. Each alarm is deleted as soon as it has been sent (or cancelled), and every alarm for a
browser that has turned notifications off is deleted on the first failed send.

## Deploy (once)

From this folder:

```bash
npm install
npx wrangler login
npx wrangler deploy
node scripts/vapid.mjs | npx wrangler secret put VAPID_JWK
```

- `wrangler login` opens Cloudflare in your browser; sign in with the account that manages `lmthings.com`.
- `wrangler deploy` creates the `sxs-push` Worker and the `push.lmthings.com` address (Cloudflare adds
  the DNS record and certificate itself; the first time can take a few minutes).
- The last line makes the push signing key and stores it as a secret straight away; it's never saved
  in a file. The site reads the matching public key from `https://push.lmthings.com/key`.

Check it: `https://push.lmthings.com/key` should show `{"key":"B…"}`.

Running `vapid.mjs` again makes a new key, which means everyone's alarms stop working until they set
them again, so only do it if the key leaks.

## Change it

`npm run check` type-checks and bundles without deploying. The encryption is tested against
RFC 8291's worked example from the site's tests (`npm test` in the repo root).

## Community Builds

Loadouts players publish (`/gallery`) live in the `Gallery` Durable Object. Names, notes and author
names are checked for links and slurs (`src/lib/publicText.ts`); three reports from different
networks hide a post. To review reports, set a long random key once:

    npx wrangler secret put GALLERY_ADMIN

then open https://sxs.lmthings.com/builds?review, enter the key, and Keep or Delete each reported build.

To be told in Discord when reports hide a build, make a webhook for a private channel (Channel
settings → Integrations → Webhooks → New Webhook → Copy Webhook URL) and set it:

    npx wrangler secret put REPORT_WEBHOOK
