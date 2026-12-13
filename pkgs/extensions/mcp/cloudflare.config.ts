import { bindings, defineConfig } from "cf/config";

/**
 * Cloudflare config for the MCP Worker (read by `cf dev` / `cf deploy`).
 * Full runbook: DEPLOYMENT.md §6.
 *
 *   pnpm mcp deploy:sepolia   # → toban-mcp       (no --mode)
 *   pnpm mcp deploy:base      # → toban-mcp-base  (--mode base)
 *
 * SEPOLIA IS THE DEFAULT (no `--mode`), same convention as identity and
 * discord-bot. Any other mode than `base` throws, so a typo can never fall
 * through to a different Worker. Each mode declares every binding in full.
 *
 * Both modes live in the SAME Cloudflare account, separated by worker name and
 * by D1 (`toban-identity` / `toban-identity-base`), NOT by account. This worker
 * shares that D1 but owns only its own tables (`mcp_tokens`,
 * `used_mcp_auth_nonces`) and never touches the identity tables directly.
 *
 * DEPLOY ORDER: identity -> discord-bot -> mcp. This worker service-binds to
 * BOTH the identity worker (read-only identity resolution) and the discord-bot
 * (the CONFIRM adapter for propose tools) BY NAME, so both must already exist
 * or this deploy fails with Cloudflare error 10143.
 *
 * HATS_GRAPHQL_ENDPOINT is a plain var on Sepolia but a SECRET on Base (The
 * Graph Gateway URL embeds an API key), so it is deliberately absent from the
 * Base vars — a plain-text var would override the secret. Same as discord-bot.
 *
 * Secrets — set per Worker with
 * `cf workers secrets update <NAME> --worker <worker-name>` (local dev: `.dev.vars`):
 *   MCP_TOKEN_SECRET              - HMAC key behind /mcp's `tbn2` bearer
 *                                   tokens (src/auth.ts).
 *   MCP_INTERNAL_PROPOSE_SECRET   - shared secret sent to discord-bot's
 *                                   POST /internal/propose. MUST equal
 *                                   discord-bot's value for the same env.
 *   LOOKUP_READ_SECRET            - shared secret for identity /api/lookup
 *                                   auth. MUST equal identity's AND
 *                                   discord-bot's value for the same env.
 *   RPC_URL                       - chain RPC (embeds the Alchemy key).
 *   GOLDSKY_API_KEY (base)        - Base only: Goldsky project API token for
 *                                   the private GOLDSKY_GRAPHQL_ENDPOINT.
 *   HATS_GRAPHQL_ENDPOINT (base)  - Base only: see above.
 */
export default defineConfig((ctx) => {
  switch (ctx.mode) {
    case undefined:
    case "sepolia":
      return {
        worker: {
          name: "toban-mcp",
          compatibilityDate: "2026-01-01",
          compatibilityFlags: ["nodejs_compat"],
          entrypoint: "src/worker.ts",
          observability: { enabled: true, headSamplingRate: 1 },
          env: {
            DB: bindings.d1({
              name: "toban-identity",
              id: "6332ba44-8dfe-44c5-8baa-356763b4c7bf",
            }),
            IDENTITY: bindings.worker({ worker: "toban-identity" }),
            CONFIRM: bindings.worker({ worker: "toban-discord-bot" }),
            GOLDSKY_GRAPHQL_ENDPOINT: bindings.text(
              "https://api.goldsky.com/api/public/project_cm5nv64onnxxz01wf8smdgk1e/subgraphs/toban-sepolia/1.0.3/gn",
            ),
            HATS_GRAPHQL_ENDPOINT: bindings.text(
              "https://api.goldsky.com/api/public/project_cm5nv64onnxxz01wf8smdgk1e/subgraphs/hats-v1-sepolia/1.0.0/gn",
            ),
            TOBAN_FRONTEND_URL: bindings.text("http://localhost:5173"),
            CHAIN_ID: bindings.text("11155111"),
            TURNKEY_BOT_SIGNER_ADDRESS: bindings.text(
              "0xae4E13De7C14Dff7ff296De69cADf3A7F5208461",
            ),
          },
        },
      };
    case "base":
      return {
        worker: {
          name: "toban-mcp-base",
          compatibilityDate: "2026-01-01",
          compatibilityFlags: ["nodejs_compat"],
          entrypoint: "src/worker.ts",
          observability: { enabled: true, headSamplingRate: 1 },
          env: {
            DB: bindings.d1({
              name: "toban-identity-base",
              id: "bf40df4f-9e12-48bf-9a80-ef90027d0ba7",
            }),
            IDENTITY: bindings.worker({ worker: "toban-identity-base" }),
            CONFIRM: bindings.worker({ worker: "toban-discord-bot-base" }),
            // Private endpoint: the public one rate-limits Workers' shared
            // egress into constant 429s. Requires the GOLDSKY_API_KEY secret.
            GOLDSKY_GRAPHQL_ENDPOINT: bindings.text(
              "https://api.goldsky.com/api/private/project_cm4r39viziqcd01wo6y96c1r6/subgraphs/toban-base/0.0.1/gn",
            ),
            // HATS_GRAPHQL_ENDPOINT is a secret on Base — see the header.
            TOBAN_FRONTEND_URL: bindings.text("https://toban.xyz"),
            CHAIN_ID: bindings.text("8453"),
            TURNKEY_BOT_SIGNER_ADDRESS: bindings.text(
              "0x686B0B99768DE8EA34f63E890f7b9a2b7586D6e0",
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
