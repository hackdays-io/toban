import { usePrivy } from "@privy-io/react-auth";
import { useQuery } from "@tanstack/react-query";
// EIP-712 IdentityBinding boundary contract — imported from the single
// source of truth in `@toban/identity` rather than redeclared, so a field
// reorder / domain-version bump there can't silently desync this signer
// (which would make every /api/connect fail with wallet_mismatch).
import {
  IDENTITY_BINDING_DOMAIN_NAME,
  IDENTITY_BINDING_DOMAIN_VERSION,
  IDENTITY_BINDING_PRIMARY_TYPE,
  IDENTITY_BINDING_TYPES,
} from "@toban/identity/eip712";
import { currentChain } from "hooks/useViem";
import { useActiveWallet } from "hooks/useWallet";
import { type FC, useEffect, useMemo, useState } from "react";
import { SiDiscord } from "react-icons/si";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { type Address, type Hex, bytesToHex } from "viem";
import { PageContainer } from "~/components/layout/PageContainer";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { Heading } from "~/components/ui/heading";
import { Icon } from "~/components/ui/icon";
import { Textarea } from "~/components/ui/textarea";
import { Typography } from "~/components/ui/typography";
import { withBigIntJSON } from "~/lib/bigint-json";
import {
  type ConnectProvider,
  claimsForProvider,
  connectErrorMessages,
  extractVerifierToken,
  getConnectProvider,
} from "~/lib/connect-providers";

// Brand marks for providers that have one. Others render without an icon.
const PROVIDER_ICONS: Record<
  string,
  { Icon: FC<{ size?: number; className?: string }>; className: string }
> = {
  discord: { Icon: SiDiscord, className: "text-[#5865F2]" },
};

// `meta` runs server-side too — the no-referrer policy is rendered into
// the initial HTML so the browser doesn't even produce a Referer for the
// first navigation off this page (e.g. while it's still showing the
// fragment).
export const meta = () => [{ name: "referrer", content: "no-referrer" }];

/**
 * Read the verifier_token from the URL fragment (`#token=<jwt>`) on the
 * client. The fragment is never sent to any server and is not retained
 * by Referer headers, which makes it the right transport for a bearer
 * credential. After the first read we strip the fragment from the
 * address bar so screenshots / shoulder-surfing don't expose it either.
 *
 * SSR has no `window`, so we return null on the first render and let
 * the effect populate it. The page already gates render behind `token`
 * and `claims` checks so a single-render delay is harmless.
 */
function useVerifierTokenFromHash(): string | null {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const hash = window.location.hash;
    if (!hash) return;
    const m = hash.replace(/^#/, "").match(/(?:^|&)token=([^&]+)/);
    if (!m) return;
    setToken(decodeURIComponent(m[1]));
    // Strip the fragment from the address bar; keeps the path + query.
    const url = `${window.location.pathname}${window.location.search}`;
    window.history.replaceState(null, "", url);
  }, []);
  return token;
}

const ConnectProviderPage: FC = () => {
  const { provider: providerId } = useParams();
  const provider = getConnectProvider(providerId);
  if (!provider) {
    return (
      <PageContainer className="flex flex-col gap-6 pt-8 pb-12 md:pt-12">
        <Heading variant="h2" level={1}>
          外部サービス連携
        </Heading>
        <Card>
          <CardContent>
            <Typography variant="body" tone="danger">
              未対応の連携先です。リンクをもう一度確認してください。
            </Typography>
          </CardContent>
        </Card>
      </PageContainer>
    );
  }
  return <ConnectFlow key={provider.id} provider={provider} />;
};

const ConnectFlow: FC<{ provider: ConnectProvider }> = ({ provider }) => {
  const errorMessages = useMemo(
    () => connectErrorMessages(provider),
    [provider],
  );
  const providerIcon = PROVIDER_ICONS[provider.id];
  const [params] = useSearchParams();
  // Token now rides in the URL fragment to avoid browser-history /
  // Referer / server-log leakage. `?token=` is still parsed as a
  // soft-deprecated fallback so existing in-flight DMs keep working;
  // remove once /toban-setup's previous link format is no longer in
  // the wild.
  const tokenFromHash = useVerifierTokenFromHash();
  const tokenFromQuery = params.get("token");
  // Fallback for in-app entry points (e.g. a member's own profile) that link
  // here but can't carry the verifier_token: the user pastes the DM link or the
  // token itself and we promote it to the active token via `manualToken`.
  const [manualToken, setManualToken] = useState<string | null>(null);
  const token = tokenFromHash ?? tokenFromQuery ?? manualToken;
  const treeId = params.get("treeId");

  const [pasteValue, setPasteValue] = useState("");
  const [pasteError, setPasteError] = useState(false);

  const claims = useMemo(
    () => claimsForProvider(token, provider.id),
    [token, provider.id],
  );
  const tokenExpired = useMemo(() => {
    if (!claims) return false;
    return Math.floor(Date.now() / 1000) >= claims.exp;
  }, [claims]);

  const { ready, authenticated, login } = usePrivy();
  const { wallet } = useActiveWallet();
  const navigate = useNavigate();

  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  // "rebindIntent" lets the user explicitly opt into overwriting an existing
  // (different-wallet) binding. Default: show a confirmation step so we don't
  // silently move the binding off the previously bound wallet.
  const [rebindIntent, setRebindIntent] = useState(false);

  const identityWorkerUrl = import.meta.env.VITE_IDENTITY_WORKER_URL as
    | string
    | undefined;

  const existingBindingQuery = useQuery({
    queryKey: [
      "identity-lookup",
      provider.id,
      claims?.accountId,
      identityWorkerUrl,
      // include token so changing it re-runs the query — the lookup
      // requires the verifier_token bearer.
      token,
    ],
    enabled: !!claims?.accountId && !!identityWorkerUrl && !!token,
    queryFn: async (): Promise<{ wallet: Address } | null> => {
      if (!claims?.accountId || !identityWorkerUrl || !token) return null;
      const url = `${identityWorkerUrl.replace(/\/$/, "")}/api/lookup?provider=${encodeURIComponent(provider.id)}&account_id=${encodeURIComponent(
        claims.accountId,
      )}`;
      // The identity worker requires either the server-only shared
      // secret or a verifier_token bearer whose accountId matches the
      // lookup. From the browser we use the latter: the same JWT the
      // user opened the page with proves they own this account, so
      // looking up its bound wallet is a no-op disclosure.
      const res = await fetch(url, {
        headers: { authorization: `Bearer ${token}` },
      });
      if (res.status === 404) return null;
      if (!res.ok) {
        throw new Error(`identity lookup failed: ${res.status}`);
      }
      return (await res.json()) as { wallet: Address };
    },
  });

  const boundWallet = existingBindingQuery.data?.wallet;
  const currentWallet = wallet?.account?.address as Address | undefined;
  const sameWalletAsBound = useMemo(() => {
    if (!boundWallet || !currentWallet) return false;
    return boundWallet.toLowerCase() === currentWallet.toLowerCase();
  }, [boundWallet, currentWallet]);

  const onSubmit = async () => {
    if (!token || !claims || !wallet?.account?.address) return;
    setSubmitting(true);
    setErrorCode(null);

    try {
      const nonceBytes = new Uint8Array(32);
      crypto.getRandomValues(nonceBytes);
      const nonce = bytesToHex(nonceBytes);
      const { hashVerifierToken } = await import("@toban/identity/eip712/hash");
      const verifierTokenHash = hashVerifierToken(token);
      const expires = BigInt(Math.floor(Date.now() / 1000) + 30 * 60);
      const walletAddress = wallet.account.address as Address;

      const message = {
        wallet: walletAddress,
        provider: provider.id,
        accountId: claims.accountId,
        verifierTokenHash,
        expires,
        nonce,
      };
      const domain = {
        name: IDENTITY_BINDING_DOMAIN_NAME,
        version: IDENTITY_BINDING_DOMAIN_VERSION,
        chainId: currentChain.id,
      } as const;

      const signature = (await withBigIntJSON(() =>
        wallet.signTypedData({
          account: walletAddress,
          domain,
          types: IDENTITY_BINDING_TYPES,
          primaryType: IDENTITY_BINDING_PRIMARY_TYPE,
          message,
        }),
      )) as Hex;

      const identityUrl = import.meta.env.VITE_IDENTITY_WORKER_URL as
        | string
        | undefined;
      if (!identityUrl) {
        throw new Error("VITE_IDENTITY_WORKER_URL is not configured");
      }

      const res = await fetch(`${identityUrl.replace(/\/$/, "")}/api/connect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: provider.id,
          verifier_token: token,
          identity_binding: {
            typedData: {
              domain,
              types: IDENTITY_BINDING_TYPES,
              primaryType: IDENTITY_BINDING_PRIMARY_TYPE,
              // `expires` is a uint256 bigint. JSON can't serialize bigint and
              // we no longer globally patch BigInt.prototype.toJSON (#15), so
              // send it as a decimal string — the worker accepts string and
              // normalises via BigInt(), and uint256 hashing is value-based so
              // the recovered signer is unchanged.
              message: { ...message, expires: expires.toString() },
            },
            signature,
          },
        }),
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        setErrorCode(body.error ?? "unknown");
        toast.error(
          errorMessages[body.error ?? ""] ??
            `連携に失敗しました (${res.status})`,
        );
        return;
      }

      setDone(true);
      setRebindIntent(false);
      await existingBindingQuery.refetch();
      toast.success(`${provider.label} を連携しました`);
    } catch (e) {
      console.error(e);
      const message = e instanceof Error ? e.message : "unknown error";
      setErrorCode("client_error");
      toast.error(`署名に失敗しました: ${message}`);
    } finally {
      setSubmitting(false);
    }
  };

  if (!token) {
    return (
      <PageContainer className="flex flex-col gap-6 pt-8 pb-12 md:pt-12">
        <header className="flex flex-col gap-1">
          <Typography variant="bodySm" tone="secondary">
            外部サービス連携
          </Typography>
          <Heading variant="h2" level={1}>
            {provider.label} を連携
          </Heading>
        </header>
        <Card>
          <CardContent className="flex flex-col gap-4">
            <Typography variant="bodySm" tone="secondary">
              {provider.howToGetLink}
              そのリンクを開くと、この画面に自動で読み込まれます。
            </Typography>
            <Typography variant="bodySm" tone="secondary">
              手動で進める場合は、届いたリンク（または token
              文字列）を下に貼り付けてください。
            </Typography>
            <Textarea
              rows={3}
              placeholder={`https://…/connect/${provider.id}#token=… または token 文字列`}
              value={pasteValue}
              onChange={(e) => {
                setPasteValue(e.target.value);
                if (pasteError) setPasteError(false);
              }}
            />
            {pasteError && (
              <Typography variant="caption" tone="danger">
                token
                を読み取れませんでした。届いたリンクをそのまま貼り付けてください。
              </Typography>
            )}
            <Button
              full
              disabled={!pasteValue.trim()}
              onClick={() => {
                const extracted = extractVerifierToken(pasteValue);
                if (!extracted) {
                  setPasteError(true);
                  return;
                }
                setManualToken(extracted);
                setPasteError(false);
              }}
            >
              続ける
              <Icon name="arrow-right" size={18} />
            </Button>
          </CardContent>
        </Card>
      </PageContainer>
    );
  }

  if (!claims) {
    return (
      <PageContainer className="flex flex-col gap-6 pt-8 pb-12 md:pt-12">
        <Heading variant="h2" level={1}>
          {provider.label} を連携
        </Heading>
        <Card>
          <CardContent>
            <Typography variant="body" tone="danger">
              verifier_token の形式が不正です。{provider.retryHint}
            </Typography>
          </CardContent>
        </Card>
      </PageContainer>
    );
  }

  return (
    <PageContainer className="flex flex-col gap-6 pt-8 pb-12 md:pt-12">
      <header className="flex flex-col gap-1">
        <Typography variant="bodySm" tone="secondary">
          外部サービス連携
        </Typography>
        <Heading variant="h2" level={1}>
          {provider.label} を連携
        </Heading>
      </header>

      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            {providerIcon && (
              <providerIcon.Icon size={28} className={providerIcon.className} />
            )}
            <div className="flex flex-col">
              <Typography variant="bodySm" tone="secondary">
                {provider.accountIdLabel}
              </Typography>
              <Typography variant="body" weight="bold">
                {claims.accountId}
              </Typography>
            </div>
          </div>

          {boundWallet && (
            <div className="flex flex-col gap-1 rounded-md border bg-muted/30 p-3">
              <Typography variant="bodySm" tone="secondary">
                既に連携済みのウォレット
              </Typography>
              <Typography variant="mono" weight="bold">
                {boundWallet}
              </Typography>
            </div>
          )}

          <Typography variant="bodySm" tone="secondary">
            このウォレットを上記の {provider.label} アカウントに紐づけます。
            {provider.bindingPurpose}
          </Typography>

          {tokenExpired && (
            <Typography variant="bodySm" tone="danger">
              verifier_token の有効期限が切れています。{provider.retryHint}
            </Typography>
          )}

          {done ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Icon name="check" />
                <Typography variant="body" weight="bold" tone="success">
                  連携が完了しました
                </Typography>
              </div>
              <NextStep provider={provider} treeId={treeId} />
            </div>
          ) : !ready || existingBindingQuery.isLoading ? (
            <Button full disabled>
              読み込み中…
            </Button>
          ) : !authenticated || !wallet?.account?.address ? (
            <Button full onClick={login} disabled={tokenExpired}>
              <Icon name="wallet" size={18} />
              ウォレットを接続
            </Button>
          ) : sameWalletAsBound && !rebindIntent ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Icon name="check" />
                <Typography variant="body" weight="bold" tone="success">
                  このウォレットで既に連携されています
                </Typography>
              </div>
              <Typography variant="bodySm" tone="secondary">
                追加の操作は不要です。
              </Typography>
              <NextStep provider={provider} treeId={treeId} />
              <Button
                variant="ghost"
                onClick={() => setRebindIntent(true)}
                disabled={tokenExpired}
              >
                同じウォレットで再連携 (上書き)
              </Button>
            </div>
          ) : boundWallet && !sameWalletAsBound && !rebindIntent ? (
            <div className="flex flex-col gap-3">
              <Typography variant="body" tone="danger" weight="bold">
                別のウォレットに連携されています
              </Typography>
              <Typography variant="bodySm" tone="secondary">
                この {provider.label}{" "}
                アカウントは上記のウォレットに紐づいています。今ログイン中の{" "}
                <code>{currentWallet}</code>{" "}
                に切替えると、紐づけが新しいウォレットに移ります。
                {provider.rebindNote}
              </Typography>
              <Button
                variant="danger"
                onClick={() => setRebindIntent(true)}
                disabled={tokenExpired}
              >
                このウォレットに切替える
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  navigate(
                    treeId && provider.nextStep
                      ? provider.nextStep.path(treeId)
                      : treeId
                        ? `/${encodeURIComponent(treeId)}`
                        : "/",
                  );
                }}
              >
                切替えずに戻る
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Typography variant="bodySm" tone="secondary">
                署名するウォレット: {wallet.account.address}
              </Typography>
              <Button
                full
                onClick={onSubmit}
                disabled={tokenExpired}
                loading={submitting}
                loadingText="署名中…"
              >
                署名して連携
              </Button>
              {errorCode && !errorMessages[errorCode] && (
                <Typography variant="caption" tone="danger">
                  エラーコード: {errorCode}
                </Typography>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </PageContainer>
  );
};

/** The provider's follow-up step (e.g. Discord bot mint allowance), if any. */
const NextStep: FC<{ provider: ConnectProvider; treeId: string | null }> = ({
  provider,
  treeId,
}) => {
  const navigate = useNavigate();
  const step = provider.nextStep;
  if (!step) return null;
  return (
    <>
      <Typography variant="bodySm" tone="secondary">
        次に {step.description}
      </Typography>
      <Button
        full
        disabled={!treeId}
        onClick={() => {
          if (treeId) navigate(step.path(treeId));
        }}
      >
        {step.buttonLabel}
        <Icon name="arrow-right" size={18} />
      </Button>
      {!treeId && (
        <Typography variant="caption" tone="secondary">
          ワークスペース指定が無いため、トップから手動で開いてください (
          {decodeURIComponent(step.path("<treeId>"))})。
        </Typography>
      )}
    </>
  );
};

export default ConnectProviderPage;
