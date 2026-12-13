/**
 * Worker bindings: Cloudflare Workers env shape.
 *
 * Whether a field is a Workers Secret or a plain var (`bindings.text()`) is NOT inferable
 * from its name: `RPC_URL` embeds an Alchemy key and `HATS_GRAPHQL_ENDPOINT`
 * embeds a Graph key on Base, so both are Secrets despite the plain names.
 * The authoritative split is the secrets list in the header of
 * `cloudflare.config.ts` and the table in `DEPLOYMENT.md` §6-2. A plain var
 * **overrides** a Secret of the same name at deploy time, so never declare a
 * Secret's name in a mode's `env`.
 *
 * NOTE: This Worker holds NO Ethereum private key. The bot's signing key
 * lives in Turnkey's TEE; the Worker only holds the Turnkey API stamper
 * credentials (which are guarded by Turnkey's policy engine).
 */
export interface Env {
  // -- bindings -----------------------------------------------------------
  /** D1 database shared with @toban/identity for cross-extension lookups. */
  DB: D1Database;
  /**
   * Service binding to the @toban/identity Worker. Use `IDENTITY.fetch(...)`
   * instead of `fetch(IDENTITY_WORKER_URL/...)` — Cloudflare blocks
   * same-account workers.dev cross-Worker fetches (error 1042).
   */
  IDENTITY: Fetcher;

  // -- public vars --------------------------------------------------------
  /**
   * Goldsky subgraph endpoint for the chain in `CHAIN_ID`. Used to look up
   * a workspace's current ThanksToken address from its tree id (the bot
   * never hardcodes a single token address — each workspace can switch
   * implementations independently, see `BigBang.switchThanksToken`).
   */
  GOLDSKY_GRAPHQL_ENDPOINT: string;
  /**
   * Goldsky Hats Protocol subgraph endpoint for the same chain. /thx
   * combines the Toban subgraph's FractionToken balances with the
   * Hats subgraph's "hats this wallet wears" to build the role-context
   * array for `mintFrom`. Freshly-minted hats may not yet be reflected
   * in the Toban subgraph's auto-share-mint indexing, so the Hats path
   * is the authoritative "I'm wearing this" signal.
   */
  HATS_GRAPHQL_ENDPOINT: string;
  /** Public frontend URL; used to construct `/connect/discord?token=...`. */
  TOBAN_FRONTEND_URL: string;
  /**
   * This Worker's own public URL — used as Discord OAuth `redirect_uri`
   * (must exactly match the URL registered in the Discord Developer
   * Portal's OAuth Redirects). Required by /toban-link when handing off
   * the install URL.
   */
  BOT_WORKER_URL: string;
  /** JSON-RPC endpoint (Base mainnet by default). */
  RPC_URL: string;
  /** EVM chain id as a string (e.g. "8453"). */
  CHAIN_ID: string;

  // -- secrets ------------------------------------------------------------
  /**
   * Goldsky project API token, sent as `Authorization: Bearer` to
   * `GOLDSKY_GRAPHQL_ENDPOINT` only. Required when that endpoint is a
   * `/api/private/` URL (Base): Goldsky's public endpoint rate-limits
   * requests from Workers' shared egress into constant 429s. Unset → no
   * header, which is what the public endpoint (Sepolia) expects.
   */
  GOLDSKY_API_KEY?: string;
  /**
   * Shared secret gating `POST /internal/propose` (header
   * `x-toban-mcp-propose-secret`). This route is meant to be reached only
   * via `@toban/mcp`'s `CONFIRM` service binding, but a service binding
   * does not stop the same route from also being reachable at this
   * Worker's public URL — this secret is what actually closes that off.
   * MUST equal `@toban/mcp`'s value for the same environment. See
   * `src/internal/propose.ts`.
   *
   * `MCP_TOKEN_SECRET` used to live here (guild-scoped `tbn1` bearer
   * tokens); it moved to `@toban/mcp` along with the MCP endpoint itself —
   * see `docs/mcp-extraction.md` §8.
   */
  MCP_INTERNAL_PROPOSE_SECRET?: string;
  /**
   * Ethereum mainnet JSON-RPC endpoint, used only for ENS resolution
   * (ENS records live on mainnet regardless of the chain the bot's
   * `mintFrom` runs on). Optional — when unset, /thx rejects ENS-form
   * recipients with a clear error.
   */
  MAINNET_RPC_URL?: string;
  /** Turnkey HTTP API base URL (e.g. https://api.turnkey.com). */
  TURNKEY_API_BASE_URL: string;
  /**
   * Turnkey organization id that owns the bot signing key. One organization
   * serves both chains — Sepolia and Base are separated by signing key and by
   * a per-chain policy, not by sub-organization.
   */
  TURNKEY_ORGANIZATION_ID: string;
  /**
   * Ethereum address of the Turnkey-managed bot signer. Used as the
   * `spender` argument for `mintAllowance` lookups and tx `from` field.
   */
  TURNKEY_BOT_SIGNER_ADDRESS: string;
  /**
   * @toban/identity Worker URL. Used for cross-Worker `/api/lookup`
   * calls to resolve `(provider, accountId) -> wallet`. The two Workers
   * share the same D1, but going through the HTTP API keeps the
   * dependency direction explicit and lets identity own its schema.
   */
  IDENTITY_WORKER_URL: string;

  // -- secrets ------------------------------------------------------------
  DISCORD_PUBLIC_KEY: string;
  DISCORD_BOT_TOKEN: string;
  DISCORD_APP_ID: string;
  DISCORD_CLIENT_SECRET: string;
  /**
   * Turnkey API stamper public key: P-256 **compressed** hex, 66 chars
   * starting `02`/`03` — exactly what `turnkey generate api-key` writes to
   * `<key-name>.public`. Turnkey rejects the uncompressed form.
   */
  TURNKEY_API_PUBLIC_KEY: string;
  /**
   * Turnkey API stamper private key. The CLI writes `<64-hex>:p256` to
   * `<key-name>.private`; strip the `:p256` suffix before storing it here.
   * `importStamperKey` accepts exactly-64-hex (optionally `0x`-prefixed) or a
   * PKCS#8 PEM — the `:p256` form matches neither.
   */
  TURNKEY_API_PRIVATE_KEY: string;
  /** ES256 private key (PEM PKCS8) used to sign verifier_token JWTs. */
  VERIFIER_PRIVATE_KEY: string;
  /** HMAC secret for the short-lived OAuth install state JWT. */
  INSTALL_STATE_SECRET: string;
  /**
   * Shared secret sent to the identity Worker on every `POST /api/platform-link`
   * call (header `x-toban-platform-link-secret`). The identity Worker
   * rejects unauthenticated writes — leaving this unset will break
   * `/toban-link` and the OAuth install callback.
   */
  PLATFORM_LINK_WRITE_SECRET: string;
  /**
   * Shared secret sent to the identity Worker on every `GET /api/lookup`
   * call (header `x-toban-lookup-secret`). The identity Worker rejects
   * unauthenticated lookups — leaving this unset breaks identity
   * resolution for `/thx` and `/balance`.
   */
  LOOKUP_READ_SECRET: string;
}
