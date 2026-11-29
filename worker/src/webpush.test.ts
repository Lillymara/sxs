import { describe, expect, it } from "vitest";
import { b64u, encrypt, keysFromJwk, vapidHeader } from "./webpush";

// RFC 8291, Appendix A: a worked example with fixed keys and salt.
const RFC = {
  plaintext: "When I grow up, I want to be a watermelon",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  asPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  body:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

const jwkOf = (publicB64: string, privateB64: string): JsonWebKey => {
  const pub = b64u.decode(publicB64);
  return { kty: "EC", crv: "P-256", x: b64u.encode(pub.slice(1, 33)), y: b64u.encode(pub.slice(33, 65)), d: privateB64, ext: true };
};

describe("web push encryption", () => {
  it("matches the RFC 8291 example", async () => {
    const local = keysFromJwk(jwkOf(RFC.asPublic, RFC.asPrivate));
    const body = await encrypt(new TextEncoder().encode(RFC.plaintext), RFC.uaPublic, RFC.auth, { salt: b64u.decode(RFC.salt), local });
    expect(b64u.encode(body)).toBe(RFC.body);
  });

  it("signs a VAPID header the public key verifies", async () => {
    const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const keys = keysFromJwk(await crypto.subtle.exportKey("jwk", pair.privateKey));
    const now = Date.UTC(2026, 10, 29);
    const header = await vapidHeader("https://web.push.apple.com/abc", keys, "https://sxs.lmthings.com", now);
    const [, token, k] = header.match(/^vapid t=([^,]+), k=(.+)$/)!;
    expect(k).toBe(b64u.encode(keys.publicRaw));
    const [h, c, s] = token.split(".");
    const claims = JSON.parse(new TextDecoder().decode(b64u.decode(c)));
    expect(claims).toEqual({ aud: "https://web.push.apple.com", exp: now / 1000 + 12 * 3600, sub: "https://sxs.lmthings.com" });
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pair.publicKey, b64u.decode(s), new TextEncoder().encode(`${h}.${c}`));
    expect(ok).toBe(true);
  });
});
