import { bindings, defineConfig } from "cf/config";

/**
 * Cloudflare config for the discord-bot Worker (read by `cf dev` / `cf deploy`).
 * Full runbook: DEPLOYMENT.md §6.
 *
 *   pnpm discord-bot deploy:sepolia   # → toban-discord-bot       (no --mode)
 *   pnpm discord-bot deploy:base      # → toban-discord-bot-base  (--mode base)
 *
 * SEPOLIA IS THE DEFAULT (no `--mode`): both the `cf dev` default AND the
 * deployed Sepolia staging worker, which service-binds to `toban-identity`.
 * Any other mode than `base` throws, so a typo can never fall through to a
 * different Worker. Each mode declares every binding in full — nothing is
 * inherited between modes.
 *
 * Both modes live in the SAME Cloudflare account, separated by worker name and
 * by D1 (`toban-identity` / `toban-identity-base`, shared with identity and
 * mcp — keep the ids identical), NOT by account.
 *
 * Workers Logs (`observability`) persists console.* output and uncaught
 * exceptions; read it in the dashboard or with
 * `cf observability tail --worker <worker-name>`.
 *
 * Hats subgraph differs by chain: Sepolia uses our own keyless Goldsky
 * deployment (a plain var below). On Base it is Hats Protocol's official
 * subgraph on The Graph Gateway, whose URL embeds an API key, so it is a
 * SECRET there and is deliberately absent from the Base vars — a plain-text
 * var would override the secret at deploy time
 * (docs/deploy-base-production.md §1). Mirrors the frontend
 * (utils/apollo.ts: gateway.thegraph.com/.../id/FWeAqrp36QYqv9gDWLwr...).
 *
 * Secrets — set per Worker with
 * `cf workers secrets update <NAME> --worker <worker-name>` (local dev: `.dev.vars`):
 *   DISCORD_PUBLIC_KEY            - Discord interactions Ed25519 public key (hex)
 *   DISCORD_BOT_TOKEN             - Discord bot token (REST: register commands,
 *                                   send followups)
 *   DISCORD_APP_ID                - Discord application id
 *   DISCORD_CLIENT_SECRET         - OAuth bot-install callback
 *   TURNKEY_API_PUBLIC_KEY        - Turnkey API stamper public key (P-256, hex)
 *   TURNKEY_API_PRIVATE_KEY       - Turnkey API stamper private key. `turnkey
 *                                   generate api-key` writes `<64hex>:p256`;
 *                                   strip the `:p256` suffix. (PKCS8 PEM also
 *                                   works, but the CLI never emits it.)
 *   VERIFIER_PRIVATE_KEY          - ES256 (P-256) private key for verifier_token
 *                                   JWT signing (PEM PKCS8). Identity worker
 *                                   holds the matching public key.
 *   INSTALL_STATE_SECRET          - HMAC secret for OAuth install state JWT
 *   MCP_INTERNAL_PROPOSE_SECRET   - shared secret gating POST /internal/propose
 *                                   (header x-toban-mcp-propose-secret). MUST
 *                                   equal @toban/mcp's value (same env). See
 *                                   src/internal/propose.ts. (MCP_TOKEN_SECRET
 *                                   moved to @toban/mcp; this worker no longer
 *                                   reads it.)
 *   LOOKUP_READ_SECRET            - shared secret for identity /api/lookup auth.
 *                                   MUST equal the identity worker's value (same
 *                                   env), else lookups return 401 unauthorized.
 *   PLATFORM_LINK_WRITE_SECRET    - shared secret for identity /api/platform-link
 *                                   writes + install-state. MUST equal the
 *                                   identity worker's value (same env).
 *   RPC_URL                       - chain RPC (embeds the Alchemy key) for every
 *                                   env; never a plain var.
 *   GOLDSKY_API_KEY (base)        - Base only: Goldsky project API token for the
 *                                   private GOLDSKY_GRAPHQL_ENDPOINT. Sent to
 *                                   Goldsky only, never to the Hats endpoint.
 *   HATS_GRAPHQL_ENDPOINT (base)  - Base only: The Graph Gateway URL (embeds an
 *                                   API key). See above.
 */
export default defineConfig((ctx) => {
  switch (ctx.mode) {
    case undefined:
    case "sepolia":
      return {
        worker: {
          name: "toban-discord-bot",
          compatibilityDate: "2026-01-01",
          compatibilityFlags: ["nodejs_compat"],
          entrypoint: "src/index.ts",
          observability: { enabled: true, headSamplingRate: 1 },
          env: {
            DB: bindings.d1({
              name: "toban-identity",
              id: "6332ba44-8dfe-44c5-8baa-356763b4c7bf",
            }),
            IDENTITY: bindings.worker({ worker: "toban-identity" }),
            GOLDSKY_GRAPHQL_ENDPOINT: bindings.text(
              "https://api.goldsky.com/api/public/project_cm5nv64onnxxz01wf8smdgk1e/subgraphs/toban-sepolia/1.0.3/gn",
            ),
            HATS_GRAPHQL_ENDPOINT: bindings.text(
              "https://api.goldsky.com/api/public/project_cm5nv64onnxxz01wf8smdgk1e/subgraphs/hats-v1-sepolia/1.0.0/gn",
            ),
            TOBAN_FRONTEND_URL: bindings.text("http://localhost:5173"),
            BOT_WORKER_URL: bindings.text(
              "https://toban-discord-bot.kawabeyuki23.workers.dev",
            ),
            CHAIN_ID: bindings.text("11155111"),
            MAINNET_RPC_URL: bindings.text("https://rpc.ankr.com/eth"),
            TURNKEY_API_BASE_URL: bindings.text("https://api.turnkey.com"),
            TURNKEY_ORGANIZATION_ID: bindings.text(
              "24cfae8c-aae0-4341-8492-295057f66bac",
            ),
            TURNKEY_BOT_SIGNER_ADDRESS: bindings.text(
              "0xae4E13De7C14Dff7ff296De69cADf3A7F5208461",
            ),
            IDENTITY_WORKER_URL: bindings.text(
              "https://toban-identity.kawabeyuki23.workers.dev",
            ),
          },
        },
      };
    case "base":
      return {
        worker: {
          name: "toban-discord-bot-base",
          compatibilityDate: "2026-01-01",
          compatibilityFlags: ["nodejs_compat"],
          entrypoint: "src/index.ts",
          observability: { enabled: true, headSamplingRate: 1 },
          env: {
            DB: bindings.d1({
              name: "toban-identity-base",
              id: "bf40df4f-9e12-48bf-9a80-ef90027d0ba7",
            }),
            IDENTITY: bindings.worker({ worker: "toban-identity-base" }),
            // Private endpoint: the public one rate-limits Workers' shared
            // egress into constant 429s. Requires the GOLDSKY_API_KEY secret.
            GOLDSKY_GRAPHQL_ENDPOINT: bindings.text(
              "https://api.goldsky.com/api/private/project_cm4r39viziqcd01wo6y96c1r6/subgraphs/toban-base/0.0.1/gn",
            ),
            // HATS_GRAPHQL_ENDPOINT is a secret on Base — see the header.
            TOBAN_FRONTEND_URL: bindings.text("https://toban.xyz"),
            BOT_WORKER_URL: bindings.text(
              "https://toban-discord-bot-base.kawabeyuki23.workers.dev",
            ),
            CHAIN_ID: bindings.text("8453"),
            MAINNET_RPC_URL: bindings.text("https://rpc.ankr.com/eth"),
            TURNKEY_API_BASE_URL: bindings.text("https://api.turnkey.com"),
            TURNKEY_ORGANIZATION_ID: bindings.text(
              "24cfae8c-aae0-4341-8492-295057f66bac",
            ),
            TURNKEY_BOT_SIGNER_ADDRESS: bindings.text(
              "0x686B0B99768DE8EA34f63E890f7b9a2b7586D6e0",
            ),
            IDENTITY_WORKER_URL: bindings.text(
              "https://toban-identity-base.kawabeyuki23.workers.dev",
            ),
          },
        },
      };
    default:
      throw new Error(
        `Unknown mode "${ctx.mode}". Use no --mode (Sepolia) or --mode base.`,
      );
  }
});
