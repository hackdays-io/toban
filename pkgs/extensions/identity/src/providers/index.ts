import { discordProvider } from "./discord.js";
import { kukanProvider } from "./kukan.js";
import type { ProviderDefinition } from "./types.js";

/**
 * Provider registry — the single dispatch table used by `handlers/connect.ts`.
 *
 * `discord` (issue #507) and `kukan` (ryuiki-opendata#45). Future providers
 * (`slack`, `github`) register here as separate PRs without touching the handler.
 */
export const providers: Record<string, ProviderDefinition> = {
  [discordProvider.name]: discordProvider,
  [kukanProvider.name]: kukanProvider,
};

export type {
  ProviderDefinition,
  IdentityEnv,
  VerifiedAccount,
} from "./types.js";
export {
  discordProvider,
  DISCORD_PROVIDER_NAME,
  DISCORD_VERIFIER_ISSUER,
  DiscordProviderError,
} from "./discord.js";
export {
  kukanProvider,
  KUKAN_PROVIDER_NAME,
  KUKAN_DEFAULT_VERIFIER_ISSUER,
  KukanProviderError,
} from "./kukan.js";
