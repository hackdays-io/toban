import { type KeyLike, SignJWT } from "jose";
import { describe, expect, it } from "vitest";

import { handleConnect } from "../handlers/connect.js";
import { DISCORD_VERIFIER_ISSUER } from "../providers/discord.js";
import { providers } from "../providers/index.js";
import {
  KUKAN_DEFAULT_VERIFIER_ISSUER,
  KUKAN_PROVIDER_NAME,
  kukanProvider,
  verifyKukanVerifierToken,
} from "../providers/kukan.js";
import type { IdentityEnv } from "../providers/types.js";
import { getIdentity } from "../queries.js";
import {
  buildSignedBinding,
  getTestAccount,
  makeEs256Keys,
  makeOfflineRecoverVerifier,
  makeTestDb,
  serialiseConnectBody,
} from "./fixtures.js";

/** KUKAN `user.id` (Better Auth: opaque text). */
const KUKAN_USER_ID = "Zk3vQ8pL2mN7rT1xYc4bW9aD";

/** Sign a `verifier_token` as the ryuiki-opendata toban-bridge would. */
function signKukanToken(opts: {
  privateKey: KeyLike;
  accountId?: string;
  expSeconds?: number;
  provider?: string;
  issuer?: string;
}): Promise<string> {
  return new SignJWT({
    provider: opts.provider ?? KUKAN_PROVIDER_NAME,
    accountId: opts.accountId ?? KUKAN_USER_ID,
  })
    .setProtectedHeader({ alg: "ES256" })
    .setIssuer(opts.issuer ?? KUKAN_DEFAULT_VERIFIER_ISSUER)
    .setExpirationTime(opts.expSeconds ?? Math.floor(Date.now() / 1000) + 300)
    .sign(opts.privateKey);
}

describe("providers/kukan", () => {
  it("is registered in the default provider registry", () => {
    expect(providers[KUKAN_PROVIDER_NAME]).toBe(kukanProvider);
  });

  it("returns the KUKAN user id and exp for a valid token", async () => {
    const keys = await makeEs256Keys();
    const exp = Math.floor(Date.now() / 1000) + 120;
    const token = await signKukanToken({
      privateKey: keys.privateKey,
      expSeconds: exp,
    });
    await expect(
      verifyKukanVerifierToken(token, {
        KUKAN_VERIFIER_PUBLIC_KEY: keys.publicKeyPem,
      }),
    ).resolves.toEqual({ accountId: KUKAN_USER_ID, expiresAt: exp });
  });

  it("rejects an expired token", async () => {
    const keys = await makeEs256Keys();
    const token = await signKukanToken({
      privateKey: keys.privateKey,
      expSeconds: Math.floor(Date.now() / 1000) - 10,
    });
    await expect(
      verifyKukanVerifierToken(token, {
        KUKAN_VERIFIER_PUBLIC_KEY: keys.publicKeyPem,
      }),
    ).rejects.toMatchObject({ code: "expired" });
  });

  it("rejects a token signed by another key", async () => {
    const bridge = await makeEs256Keys();
    const rogue = await makeEs256Keys();
    const token = await signKukanToken({ privateKey: rogue.privateKey });
    await expect(
      verifyKukanVerifierToken(token, {
        KUKAN_VERIFIER_PUBLIC_KEY: bridge.publicKeyPem,
      }),
    ).rejects.toMatchObject({ code: "invalid_signature" });
  });

  it("rejects a tampered payload", async () => {
    const keys = await makeEs256Keys();
    const token = await signKukanToken({ privateKey: keys.privateKey });
    const [header, , signature] = token.split(".");
    const forged = Buffer.from(
      JSON.stringify({
        iss: KUKAN_DEFAULT_VERIFIER_ISSUER,
        provider: KUKAN_PROVIDER_NAME,
        accountId: "someone-else",
        exp: Math.floor(Date.now() / 1000) + 300,
      }),
    ).toString("base64url");
    await expect(
      verifyKukanVerifierToken(`${header}.${forged}.${signature}`, {
        KUKAN_VERIFIER_PUBLIC_KEY: keys.publicKeyPem,
      }),
    ).rejects.toMatchObject({ code: "invalid_signature" });
  });

  it("rejects the Discord bot's issuer even under the same key", async () => {
    const keys = await makeEs256Keys();
    const token = await signKukanToken({
      privateKey: keys.privateKey,
      issuer: DISCORD_VERIFIER_ISSUER,
    });
    await expect(
      verifyKukanVerifierToken(token, {
        KUKAN_VERIFIER_PUBLIC_KEY: keys.publicKeyPem,
      }),
    ).rejects.toMatchObject({ code: "wrong_issuer" });
  });

  it("rejects a provider claim other than 'kukan'", async () => {
    const keys = await makeEs256Keys();
    const token = await signKukanToken({
      privateKey: keys.privateKey,
      provider: "discord",
    });
    await expect(
      verifyKukanVerifierToken(token, {
        KUKAN_VERIFIER_PUBLIC_KEY: keys.publicKeyPem,
      }),
    ).rejects.toMatchObject({ code: "wrong_provider_claim" });
  });

  it("uses KUKAN_VERIFIER_ISSUER when set, and then refuses the default", async () => {
    const keys = await makeEs256Keys();
    const env: IdentityEnv = {
      KUKAN_VERIFIER_PUBLIC_KEY: keys.publicKeyPem,
      KUKAN_VERIFIER_ISSUER: "ryuiki-toban-bridge-staging",
    };
    const custom = await signKukanToken({
      privateKey: keys.privateKey,
      issuer: "ryuiki-toban-bridge-staging",
    });
    await expect(verifyKukanVerifierToken(custom, env)).resolves.toMatchObject({
      accountId: KUKAN_USER_ID,
    });

    const defaultIssuer = await signKukanToken({ privateKey: keys.privateKey });
    await expect(
      verifyKukanVerifierToken(defaultIssuer, env),
    ).rejects.toMatchObject({ code: "wrong_issuer" });
  });

  it("fails closed when KUKAN_VERIFIER_PUBLIC_KEY is unset", async () => {
    const keys = await makeEs256Keys();
    const token = await signKukanToken({ privateKey: keys.privateKey });
    await expect(verifyKukanVerifierToken(token, {})).rejects.toMatchObject({
      code: "missing_public_key",
    });
  });
});

describe("handlers/connect with provider 'kukan'", () => {
  async function connect(env: (keysPem: string) => IdentityEnv) {
    const { db } = makeTestDb();
    const keys = await makeEs256Keys();
    const account = getTestAccount();
    const token = await signKukanToken({ privateKey: keys.privateKey });
    const binding = await buildSignedBinding({
      account,
      chainId: 11155111,
      provider: KUKAN_PROVIDER_NAME,
      accountId: KUKAN_USER_ID,
      verifierToken: token,
    });
    const res = await handleConnect(
      new Request("https://example.test/api/connect", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: serialiseConnectBody({
          provider: KUKAN_PROVIDER_NAME,
          verifier_token: token,
          identity_binding: binding,
        }),
      }),
      // No `registry` override: exercises the production registry.
      {
        db,
        env: env(keys.publicKeyPem),
        verifySignature: makeOfflineRecoverVerifier(),
      },
    );
    return { res, db, account };
  }

  it("binds the KUKAN user id to the wallet", async () => {
    const { res, db, account } = await connect((pem) => ({
      KUKAN_VERIFIER_PUBLIC_KEY: pem,
    }));
    expect(res.status).toBe(200);
    const row = await getIdentity(db, KUKAN_PROVIDER_NAME, KUKAN_USER_ID);
    expect(row?.wallet).toBe(account.address);
  });

  it("does not accept the Discord key in place of the KUKAN key", async () => {
    const { res, db } = await connect((pem) => ({
      DISCORD_BOT_VERIFIER_PUBLIC_KEY: pem,
    }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "verifier_token_invalid" });
    expect(
      await getIdentity(db, KUKAN_PROVIDER_NAME, KUKAN_USER_ID),
    ).toBeNull();
  });
});
