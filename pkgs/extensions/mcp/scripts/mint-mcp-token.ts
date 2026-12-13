#!/usr/bin/env tsx
/**
 * Operator escape hatch: mint an MCP token without going through the
 * self-service `/api/mcp-tokens` flow (`docs/mcp-extraction.md` §5).
 *
 * Use this when the frontend is down, or when issuing a token to someone who
 * does not yet hold the workspace's operator/top hat (self-service always
 * checks that). It is NOT the primary path — point people at
 * `/$treeId/settings` first.
 *
 *   MCP_TOKEN_SECRET=... pnpm mcp mint-mcp-token <treeId> <label> [--mode base]
 *
 * This writes the registry row itself (via `cf d1 query`, which is remote)
 * as well as printing the bearer token, because the two-stage `tbn2` design
 * means a MAC alone is not enough — `auth.ts` also looks the tokenId up in
 * `mcp_tokens` (see that file's module doc for why). A token minted here
 * without the matching row would fail every request with "unknown token".
 */
import { execFileSync } from "node:child_process";
import { generateTokenId, issueToken } from "../src/auth";
import { D1_DATABASES } from "./d1-databases";

const treeId = process.argv[2];
const label = process.argv[3];
const modeFlagIndex = process.argv.indexOf("--mode");
const targetMode =
  modeFlagIndex !== -1 ? process.argv[modeFlagIndex + 1] : undefined;
const secret = process.env.MCP_TOKEN_SECRET;

if (!treeId || !/^\d+$/.test(treeId)) {
  console.error("usage: mint-mcp-token <treeId> <label> [--mode base]");
  process.exit(1);
}
if (!label) {
  console.error("usage: mint-mcp-token <treeId> <label> [--mode base]");
  process.exit(1);
}
if (!secret) {
  console.error("MCP_TOKEN_SECRET is not set");
  process.exit(1);
}
// Only the separate `--mode base` form is parsed; reject the `=` forms and the
// old `--env` instead of silently falling back to Sepolia.
if (
  process.argv.some((a) => a.startsWith("--env") || a.startsWith("--mode="))
) {
  console.error(
    'use "--mode base" (separate words); "--env" was replaced by "--mode"',
  );
  process.exit(1);
}
if (targetMode !== undefined && targetMode !== "base") {
  console.error('only "--mode base" is supported (omit --mode for sepolia)');
  process.exit(1);
}

const db = D1_DATABASES[targetMode === "base" ? "base" : "sepolia"];
const createdBy = "operator-cli";
const createdAt = Math.floor(Date.now() / 1000);

async function main() {
  const tokenId = generateTokenId();
  const token = await issueToken(secret as string, treeId, tokenId);

  const sql = `INSERT INTO mcp_tokens (token_id, tree_id, label, created_by, created_at, revoked_at) VALUES (?, ?, ?, ?, ${createdAt}, NULL);`;
  // Bound parameters: the label is free text, so it never gets spliced into
  // the SQL. `--x=value` keeps a value that starts with "-" from being read
  // as a flag.
  const args = [
    "d1",
    "query",
    db.id,
    `--sql=${sql}`,
    ...[tokenId, treeId, label, createdBy].map((v) => `--params=${v}`),
  ];

  console.error(`writing registry row to ${db.name}...`);
  // cf prints the query result as JSON on stdout; send it to stderr so the
  // token below is the only thing on stdout.
  execFileSync("pnpm", ["exec", "cf", ...args], {
    stdio: ["inherit", process.stderr, "inherit"],
  });

  console.log(token);
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});
