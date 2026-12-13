// Public surface of `@toban/identity`. Consumers should import from the package
// root rather than reaching into `./src/...` subpaths so we can refactor the
// internals freely.

export {
  buildIdentityBindingDomain,
  IDENTITY_BINDING_DOMAIN_NAME,
  IDENTITY_BINDING_DOMAIN_VERSION,
  IDENTITY_BINDING_PRIMARY_TYPE,
  IDENTITY_BINDING_TYPES,
} from "./eip712/identity-binding.js";
export { hashVerifierToken } from "./eip712/hash-verifier-token.js";
export type {
  IdentityBindingDomain,
  IdentityBindingMessage,
  IdentityBindingTypedData,
} from "./eip712/identity-binding.js";

export {
  JwtVerificationError,
  recoverIdentityBindingSigner,
  verifyJwtES256,
} from "./verify.js";
export type { IdentityJwtClaims, JwtErrorCode } from "./verify.js";

export {
  DISCORD_PROVIDER_NAME,
  DISCORD_VERIFIER_ISSUER,
  DiscordProviderError,
  discordProvider,
  KUKAN_DEFAULT_VERIFIER_ISSUER,
  KUKAN_PROVIDER_NAME,
  KukanProviderError,
  kukanProvider,
  providers,
} from "./providers/index.js";
export type {
  IdentityEnv,
  ProviderDefinition,
  VerifiedAccount,
} from "./providers/types.js";

export {
  identities,
  platformLinks,
  usedBindingNonces,
} from "./schema.js";
export type {
  Identity,
  NewIdentity,
  NewPlatformLink,
  PlatformLink,
  UsedBindingNonce,
} from "./schema.js";

export {
  getIdentitiesByWallet,
  getIdentitiesByWallets,
  getIdentity,
  getPlatformLink,
  isNonceUsed,
  markNonceUsed,
  normalizeWallet,
  updatePlatformLinkMetadata,
  upsertIdentity,
  upsertPlatformLink,
} from "./queries.js";
export type { IdentityDb } from "./queries.js";

export {
  buildNotifyChannelPatch,
  getNotifyChannelId,
  isSnowflake,
  mergePlatformLinkMetadata,
  parsePlatformLinkMetadata,
  PLATFORM_LINK_METADATA_VERSION,
  serializePlatformLinkMetadata,
} from "./platform-link-metadata.js";
export type {
  NotifyMetadata,
  PlatformLinkMetadata,
} from "./platform-link-metadata.js";

export {
  handlePlatformLink,
  handlePlatformLinkNotifyChannel,
} from "./handlers/platform-link.js";
export type { PlatformLinkHandlerDeps } from "./handlers/platform-link.js";

export { handleConnect } from "./handlers/connect.js";
export type {
  ConnectErrorCode,
  ConnectHandlerDeps,
  ConnectRequest,
} from "./handlers/connect.js";

export { handleLookup } from "./handlers/lookup.js";
export type { LookupHandlerDeps } from "./handlers/lookup.js";

export {
  handleLookupByWallet,
  MAX_WALLETS_PER_BATCH,
} from "./handlers/lookup-by-wallet.js";
export type {
  IdentityByWalletItem,
  LookupByWalletHandlerDeps,
} from "./handlers/lookup-by-wallet.js";
