import { JwtVerificationError, verifyJwtES256 } from "../verify.js";
import type {
  IdentityEnv,
  ProviderDefinition,
  VerifiedAccount,
} from "./types.js";

/**
 * Default `iss` of the `verifier_token` minted by the ryuiki-opendata
 * `toban-bridge` (yu23ki14/ryuiki-opendata#45). The bridge checks the user's
 * KUKAN API token against KUKAN itself, then signs this JWT — KUKAN is not
 * changed. Override per environment with `KUKAN_VERIFIER_ISSUER` so the value
 * stays in step with the bridge without a code change.
 */
export const KUKAN_DEFAULT_VERIFIER_ISSUER = "kukan-toban-bridge" as const;

export const KUKAN_PROVIDER_NAME = "kukan" as const;

export class KukanProviderError extends Error {
  readonly code: "missing_public_key" | "wrong_provider_claim";
  constructor(
    code: "missing_public_key" | "wrong_provider_claim",
    message: string,
  ) {
    super(message);
    this.name = "KukanProviderError";
    this.code = code;
  }
}

/**
 * Verify a `verifier_token` issued by the KUKAN toban-bridge.
 *
 * The JWT must:
 *  - be signed ES256 (P-256) with the bridge's private key,
 *  - have `iss === env.KUKAN_VERIFIER_ISSUER ?? "kukan-toban-bridge"`,
 *  - have `provider === "kukan"`,
 *  - have a string `accountId` (KUKAN `user.id`),
 *  - be unexpired.
 *
 * The public key is read from `env.KUKAN_VERIFIER_PUBLIC_KEY` (PEM SPKI).
 */
export async function verifyKukanVerifierToken(
  token: string,
  env: IdentityEnv,
): Promise<VerifiedAccount> {
  const pem = env.KUKAN_VERIFIER_PUBLIC_KEY;
  if (!pem) {
    throw new KukanProviderError(
      "missing_public_key",
      "KUKAN_VERIFIER_PUBLIC_KEY env binding is required to verify KUKAN tokens",
    );
  }
  const issuer = env.KUKAN_VERIFIER_ISSUER || KUKAN_DEFAULT_VERIFIER_ISSUER;

  const claims = await verifyJwtES256(token, pem, issuer);

  if (claims.provider !== KUKAN_PROVIDER_NAME) {
    throw new KukanProviderError(
      "wrong_provider_claim",
      `Expected provider claim 'kukan', got '${claims.provider}'`,
    );
  }

  return {
    accountId: claims.accountId,
    expiresAt: claims.exp,
  };
}

export const kukanProvider: ProviderDefinition = {
  name: KUKAN_PROVIDER_NAME,
  verifyVerifierToken: verifyKukanVerifierToken,
};

export { JwtVerificationError };
