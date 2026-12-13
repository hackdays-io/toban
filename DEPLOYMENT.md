# Toban デプロイ手順

**上から順に実行すれば通る、正常系だけの手順書です。** 各サービス（Cloudflare / Goldsky /
Turnkey / Discord）の設定方法、判断が要る場面、詰まったときの対処は、各パッケージの
ドキュメントに置いてあります。ここには**コマンドと環境変数**しか書きません。

| レイヤー | 詳細ドキュメント |
|---|---|
| コントラクト | [`pkgs/contract/README.md`](pkgs/contract/README.md) |
| サブグラフ | [`pkgs/subgraph/README.md`](pkgs/subgraph/README.md) |
| フロントエンド | [`pkgs/frontend/README.md`](pkgs/frontend/README.md) |
| Turnkey（署名鍵・stamper・ポリシー） | [`pkgs/extensions/discord-bot/docs/turnkey-setup.md`](pkgs/extensions/discord-bot/docs/turnkey-setup.md) |
| Cloudflare Workers（共通） | [`pkgs/extensions/README.md`](pkgs/extensions/README.md) |
| identity Worker | [`pkgs/extensions/identity/README.md`](pkgs/extensions/identity/README.md) |
| discord-bot Worker | [`pkgs/extensions/discord-bot/README.md`](pkgs/extensions/discord-bot/README.md) |
| mcp Worker(MCP サーバー本体) | [`pkgs/extensions/mcp/AGENTS.md`](pkgs/extensions/mcp/AGENTS.md) |
| 症状別の対処 | [`pkgs/extensions/discord-bot/docs/deploy-base-production.md`](pkgs/extensions/discord-bot/docs/deploy-base-production.md) |
| 鍵のローテーション | [`pkgs/extensions/discord-bot/docs/key-rotation.md`](pkgs/extensions/discord-bot/docs/key-rotation.md) |

---

## 依存順序

レイヤーは一列に依存しています。**飛ばすと後段が壊れます。**

```
[1] contract ──→ [2] sync:abis ──┬─→ [3] subgraph ──→ [4] frontend
                                 │
                                 └─→ [5] Turnkey ──→ [6] Workers
                                                     identity → discord-bot → mcp
```

**[6] の中で `mcp` が最後**なのは、`@toban/mcp` が `discord-bot`（`CONFIRM` binding、
`/internal/propose` 用）と `identity`（`IDENTITY` binding、identity 解決用）の両方に
service binding するためです。どちらかが無い状態で `mcp` を deploy すると Cloudflare
error 10143 で失敗します。

変更したレイヤー以降だけを実行すれば十分です（コントラクトを触っていないなら [1]〜[3] は不要）。

**[5] が [6] より先**なのは、Turnkey で作った署名アドレスが `cloudflare.config.ts` の
`TURNKEY_BOT_SIGNER_ADDRESS`（var）に入るためです。var はデプロイ時に焼き込まれるので、
後から入れると再デプロイが必要になります。

---

## 環境

| | Sepolia（staging） | Base（production） |
|---|---|---|
| Chain ID | `11155111` | `8453` |
| `--network` | `sepolia` | `base` |
| pnpm script 接尾辞 | `:sepolia` | `:base` |
| `cloudflare.config.ts` の mode | **`--mode` 無し**（既定。`--mode sepolia` も可） | `--mode base` |
| Worker 名 | `toban-<pkg>` | `toban-<pkg>-base` |

## 環境変数

| 設定場所 | 変数 |
|---|---|
| `pkgs/contract/.env` | `PRIVATE_KEY`（Sepolia / Base Sepolia） / `PRODUCTION_PRIVATE_KEY`（Base） / `ALCHEMY_API_KEY` / `ETHERSCAN_API_KEY`（Etherscan API v2 の単一キーで全チェーンを verify） |
| `pkgs/subgraph/config/<net>.json` | `address`（BigBang） / `startBlock` |
| `pkgs/frontend/.env`（Sepolia）<br>`pkgs/frontend/.env.base`（Base） | `VITE_BIGBANG_ADDRESS` ほか `VITE_*` / `VITE_GOLDSKY_GRAPHQL_ENDPOINT` |
| Vercel の環境変数（**`VITE_` 無し = サーバー専用**） | `NAMESPACE_API_KEY` / `NAMESPACE_MODE` / `ENS_PARENT_NAME` / `NAMESPACE_TIMEOUT_MS` |
| `pkgs/extensions/*/cloudflare.config.ts` の `bindings.text()` | **公開値のみ**。`CHAIN_ID` / `GOLDSKY_GRAPHQL_ENDPOINT` / `TURNKEY_ORGANIZATION_ID` / `TURNKEY_BOT_SIGNER_ADDRESS` / `IDENTITY_WORKER_URL` / `BOT_WORKER_URL` など |
| Worker secrets（`cf workers secrets update`） | 鍵・トークンを含む値すべて → **[§6-2 の一覧](#6-2-secret-一覧)** |
| shell（Turnkey 操作時） | `TK_ORG` / `TK_ADMIN_KEY` |

`cloudflare.config.ts` は mode ごとに設定を丸ごと返すので、**Sepolia と Base の間で値は継承されません**。
また、**同名の値が `bindings.text()` にあると deploy 時に secret を上書きします** — secret にする名前は
その mode の `env` から完全に削除してください。

`NAMESPACE_API_KEY` は**フロントのビルド時ではなく Vercel の環境変数**に入れます（`VITE_` を
付けるとクライアントバンドルに露出する）。ローカルでは `.env` / `.env.base` に `VITE_` 無しで
書けば `vite.config.ts` が `process.env` に橋渡しします。未設定だと `/api/ens/*` が 503 を返し、
名前・アバターが一切解決されません。

---

## 1. コントラクト

```bash
pnpm contract getBalance   --network <sepolia|base>
pnpm contract getChainInfo --network <sepolia|base>   # 出た block を [3] の startBlock に使う

pnpm contract compile
pnpm contract test

# 変更内容に応じて 1 つ選ぶ（判断基準は pkgs/contract/README.md）
pnpm contract deploy:all      --network <sepolia|base>   # 全新規（BigBang アドレスが変わる）
pnpm contract upgrade:BigBang --network <sepolia|base>   # UUPS（アドレス据え置き）
```

アドレスは `pkgs/contract/outputs/contracts-<net>.json` に自動記録されます。

## 2. ABI 同期

コントラクトを変更したら**必ず**実行します。

```bash
pnpm contract sync:abis
pnpm biome:format pkgs/frontend/abi/ pkgs/subgraph/abis/
```

## 3. サブグラフ

先に `pkgs/subgraph/config/<net>.json` の `address` / `startBlock` を更新します。

```bash
pnpm subgraph prepare:<net>
pnpm subgraph codegen
pnpm subgraph build
pnpm subgraph deploy:<net>     # 要 `goldsky login`
```

## 4. フロントエンド

先に `pkgs/frontend/.env`（Sepolia） / `.env.base`（Base）のアドレス類を更新します。
codegen は **サブグラフを deploy した後**に実行します（gql 型は稼働中のスキーマから生成されるため）。

```bash
pnpm frontend codegen        # Sepolia（.env）
pnpm frontend codegen:base   # Base（.env.base）

pnpm frontend typecheck
pnpm frontend build
```

## 5. Turnkey

bot は Ethereum 秘密鍵を持ちません。tx の署名は Turnkey の TEE 内で行い、Worker は
**API stamper の鍵ペアだけ**を持ちます。つまり Worker 側に必要なのは
「stamper 鍵（secret 2 本）」と「署名アドレス（var 1 本）」です。

```bash
cd pkgs/extensions/discord-bot
export TK_ORG=<organization-id>          # cloudflare.config.ts の TURNKEY_ORGANIZATION_ID と同じ値
export TK_ADMIN_KEY=<root ユーザーの API キー名>   # ~/.config/turnkey/keys/ 上のファイル名
```

### 5-1. 初回のみ（環境ごとに 1 回）

```bash
# (a) 署名ウォレットを作る
turnkey wallets create --name "<wallet-name>" -k "$TK_ADMIN_KEY" --organization "$TK_ORG"
turnkey wallets accounts create --wallet "<wallet-name>" \
  --address-format ADDRESS_FORMAT_ETHEREUM -k "$TK_ADMIN_KEY" --organization "$TK_ORG"
turnkey wallets accounts list --wallet "<wallet-name>" \
  -k "$TK_ADMIN_KEY" --organization "$TK_ORG" | jq -r '.accounts[].address'
#   → このアドレスを cloudflare.config.ts の TURNKEY_BOT_SIGNER_ADDRESS に記入し、
#     対象チェーンのネイティブトークン（ガス代）を入金する

# (b) stamper 鍵ペアを作る（形式変換は不要）
turnkey generate api-key --organization "$TK_ORG" --key-name <stamper-key-name>

# (c) bot ユーザー（必ず non-root）を作り、(b) の公開鍵を紐づける
#     → turnkey-setup.md §4。返ってきた userId を turnkey/policy.json の consensus に記入
```

(b) で生成した鍵ファイルは**この時点では消さないでください**。Worker への投入は
[§6-3](#6-3-secret-の投入) で、**Worker をデプロイした後**に行います。

このうち **deploy 前に必要なのは (a) のアドレスだけ**です。`TURNKEY_BOT_SIGNER_ADDRESS` は
`cloudflare.config.ts` の var にあり、var はデプロイ時に焼き込まれるためです。
stamper 鍵は secret なので、デプロイ後にいつでも入れられます（投入即反映）。

### 5-2. ポリシーの適用（初回 + セレクタを変えたとき）

```bash
./turnkey/apply-policy.sh <base|sepolia> --dry-run
./turnkey/apply-policy.sh <base|sepolia>
```

> ポリシーが無い / チェーンが合っていないと、署名要求は Turnkey に 403 で拒否されます
> （`No policies evaluated to outcome: Allow`）。鍵の詳細・non-root の理由・形式のハマりどころは
> [`turnkey-setup.md`](pkgs/extensions/discord-bot/docs/turnkey-setup.md)。

## 6. Cloudflare Workers

**identity → discord-bot → mcp の順**に deploy します（discord-bot が identity を、
mcp が identity と discord-bot の両方を service binding で参照するため）。
**secret は deploy の後**に入れます（理由は §6-3）。

```bash
# 初回のみ
pnpm --filter @toban/identity db:migrate:remote:<sepolia|base>
pnpm --filter @toban/mcp      db:migrate:remote:<sepolia|base>

pnpm --filter @toban/identity    deploy:<sepolia|base>
pnpm --filter @toban/discord-bot deploy:<sepolia|base>
pnpm --filter @toban/mcp         deploy:<sepolia|base>
```

`@toban/mcp` は `@toban/identity` と同じ D1（`toban-identity` / `toban-identity-base`）
に自分のテーブル（`mcp_tokens` / `used_mcp_auth_nonces`）を持つので、`db:migrate:remote`
はどちらのパッケージでも 1 回ずつ、環境ごとに実行します。

secret が未投入でも deploy は成功します（実行時に落ちるだけ）。逆に var（`bindings.text()`）の値は
デプロイ時に焼き込まれるので、**var は deploy 前に `cloudflare.config.ts` へ書いておく**必要があります。

Cloudflare の操作はすべて **cf CLI**（`cf`、各 Worker パッケージの devDependency）で行います。
wrangler は cf がバンドラとして内部で使うだけで、直接は実行しません。初回は `pnpm identity exec cf auth login`
（確認は `cf auth whoami`）。wrangler のログインは引き継がれません。CI では `CLOUDFLARE_API_TOKEN` と
`CLOUDFLARE_ACCOUNT_ID` を使います。

### 6-1. 自分で生成する値

```bash
# 共有シークレット 2 本 + install state（それぞれ別の値を 1 回だけ生成して使い回す）
openssl rand -hex 32

# verifier 鍵ペア（最初から正しい形式で作る。変換工程は不要）
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out verifier.key.pem  # PKCS#8
openssl pkey -in verifier.key.pem -pubout -out verifier.pub.pem                        # SPKI
```

### 6-2. secret 一覧

secret は **Worker 名で入れ先が決まります**（`--worker toban-<pkg>` が Sepolia、`--worker toban-<pkg>-base` が Base）。
**投入即反映で再デプロイ不要**です。

`@toban/identity`:

| secret | 値 |
|---|---|
| `DISCORD_BOT_VERIFIER_PUBLIC_KEY` | `verifier.pub.pem`（SPKI PEM）。bot の `VERIFIER_PRIVATE_KEY` と対 |
| `KUKAN_VERIFIER_PUBLIC_KEY` | `kukan` provider を使う env だけ。ryuiki-opendata の toban-bridge が JWT に署名する鍵の公開鍵（SPKI PEM）。未設定なら `kukan` の connect は `verifier_token_invalid` |
| `KUKAN_VERIFIER_ISSUER` | 任意。toban-bridge の JWT の `iss`。未設定なら `kukan-toban-bridge` |
| `RPC_URL` | 対象チェーンの RPC URL（Alchemy キーを含む） |
| `LOOKUP_READ_SECRET` | `openssl rand -hex 32`。**bot と同一値** |
| `PLATFORM_LINK_WRITE_SECRET` | `openssl rand -hex 32`。**bot と同一値** |

`@toban/discord-bot`:

| secret | 値 |
|---|---|
| `DISCORD_APP_ID` | Discord Developer Portal → Application ID |
| `DISCORD_PUBLIC_KEY` | 同 → General Information → Public Key |
| `DISCORD_BOT_TOKEN` | 同 → Bot → Reset Token |
| `DISCORD_CLIENT_SECRET` | 同 → OAuth2 → Reset Secret |
| `TURNKEY_API_PUBLIC_KEY` | §5-1(b) の `.public`（66hex） |
| `TURNKEY_API_PRIVATE_KEY` | §5-1(b) の `.private` から `:p256` を除いた 64hex |
| `VERIFIER_PRIVATE_KEY` | `verifier.key.pem`（PKCS#8 PEM）。identity の公開鍵と対 |
| `INSTALL_STATE_SECRET` | `openssl rand -hex 32` |
| `LOOKUP_READ_SECRET` | **identity と同一値** |
| `PLATFORM_LINK_WRITE_SECRET` | **identity と同一値** |
| `MCP_INTERNAL_PROPOSE_SECRET` | `openssl rand -hex 32`。**mcp と同一値**。`POST /internal/propose` を守る（§7-0 参照） |
| `RPC_URL` | 対象チェーンの RPC URL（Alchemy キーを含む） |
| `HATS_GRAPHQL_ENDPOINT` | **Base のみ**。The Graph Gateway の URL（API キーを含む） |
| `GOLDSKY_API_KEY` | **Base のみ**。Goldsky のプロジェクト API トークン。Base の `GOLDSKY_GRAPHQL_ENDPOINT` は private endpoint（公開エンドポイントは Workers からだと 429 になる）なので必須。**discord-bot と mcp で同じ値** |

共有シークレット 2 本がずれると `/balance` などが 401 になります。

`@toban/mcp`:

| secret | 値 |
|---|---|
| `MCP_TOKEN_SECRET` | `openssl rand -base64 32`。`/mcp` の `tbn2` bearer token の HMAC 鍵。以前は discord-bot 側にあったが、MCP エンドポイントの切り出しに伴いこちらへ移動した |
| `MCP_INTERNAL_PROPOSE_SECRET` | **discord-bot と同一値** |
| `LOOKUP_READ_SECRET` | **identity・discord-bot と同一値** |
| `RPC_URL` | 対象チェーンの RPC URL（Alchemy キーを含む） |
| `HATS_GRAPHQL_ENDPOINT` | **Base のみ**。The Graph Gateway の URL（API キーを含む） |
| `GOLDSKY_API_KEY` | **Base のみ**。Goldsky のプロジェクト API トークン。Base の `GOLDSKY_GRAPHQL_ENDPOINT` は private endpoint（公開エンドポイントは Workers からだと 429 になる）なので必須。**discord-bot と mcp で同じ値** |

### 6-3. secret の投入

**Worker をデプロイした後**に実行します。改行が混ざると壊れるので、プロンプトに貼らず
`printf` かファイルリダイレクトで流し込みます。

```bash
# 1 行の値（--type secret_text を付けると標準入力から読む）
printf '%s' "$VALUE" \
  | pnpm discord-bot exec cf workers secrets update LOOKUP_READ_SECRET --worker toban-discord-bot-base --type secret_text

# Turnkey stamper（§5-1(b) で生成した鍵。.private は `:p256` を落として投入する）
K=~/.config/turnkey/keys/<stamper-key-name>
printf '%s' "$(cat $K.public)" \
  | pnpm discord-bot exec cf workers secrets update TURNKEY_API_PUBLIC_KEY --worker toban-discord-bot-base --type secret_text
printf '%s' "$(cut -d: -f1 $K.private)" \
  | pnpm discord-bot exec cf workers secrets update TURNKEY_API_PRIVATE_KEY --worker toban-discord-bot-base --type secret_text

# 複数行の PEM
pnpm discord-bot exec cf workers secrets update VERIFIER_PRIVATE_KEY --worker toban-discord-bot-base --type secret_text < verifier.key.pem
pnpm identity    exec cf workers secrets update DISCORD_BOT_VERIFIER_PUBLIC_KEY --worker toban-identity-base --type secret_text < verifier.pub.pem
# kukan provider を使う env だけ。公開鍵は ryuiki-opendata の toban-bridge 側から受け取る
pnpm identity    exec cf workers secrets update KUKAN_VERIFIER_PUBLIC_KEY --worker toban-identity-base --type secret_text < kukan-bridge.pub.pem

# 投入済みの名前を確認（値は見えません）
pnpm discord-bot exec cf workers secrets list --worker toban-discord-bot-base
```

投入が終わったら、生成した鍵ファイル（stamper と verifier）は**ローカルから削除**してください。

> ⚠️ **デプロイ前に secret を入れないでください。** secret は既存の Worker に付くものです。
> 以前の wrangler（`secret put`）は Worker が無いと**空のプレースホルダ Worker を黙って作成**しました。
> cf で Worker が無いときの挙動はまだ確かめていないので、`--worker` の名前を打ち間違えないよう、
> 投入後は `cf workers secrets list` で入れ先を確かめてください。

---

## デプロイ後の確認

```bash
# コントラクト
pnpm contract test

# ABI 同期漏れが無いか
git diff --stat pkgs/frontend/abi/ pkgs/subgraph/abis/

# サブグラフ（hasIndexingErrors:false かつ block が伸びていること）
curl -s -X POST "<GOLDSKY_ENDPOINT>" -H "content-type: application/json" \
  -d '{"query":"{_meta{block{number} hasIndexingErrors} workspaces(first:3){id}}"}'

# フロントエンド
pnpm frontend typecheck && pnpm frontend build

# Worker のログを見ながら Discord でコマンドを実行（Workers Logs の NDJSON。identity は Workers Logs が無効）
pnpm discord-bot exec cf observability tail --worker toban-discord-bot-base | jq .

# Turnkey（対象チェーンのポリシーがあること）
turnkey request --path /public/v1/query/list_policies -k "$TK_ADMIN_KEY" \
  --organization "$TK_ORG" --body "{\"organizationId\":\"$TK_ORG\"}" \
  | jq '.policies[] | {policyName, effect, condition}'

# 実際に /thx と /quest submit を 1 回ずつ通す
```

うまくいかないときは
[`deploy-base-production.md`](pkgs/extensions/discord-bot/docs/deploy-base-production.md)（症状 → 原因 → 対処）を参照してください。
