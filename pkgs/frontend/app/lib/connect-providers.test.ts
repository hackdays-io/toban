import { describe, expect, it } from "vitest";
import {
  CONNECT_PROVIDERS,
  claimsForProvider,
  connectErrorMessages,
  decodeVerifierClaims,
  extractVerifierToken,
  getConnectProvider,
} from "./connect-providers";

function b64url(value: unknown): string {
  return btoa(JSON.stringify(value))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fakeJwt(payload: unknown): string {
  return `${b64url({ alg: "ES256" })}.${b64url(payload)}.c2ln`;
}

describe("getConnectProvider", () => {
  it("knows discord and kukan", () => {
    expect(getConnectProvider("discord")?.id).toBe("discord");
    expect(getConnectProvider("kukan")?.id).toBe("kukan");
  });

  it("returns null for unknown, missing and prototype keys", () => {
    expect(getConnectProvider("github")).toBeNull();
    expect(getConnectProvider(undefined)).toBeNull();
    expect(getConnectProvider("toString")).toBeNull();
    expect(getConnectProvider("__proto__")).toBeNull();
  });

  it("keys each entry by its own id", () => {
    for (const [key, provider] of Object.entries(CONNECT_PROVIDERS)) {
      expect(provider.id).toBe(key);
    }
  });

  it("keeps the Discord follow-up to the bot allowance page", () => {
    expect(CONNECT_PROVIDERS.discord.nextStep?.path("123")).toBe(
      "/123/discord-bot",
    );
    expect(CONNECT_PROVIDERS.kukan.nextStep).toBeUndefined();
  });
});

describe("decodeVerifierClaims", () => {
  const claims = {
    iss: "kukan-toban-bridge",
    provider: "kukan",
    accountId: "Zk3vQ8pL2mN7rT1xYc4bW9aD",
    exp: 1_900_000_000,
  };

  it("reads the payload", () => {
    expect(decodeVerifierClaims(fakeJwt(claims))).toEqual(claims);
  });

  it("decodes base64url payloads that use - and _", () => {
    const token = fakeJwt({ ...claims, accountId: "a?b>c~~~" });
    expect(decodeVerifierClaims(token)?.accountId).toBe("a?b>c~~~");
  });

  it("rejects malformed tokens and missing claims", () => {
    expect(decodeVerifierClaims("not-a-jwt")).toBeNull();
    expect(decodeVerifierClaims("a.%%%.c")).toBeNull();
    expect(
      decodeVerifierClaims(fakeJwt({ provider: "kukan", exp: 1 })),
    ).toBeNull();
    expect(
      decodeVerifierClaims(fakeJwt({ accountId: "x", provider: "kukan" })),
    ).toBeNull();
  });
});

describe("claimsForProvider", () => {
  const kukanToken = fakeJwt({
    iss: "kukan-toban-bridge",
    provider: "kukan",
    accountId: "u1",
    exp: 1_900_000_000,
  });

  it("returns the claims when the token is for this provider", () => {
    expect(claimsForProvider(kukanToken, "kukan")?.accountId).toBe("u1");
  });

  it("treats a token for another provider, or none, as unusable", () => {
    expect(claimsForProvider(kukanToken, "discord")).toBeNull();
    expect(claimsForProvider(null, "kukan")).toBeNull();
    expect(claimsForProvider("garbage", "kukan")).toBeNull();
  });
});

describe("extractVerifierToken", () => {
  const jwt = "aaa.bbb.ccc";

  it("pulls the token out of a fragment or query link", () => {
    expect(
      extractVerifierToken(`https://toban.xyz/connect/kukan#token=${jwt}`),
    ).toBe(jwt);
    expect(
      extractVerifierToken(`https://toban.xyz/connect/discord?token=${jwt}`),
    ).toBe(jwt);
  });

  it("accepts a bare JWT and rejects anything else", () => {
    expect(extractVerifierToken(`  ${jwt}\n`)).toBe(jwt);
    expect(extractVerifierToken("hello")).toBeNull();
    expect(extractVerifierToken("")).toBeNull();
  });
});

describe("connectErrorMessages", () => {
  it("names the provider and its retry path", () => {
    const kukan = connectErrorMessages(CONNECT_PROVIDERS.kukan);
    expect(kukan.verifier_token_expired).toContain("KUKAN");
    expect(kukan.verifier_token_expired).not.toContain("Discord");
    expect(kukan.account_id_mismatch).toContain("KUKAN アカウント");

    const discord = connectErrorMessages(CONNECT_PROVIDERS.discord);
    expect(discord.verifier_token_invalid).toContain("/toban-setup");
    expect(discord.verifier_token_expired).toContain("15分");
    expect(kukan.verifier_token_expired).not.toContain("(");
  });
});
