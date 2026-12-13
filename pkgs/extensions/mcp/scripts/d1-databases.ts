/**
 * The shared identity D1 per chain, for operator scripts. `cf d1` takes the
 * database ID, not its name. Must match the `DB` binding in each extension's
 * `cloudflare.config.ts` — test/cloudflare-config.test.ts pins that.
 */
export const D1_DATABASES = {
  sepolia: {
    name: "toban-identity",
    id: "6332ba44-8dfe-44c5-8baa-356763b4c7bf",
  },
  base: {
    name: "toban-identity-base",
    id: "bf40df4f-9e12-48bf-9a80-ef90027d0ba7",
  },
} as const;
