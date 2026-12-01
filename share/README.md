# l.lmthings.com — loadout link previews

A small Vercel project (root directory `share/` of this repo). For a loadout link `l.lmthings.com/<code>`:

- `api/l.ts` returns a page whose preview tags describe the build, so Discord and other apps show its
  name, skills and a picture, then sends people on to `sxs.lmthings.com/l/<code>`.
- `api/og.ts` draws the picture (`/og/<code>.png`), laid out like the game's Skill screen.

`<code>` is either the code the site makes (src/lib/loadout.ts), which carries the whole build, or a
6-character id the sync service (worker/, `POST /link`) keeps for one, which keeps pasted links short.
The Share and Copy link buttons use the short id, and fall back to the long code when the service can't
be reached. `api/og.ts` draws the picture in the style of Follow along.

After game data or the link format changes, from the repo root:

    python share/scripts/build_data.py

Game art by Boltray Games. Font: Plus Jakarta Sans (SIL Open Font License).

Live at https://l.lmthings.com (Vercel project sxs-share, root directory share/). Redeploys on pushes that change share/.
