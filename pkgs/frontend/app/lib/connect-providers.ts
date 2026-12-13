/**
 * Per-provider settings for the `/connect/:provider` landing page
 * (`app/routes/connect.$provider.tsx`). The signing / `/api/connect` flow is
 * provider-agnostic — the identity Worker's registry is the source of truth
 * for which providers exist — so this table only carries copy and the
 * provider-specific "what next" step.
 *
 * Adding a provider: register it in `@toban/identity` (`src/providers/`),
 * then add an entry here.
 */
export type ConnectProvider = {
  /** Must equal the identity Worker's provider name and the JWT `provider` claim. */
  id: string;
  label: string;
  accountIdLabel: string;
  /** How the user gets a verifier_token link for this provider. */
  howToGetLink: string;
  /** How long the issuer's verifier_token lives, if fixed (shown on expiry). */
  tokenLifetime?: string;
  /** What to do when the token is invalid or expired. */
  retryHint: string;
  /** What the binding is used for, shown before signing. */
  bindingPurpose: string;
  /** Extra caution shown when moving the binding to a different wallet. */
  rebindNote?: string;
  /** Step after a successful bind, when it needs a workspace. */
  nextStep?: {
    description: string;
    buttonLabel: string;
    path: (treeId: string) => string;
  };
};

export const CONNECT_PROVIDERS: Record<string, ConnectProvider> = {
  discord: {
    id: "discord",
    label: "Discord",
    accountIdLabel: "Discord アカウント ID",
    howToGetLink:
      "Discord で /toban-setup を実行すると、連携用リンクが DM で届きます。",
    tokenLifetime: "15分",
    retryHint: "Discord で /toban-setup をやり直してください。",
    bindingPurpose:
      "Discord での /thx 送信時に、この紐づけからウォレットが解決されます。",
    rebindNote:
      "Discord での /thx は新しいウォレットから送られるようになります。元のウォレット上の mintAllowance は手動で revoke してください。",
    nextStep: {
      description: "bot に mint 許可を設定してください。",
      buttonLabel: "許可設定に進む",
      path: (treeId) => `/${encodeURIComponent(treeId)}/discord-bot`,
    },
  },
  kukan: {
    id: "kukan",
    label: "KUKAN",
    accountIdLabel: "KUKAN ユーザー ID",
    howToGetLink:
      "流域データカタログ（KUKAN）の Toban 連携で本人確認をすると、連携用リンクが発行されます。",
    retryHint: "KUKAN の Toban 連携から、連携用リンクを発行し直してください。",
    bindingPurpose:
      "KUKAN での登録や公開を Toban に記録するときに、この紐づけからウォレットが解決されます。",
  },
};

export function getConnectProvider(
  id: string | undefined,
): ConnectProvider | null {
  if (!id) return null;
  return Object.hasOwn(CONNECT_PROVIDERS, id) ? CONNECT_PROVIDERS[id] : null;
}

export type VerifierClaims = {
  provider: string;
  accountId: string;
  exp: number;
  iss: string;
};

/**
 * Read the JWT payload without verifying it — the identity Worker verifies.
 * Returns null unless the claims the page relies on are present.
 */
export function decodeVerifierClaims(token: string): VerifierClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const padded = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padding = "=".repeat((4 - (padded.length % 4)) % 4);
    const claims = JSON.parse(
      atob(padded + padding),
    ) as Partial<VerifierClaims>;
    if (
      typeof claims.provider !== "string" ||
      typeof claims.accountId !== "string" ||
      typeof claims.exp !== "number"
    ) {
      return null;
    }
    return claims as VerifierClaims;
  } catch {
    return null;
  }
}

/**
 * Claims of `token`, or null when it is missing, malformed, or minted for a
 * different provider than the page's (the identity Worker would reject it).
 */
export function claimsForProvider(
  token: string | null,
  providerId: string,
): VerifierClaims | null {
  const claims = token ? decodeVerifierClaims(token) : null;
  return claims?.provider === providerId ? claims : null;
}

/**
 * Accepts what the user pastes when they arrive without a token in the URL:
 * either the full link (…/connect/<provider>#token=<jwt> or ?token=<jwt>) or a
 * bare verifier_token JWT. Returns the extracted token, or null.
 */
export function extractVerifierToken(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const inUrl = trimmed.match(/[#&?]token=([^&\s]+)/);
  if (inUrl) {
    try {
      return decodeURIComponent(inUrl[1]);
    } catch {
      return inUrl[1];
    }
  }
  if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

/**
 * Messages for the identity Worker's stable `ConnectErrorCode`s. Codes not
 * listed fall back to a generic message in the page.
 */
export function connectErrorMessages(
  provider: ConnectProvider,
): Record<string, string> {
  return {
    invalid_body: "リクエスト形式が不正です。",
    unknown_provider: "未対応のプロバイダーです。",
    provider_mismatch: "プロバイダー指定が一致しません。",
    binding_expired: "署名の有効期限が切れています。再度お試しください。",
    verifier_token_hash_mismatch:
      "署名と verifier_token が一致しません。再度お試しください。",
    verifier_token_invalid: `verifier_token が無効です。${provider.retryHint}`,
    verifier_token_expired: `verifier_token の有効期限${
      provider.tokenLifetime ? ` (${provider.tokenLifetime})` : ""
    }が切れています。${provider.retryHint}`,
    account_id_mismatch: `署名に含まれる ${provider.label} アカウントが verifier_token と一致しません。`,
    wallet_mismatch:
      "署名したウォレットが指定アドレスと一致しません。同じウォレットでお試しください。",
    nonce_reused: "同じ署名が既に使用されています。再度お試しください。",
  };
}
