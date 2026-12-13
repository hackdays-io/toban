import { bindings, defineConfig } from "cf/config";

/**
 * Cloudflare config for the identity Worker (read by `cf dev` / `cf deploy`).
 * Full runbook: DEPLOYMENT.md §6.
 *
 *   pnpm identity deploy:sepolia   # → toban-identity       (no --mode)
 *   pnpm identity deploy:base      # → toban-identity-base  (--mode base)
 *
 * SEPOLIA IS THE DEFAULT (no `--mode`), which is what the discord-bot's
 * Sepolia `IDENTITY` service binding points at. Any other mode than `base`
 * throws, so a typo can never fall through to a different Worker.
 *
 * DEPLOY THIS WORKER BEFORE THE DISCORD BOT: the bot service-binds to it by
 * name, and deploying the bot against a missing identity worker fails with
 * Cloudflare error 10143 ("Worker not found").
 *
 * Both modes live in the SAME Cloudflare account, separated by worker name and
 * by D1 (`toban-identity` / `toban-identity-base`). Base has its OWN D1:
 * platform_links maps guild -> treeId, and a treeId only exists on one chain,
 * so sharing one DB would let Sepolia test links collide with Base production.
 * The D1 ids are shared with discord-bot and mcp — keep them identical.
 *
 * This worker has no plain-text vars: everything it needs is a secret, set per
 * Worker with `cf workers secrets update <NAME> --worker <worker-name>` (local
 * dev: `.dev.vars`).
 *   DISCORD_BOT_VERIFIER_PUBLIC_KEY  - ES256 SPKI PEM matching the discord-bot
 *                                      worker's VERIFIER_PRIVATE_KEY (same env).
 *   KUKAN_VERIFIER_PUBLIC_KEY        - ES256 SPKI PEM of the ryuiki-opendata
 *                                      toban-bridge (`kukan` provider). Unset →
 *                                      `kukan` connects fail verifier_token_invalid.
 *   KUKAN_VERIFIER_ISSUER            - optional; `iss` of the bridge's JWT.
 *                                      Default "kukan-toban-bridge".
 *   RPC_URL                          - Sepolia/Base RPC for EIP-1271 / ERC-6492
 *                                      smart-wallet signature verification on
 *                                      /api/connect (must match the env's chain).
 *   LOOKUP_READ_SECRET               - shared secret gating /api/lookup. MUST
 *                                      equal the discord-bot worker's value
 *                                      (same env), else lookups return 401.
 *   PLATFORM_LINK_WRITE_SECRET       - shared secret gating /api/platform-link
 *                                      writes + install-state claim. MUST equal
 *                                      the discord-bot worker's value (same env).
 */
export default defineConfig((ctx) => {
  switch (ctx.mode) {
    case undefined:
    case "sepolia":
      return {
        worker: {
          name: "toban-identity",
          compatibilityDate: "2026-01-01",
          compatibilityFlags: ["nodejs_compat"],
          entrypoint: "src/worker.ts",
          env: {
            DB: bindings.d1({
              name: "toban-identity",
              id: "6332ba44-8dfe-44c5-8baa-356763b4c7bf",
            }),
          },
        },
      };
    case "base":
      return {
        worker: {
          name: "toban-identity-base",
          compatibilityDate: "2026-01-01",
          compatibilityFlags: ["nodejs_compat"],
          entrypoint: "src/worker.ts",
          env: {
            DB: bindings.d1({
              name: "toban-identity-base",
              id: "bf40df4f-9e12-48bf-9a80-ef90027d0ba7",
            }),
          },
        },
      };
    default:
      throw new Error(
        `Unknown mode "${ctx.mode}". Use no --mode (Sepolia) or --mode base.`,
      );
  }
});
