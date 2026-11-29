// Makes a new VAPID key pair for the push service and prints only the private key (as a JWK), so it
// can go straight into the Worker's secret without being saved anywhere:
//   node scripts/vapid.mjs | npx wrangler secret put VAPID_JWK
// The site reads the matching public key from https://push.lmthings.com/key, so nothing else changes.
// Making a new key signs everyone out of push: their alarms need setting again.
const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const { kty, crv, x, y, d } = await crypto.subtle.exportKey("jwk", pair.privateKey);
process.stdout.write(JSON.stringify({ kty, crv, x, y, d }));
