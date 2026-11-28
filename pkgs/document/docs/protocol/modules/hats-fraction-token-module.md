---
title: HatsFractionTokenModule
sidebar_position: 4
---

# HatsFractionTokenModule

**ソース:** [`pkgs/contract/contracts/hatsmodules/fractiontoken/HatsFractionTokenModule.sol`](https://github.com/hackdays-io/toban/blob/main/pkgs/contract/contracts/hatsmodules/fractiontoken/HatsFractionTokenModule.sol)
· **モデルと証明:** [`pkgs/spec/Spec/HatsFractionTokenModule/`](https://github.com/hackdays-io/toban/tree/main/pkgs/spec/Spec/HatsFractionTokenModule)
· **差分テスト:** [`pkgs/contract/test/HatsFractionTokenModule.Differential.ts`](https://github.com/hackdays-io/toban/blob/main/pkgs/contract/test/HatsFractionTokenModule.Differential.ts)

## 目的 {#goal}

ロールの着用者が、そのロールの報酬を手伝ってくれた人と分け合えるようにする。着用者は、自分がそのロールで受け取る分を表すトークン(シェア)を持ち、その一部を他人に渡せる。[SplitsCreator](./splits-creator.md) のロール配分では、着用者の取り分が、そのシェアの保有量に比例して保有者に分かれる。

## 仕組み {#mechanism}

HatsFractionTokenModule はワークスペースごとに 1 つある。`BigBang.bigbang` の実行中に、`HatsModuleFactory` がワークスペースの top hat 向けの clone としてデプロイする。初期化のときに top hat のドメイン(hat ID の上位 32 ビット)を `DOMAIN` として記録し、以後はこのドメインに属するロールだけを扱う。初期化の引数は、メタデータの URI と `DEFAULT_TOKEN_SUPPLY`(100 万以下)である。

```mermaid
flowchart LR
  caller([着用者 / admin]) -- "mintInitialSupply, mint, burn" --> FT[HatsFractionTokenModule]
  holder([保有者]) -- "safeTransferFrom, safeBatchTransferFrom" --> FT
  FT -- "isWearerOfHat, isAdminOfHat, getTopHatDomain" --> H[Hats Protocol]
  SC[SplitsCreator] -- "getTokenRecipients, balanceOf, totalSupply" --> FT
```

### 用語 {#terms}

- **着用者**: そのロール(Hats の hat)を着用しているアカウント。
- **シェア**: ロールと着用者の組 1 つにつき 1 種類ある ERC-1155 トークン。トークン ID は `getTokenId(hatId, wearer)` = `keccak256(abi.encodePacked(hatId, wearer))` で決まる。同じロールでも、着用者が違えば別のシェアになる。以下、「着用者のシェア」と書いたら、そのロールでのその着用者のシェアを指す。
- **保有者**: あるシェアを 1 以上持っているアカウント。着用者本人のほか、着用者からシェアを受け取ったアカウントがなる。
- **供給量**: あるシェアの発行済みの総量(ERC1155Supply の `totalSupply(id)`)。mint で増え、burn で減る。
- **受取人一覧**: シェアごとにコントラクトが保存しているアドレスの一覧(`getTokenRecipients(id)`)。最初の mint で着用者が、1 以上の量の送金で受け取ったアカウントがまだ一覧にいなければ、そのアカウントが末尾に加わる。量 0 の送金では誰も加わらない。一覧から外れることはないので、残高が 0 になったアカウントも残る。ERC-1155 は保有者を列挙できないので、SplitsCreator はこの一覧で保有者を見つける。
- **既定の供給量**: `DEFAULT_TOKEN_SUPPLY`。量を 0 として `mintInitialSupply` を呼んだときに発行する量で、まだ発行していないシェアの見かけの値(下の `balanceOf` / `totalSupply`)にも使う。

### 関数 {#functions}

「着用者か admin」は、そのロールの admin か着用者であること(`_checkValidAction`)を指す。このとき、ロールが `DOMAIN` に属すること、対象の `wearer` がそのロールを着用していることも確かめる。

| 関数 | 呼べる人 | 動作 |
| --- | --- | --- |
| `mintInitialSupply(hatId, wearer, amount)` | ロールの着用者か admin | 着用者の残高が 0 のときだけ、着用者に `amount`(0 なら既定の供給量)を発行し、着用者がまだ受取人一覧にいなければ加える。残高があれば `TokenAlreadyMinted` で revert する。 |
| `batchMintInitialSupply(hatIds, wearers, amounts)` | 各ロールの着用者か admin | 配列の長さがそろっているか、全件が上の条件を満たすかを先に確かめてから、1 件ずつ `mintInitialSupply` を実行する。1 件でも失敗すれば全体が revert する。 |
| `mint(hatId, wearer, amount)` | ロールの着用者か admin | 着用者の残高が 0 でなければ、着用者に `amount` を追加で発行する。0 なら `InitialSupplyNotMinted` で revert する。 |
| `burn(hatId, wearer, target, amount)` | ロールの着用者か admin | 着用者のシェアを、`target` の残高から `amount` だけ焼く。`target` は着用者本人でなくてもよい。 |
| `safeTransferFrom(from, to, id, amount, data)` | `from` 本人か、`from` が承認した operator | ERC-1155 の送金。残高を動かしたあと(`_update` の中)で、受取人一覧の先頭が `from` なのに `from` の残高が 0 になっていれば、`CannotTransferAllTokens` で revert する。`amount` が 1 以上で、`to` が一覧になければ加える。 |
| `safeBatchTransferFrom(from, to, ids, amounts, data)` | 同上 | まとめて送金し、すべての残高を動かしたあとで、各 ID について上と同じ確かめをする。同じ ID を繰り返しても、送金後の残高で確かめるので抜けられない。そのあと、1 以上の量を送った各 ID の一覧に `to` を加える。 |
| `setApprovalForAll(operator, approved)` | 誰でも | ERC-1155 の承認。 |
| `getTokenRecipients(id)` | 誰でも(view) | 受取人一覧を返す。 |
| `balanceOf(account, wearer, hatId)` | 誰でも(view) | `account` がそのロールを着用していて、着用者のシェアの受取人一覧にいなければ、既定の供給量を返す。それ以外は実際の残高を返す。 |
| `totalSupply(wearer, hatId)` | 誰でも(view) | 着用者が自分のシェアの受取人一覧にいなければ、既定の供給量を返す。いれば供給量を返す。 |

`balanceOf(account, wearer, hatId)` と `totalSupply(wearer, hatId)` は、SplitsCreator が読む値である。まだ発行していないシェアは、着用者が既定の供給量をすべて持っているように見える。ERC-1155 の `balanceOf(account, id)`・`totalSupply(id)`・`totalSupply()` は実際の値を返す。

## 設計の理由 {#rationale}

:::note 人のレビュー待ち
この節は、コードとコメントから読み取れることを書いた案である。
:::

- **シェアは着用者ごとに分ける。** 同じロールに複数の着用者がいても、それぞれが自分のシェアを誰とどれだけ分けるかを決められる。SplitsCreator は、各保有者のスコアをロールの中の全シェアの供給量の合計で割る。
- **まだ発行していないシェアは、既定の供給量で数える。** 着用者が `mintInitialSupply` を呼ぶ前でも、そのロールのロール配分には既定の供給量ぶん加わる。
- **着用者は、送金で自分の残高をすべて手放すことはできない。** コードのコメントによれば、着用者とロールのつながりを保つためである。受取人一覧の先頭(HFT-9 により、必ず着用者)だけに課す制限で、ほかの保有者(クエストのエスクローのような中継のコントラクトを含む)は全額を送れる。確かめは送金後の残高で行うので、一括送金で同じ ID を繰り返しても抜けられない。
- **量 0 の送金では、受取人一覧に加えない。** ERC-1155 は量 0 の送金を、残高 0 のアカウントからでも許す。これで一覧に加えられると、誰でも任意のシェアの一覧にアドレスを足せてしまい、着用者が先頭でなくなったり、SplitsCreator が一覧の長さで数える保有者の数が実際とずれたりする(#639)。1 以上の量を受け取るには誰かが発行を受けている必要があり、`mintInitialSupply` は発行する前に着用者を一覧に加えるので、着用者より先に一覧に入る者はいない。着用者がコントラクトで、受け取りのフック(`onERC1155Received`)からモジュールを呼び戻しても、そのときには着用者がすでに先頭にいる。

## 原則 {#principles}

各原則の ID は、この表、Lean の定理([`Theorems.lean`](https://github.com/hackdays-io/toban/blob/main/pkgs/spec/Spec/HatsFractionTokenModule/Theorems.lean) の `-- HFT-n`)、コントラクトのテスト名(`[HFT-n]`)で同じものを使う。3 か所が一致しているかは `scripts/check-spec-ids.mjs` が確かめる。「証明」と「実装との一致」の 2 列の意味は、[概要](../index.md#verification-status)に書いてある。HFT-1・2・4・7・9 は、モジュールを初期化してから、任意の順で任意の取引(revert したものは何も変えない)を実行したあとの状態についての原則である。

| ID | 原則 | 証明 | 実装との一致 |
| --- | --- | --- | --- |
| `HFT-1` | シェアの供給量は、着用者の残高と、受取人一覧にいる着用者以外の各アカウントの残高を足した値にちょうど等しい。 | proven (Lean) | fuzzed |
| `HFT-2` | シェアを 1 以上持っているアカウントは、必ずそのシェアの受取人一覧にいる。 | proven (Lean) | fuzzed |
| `HFT-3` | 成功した取引は、受取人一覧の末尾に加えるだけで、一覧の要素を消したり並べ替えたりしない。 | proven (Lean) | fuzzed |
| `HFT-4` | 受取人一覧に、どのアカウントも(着用者を含めて)多くても 1 回しか現れない。 | proven (Lean) | fuzzed, tested |
| `HFT-5` | 送金(`safeTransferFrom`、`safeBatchTransferFrom`)は、どのシェアの供給量も、全シェアの供給量の合計も変えない。 | proven (Lean) | fuzzed |
| `HFT-6` | `safeTransferFrom` か `safeBatchTransferFrom` が成功したあと、送り手が送ったシェアの受取人一覧の先頭なら、送り手はそのシェアを 1 以上持っている。 | proven (Lean) | fuzzed, tested |
| `HFT-7` | 着用者が自分のシェアの受取人一覧にいるとき、`totalSupply(wearer, hatId)` は、着用者と一覧の他のアカウントの `balanceOf(·, wearer, hatId)` の合計に等しい。いないとき、`totalSupply(wearer, hatId)` は既定の供給量で、着用者がロールを着用していれば `balanceOf(wearer, wearer, hatId)` も既定の供給量である。 | proven (Lean) | fuzzed |
| `HFT-8` | 取引が成功するなら、その結果の状態は上限のない自然数で計算した結果とまったく同じである。overflow(Panic 0x11)以外の理由で revert するなら、上限のない計算も同じ理由で revert する。 | proven (Lean) | fuzzed |
| `HFT-9` | シェアの受取人一覧は、空であるか、先頭がそのシェアの着用者である。 | proven (Lean) | fuzzed, tested |

HFT-1・2・4 を合わせると、受取人一覧の各アカウントを 1 回ずつ数えれば、保有者全員の残高の合計が供給量になる。さらに HFT-4 と HFT-9 を合わせると、受取人一覧は空であるか、着用者 1 件のあとに、互いに異なる着用者以外のアカウントが続く形になる([`Theorems.lean`](https://github.com/hackdays-io/toban/blob/main/pkgs/spec/Spec/HatsFractionTokenModule/Theorems.lean) の `recipients_shape`)。SplitsCreator は、一覧が空でなければその長さを保有者の数とし、着用者を 1 件だけ書き込むので、頼っているのはこの形である。HFT-6 と HFT-9 を合わせると、着用者は送金で自分のシェアを 0 にできない(焼却ではできる)。

**Lean のモデルは 2 つある。** 状態(残高、受取人一覧、供給量、承認)と各取引による変化を、上限のない自然数で計算するモデル([`Model.lean`](https://github.com/hackdays-io/toban/blob/main/pkgs/spec/Spec/HatsFractionTokenModule/Model.lean))と、Solidity 0.8 と同じく残高・供給量への加算が 2^256 以上になると overflow で revert するモデル([`Contract.lean`](https://github.com/hackdays-io/toban/blob/main/pkgs/spec/Spec/HatsFractionTokenModule/Contract.lean))である。2 つは加算の仕方だけが違う同じ定義で、確かめの順序も OpenZeppelin 5.3 の ERC1155 / ERC1155Supply を含めてコントラクトと同じにしてあるので、revert の理由(カスタムエラーとその引数、panic のコード)まで一致する。HFT-1〜7・9 は後者のモデルについての定理で、HFT-8 によって前者で証明したことを後者に移している。Hats Protocol が返す値(誰がどのロールを着用・管理しているか)は、モデルへの入力として扱う。

**ここでの「fuzzed」が確かめていること。** `pnpm spec vectors`(`lake exe gen-vectors`)は、手書きの取引列 49 件と、シードを固定した乱数の取引列 120 件で uint256 のモデルを実行する。乱数の取引は、約 45% の確率で、その時点で実際に保有されている残高を送金・焼却するか、発行済みのシェアに追加で発行するものにしてある。差分テストは、Hats Protocol を入力どおりに答える mock に置き換えたうえで、各取引列を新しいモジュールの clone に実行する。そして、各取引の成否と revert の理由がモデルと一致すること、最後に、触れたすべてのシェアの受取人一覧・供給量・実際の残高・`balanceOf(account, wearer, hatId)`・`totalSupply(wearer, hatId)` と全シェアの供給量の合計がモデルと一致することを求める。

## 既知の制約 {#known-limitations}

- **既存のワークスペースのモジュールは、#639 の修正前のままである。** このモジュールは `HatsModuleFactory` が作る clone で、アップグレードできない。修正前の実装では、量 0 の送金で誰でも任意のシェアの受取人一覧にアドレスを加えられ、`mintInitialSupply` の再実行で着用者が一覧に重複して入り、`safeBatchTransferFrom` で同じ ID を繰り返すと着用者も残高を 0 にできた。その結果、SplitsCreator の `preview` / `create` が Panic 0x32(配列の範囲外)や 0 除算で revert したり、末尾に余分なエントリーを返したりする。新しい実装を使うのは、BigBang の参照先を差し替えたあとに作るワークスペースだけである。
- **着用者の残高が 0 のとき、着用者からの送金は量 0 でも revert する。** 焼却などで先頭の着用者の残高が 0 になると、送金後の残高も 0 なので `CannotTransferAllTokens` になる。一方、着用者が全額を自分自身に送ることはできる(残高は変わらない)。
- **`CannotTransferAllTokens` より先に、ERC-1155 の確かめで revert することがある。** 確かめを送金後に行うので、承認がない、受け取り側が `address(0)`、残高が足りない、といった場合は ERC-1155 のエラーが先に返る。
- **ロールの着用者は、同じロールの他の着用者のシェアも発行・焼却できる。** `mintInitialSupply`・`mint`・`burn` の権限の確かめは、呼び出し元がそのロールの admin か着用者かだけを見る。`burn` は、着用者のシェアを持っている任意のアカウントの残高を焼ける。
- **`balanceOf(account, wearer, hatId)` の既定の値は、着用者以外にも返る。** そのロールを着用しているが受取人一覧にいないアカウントには、他の着用者のシェアについても既定の供給量を返す。SplitsCreator は着用者本人と一覧のアカウントについてしか呼ばないので、配分には影響しない。
- **発行量に上限はない。** `MAX_SUPPLY_PER_ROLE_USER`(100 万)が制限するのは初期化のときの `DEFAULT_TOKEN_SUPPLY` だけである。`mintInitialSupply` と `mint` に量を指定すれば、ロールの admin か着用者は uint256 の上限まで発行できる(差分テストには 2^256 − 1 の発行と、その先の overflow の入力がある)。
- **モデルに入れていないもの。** 受け取り側は ERC-1155 のトークンを必ず受け入れる(コントラクトなら `onERC1155Received` が成功する)と仮定している。受け取りのフックからモジュールを呼び戻す場合もモデルにはなく、発行中のフックから全額を送ろうとしても revert すること(HFT-9 が崩れないこと)は、コントラクトの単体テストで確かめている。受け取りを拒むコントラクトへの送金、`multicall`、初期化(`DEFAULT_TOKEN_SUPPLY` が 100 万を超えたときの `TokenSupplyExceedsMax`)はモデルにも差分テストにもない。
- **トークン ID は keccak256 の衝突がないことを前提にしている。** モデルでは、トークン ID をロールと着用者の組そのものとして扱う。
- 受取人一覧から外れることはないので、一覧には残高 0 のアカウントも残る。SplitsCreator は、これらのアカウントもエントリーにする(クエストのエスクローがなければ配分は 0)。
