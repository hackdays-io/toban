import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import discordBotConfig from "../../discord-bot/cloudflare.config";
import identityConfig from "../../identity/cloudflare.config";
import mcpConfig from "../cloudflare.config";
import { D1_DATABASES } from "../scripts/d1-databases";

/**
 * The three extension Workers bind to each other by name and share one D1 per
 * chain. Those names and ids are written out separately in each Worker's
 * `cloudflare.config.ts`, so pin that they agree: a mismatch deploys fine and
 * then fails at runtime (error 10143, or a Worker reading the other chain's
 * data). This lives in @toban/mcp because it is the Worker that binds to both
 * of the others.
 */

type Binding = { type: string; name?: string; id?: string; worker?: string };
type Config = { worker: { name: string; env: Record<string, Binding> } };
type ConfigFn = (ctx: {
  mode: string | undefined;
  isPreview: boolean;
}) => Config | Promise<Config>;

const evaluate = (config: unknown, mode: string | undefined) =>
  Promise.resolve()
    .then(() => (config as ConfigFn)({ mode, isPreview: false }))
    .then((c) => c.worker);

const MODES = [
  { mode: undefined, suffix: "" },
  { mode: "sepolia", suffix: "" },
  { mode: "base", suffix: "-base" },
] as const;

describe.each(MODES)(
  "cloudflare.config.ts (mode: $mode)",
  ({ mode, suffix }) => {
    it("names each Worker for its chain", async () => {
      expect((await evaluate(identityConfig, mode)).name).toBe(
        `toban-identity${suffix}`,
      );
      expect((await evaluate(discordBotConfig, mode)).name).toBe(
        `toban-discord-bot${suffix}`,
      );
      expect((await evaluate(mcpConfig, mode)).name).toBe(`toban-mcp${suffix}`);
    });

    it("points every service binding at the same-chain Worker", async () => {
      const identity = await evaluate(identityConfig, mode);
      const bot = await evaluate(discordBotConfig, mode);
      const mcp = await evaluate(mcpConfig, mode);
      expect(bot.env.IDENTITY).toMatchObject({
        type: "worker",
        worker: identity.name,
      });
      expect(mcp.env.IDENTITY).toMatchObject({
        type: "worker",
        worker: identity.name,
      });
      expect(mcp.env.CONFIRM).toMatchObject({
        type: "worker",
        worker: bot.name,
      });
    });

    it("shares one D1 across all three Workers", async () => {
      const identity = await evaluate(identityConfig, mode);
      const bot = await evaluate(discordBotConfig, mode);
      const mcp = await evaluate(mcpConfig, mode);
      expect(identity.env.DB).toMatchObject({
        type: "d1",
        name: `toban-identity${suffix}`,
      });
      expect(bot.env.DB).toEqual(identity.env.DB);
      expect(mcp.env.DB).toEqual(identity.env.DB);
    });
  },
);

describe("cloudflare.config.ts across chains", () => {
  it("never reuses a D1 between Sepolia and Base", async () => {
    const sepolia = await evaluate(identityConfig, undefined);
    const base = await evaluate(identityConfig, "base");
    expect(sepolia.env.DB?.id).not.toBe(base.env.DB?.id);
  });

  it("keeps HATS_GRAPHQL_ENDPOINT out of Base vars (it is a secret there)", async () => {
    for (const config of [discordBotConfig, mcpConfig]) {
      expect((await evaluate(config, "base")).env).not.toHaveProperty(
        "HATS_GRAPHQL_ENDPOINT",
      );
    }
  });

  it("rejects an unknown mode instead of falling back to Sepolia", async () => {
    for (const config of [identityConfig, discordBotConfig, mcpConfig]) {
      await expect(evaluate(config, "bsae")).rejects.toThrow(/Unknown mode/);
    }
  });

  it("operator scripts target the same D1 id per chain", async () => {
    const migrate = (pkg: string) =>
      JSON.parse(
        readFileSync(
          new URL(`../../${pkg}/package.json`, import.meta.url).pathname,
          "utf8",
        ),
      ).scripts as Record<string, string>;
    for (const [net, mode] of [
      ["sepolia", undefined],
      ["base", "base"],
    ] as const) {
      const db = (await evaluate(identityConfig, mode)).env.DB;
      expect(D1_DATABASES[net]).toEqual({ name: db?.name, id: db?.id });
      for (const pkg of ["identity", "mcp"]) {
        expect(migrate(pkg)[`db:migrate:remote:${net}`]).toContain(
          `cf d1 raw ${db?.id} `,
        );
      }
    }
    for (const pkg of ["identity", "mcp"]) {
      expect(migrate(pkg)["db:migrate:local"]).toContain(
        `cf d1 raw ${D1_DATABASES.sepolia.id} --local `,
      );
    }
  });
});
