---
title: 既知の制約
sidebar_position: 5
---

# 既知の制約

## 検証の範囲 {#scope-of-verification}

- **対象は Toban 独自のロジックだけ。** [Hats Protocol](https://www.hatsprotocol.xyz/) と [0xSplits](https://splits.org/) は監査済みの外部コードである。モデル化はせず、その動作を前提として扱う。
- **モデルとコントラクトの対応は、証明ではなくテストで確かめている。** uint256 のモデル(`Contract.lean`)は、Solidity のソースコードを、uint256 の範囲と overflow での revert(Solidity 0.8 の checked arithmetic)も含めて手で写したものである。証明でつないでいるのは、原則と 2 つの Lean モデルのあいだだけである。モデルが Solidity のソースと同じ計算をすること、コンパイラが生成したバイトコードが EVM の上でそのとおりに動くことは、どちらも差分テストの入力で確かめているだけである。`_sqrt` の途中の計算は、uint256 のどの値でも 2^256 に届かないので、モデルでは `Nat.sqrt` として扱っている。両者の値が一致することは、2^256 − 1 までの着用時間を含む差分テストで確かめている。
- **他のコントラクトから読む値は、モデルへの入力として扱う。** SplitsCreator のモデルは、残高・供給量・着用時間・エスクローを与えられた数として受け取る。`HatsFractionTokenModule.getTokenRecipients` が返す一覧は、空であるか、着用者を 1 回だけ含み、残りは互いに異なる他の保有者と、場合によってはクエストモジュールである、と仮定している。HatsFractionTokenModule の仕様では、一覧が空であるか、着用者 1 件のあとに互いに異なる他のアカウントが続く形であること(HFT-4 と HFT-9、`recipients_shape`)と、残高を持つアカウントは必ず一覧にいること(HFT-2)を証明した。SplitsCreator が仮定している一覧の形は、これで HatsFractionTokenModule の側から裏付けられた。ただし、2 つのモジュールの定理を 1 つにつないで「実際のモジュールが返す一覧で SplitsCreator が revert しない」ことまでは証明していない。また、#639 の修正前にデプロイしたワークスペースのモジュールでは、この形が崩れうる([HatsFractionTokenModule の既知の制約](./modules/hats-fraction-token-module.md#known-limitations)を参照)。着用時間がどう作られるかは [HatsTimeFrameModule](./modules/hats-time-frame-module.md) の仕様で扱う。HatsTimeFrameModule のモデルは、Hats から読む権限(minter hat の admin か着用者か)を入力として受け取り、Hats への hat の mint・移動は扱わない。
- **fuzzed は、実装について証明したことにはならない。** 差分テストがコントラクトとモデルを比べているのは、SplitsCreator では 184 件の入力、ThanksToken では 53 件の呼び出しの列、HatsTimeFrameModule では 138 件の呼び出しの列、HatsFractionTokenModule では 169 件の取引列で、すべての入力ではない。実装そのものの網羅的な検証(Halmos や Certora など)は、今のところ範囲外である。

## SplitsCreator {#splitscreator}

[SplitsCreator の既知の制約](./modules/splits-creator.md#known-limitations)を参照。

## ThanksToken {#thankstoken}

[ThanksToken の既知の制約](./modules/thanks-token.md#known-limitations)を参照。

## HatsTimeFrameModule {#hatstimeframemodule}

[HatsTimeFrameModule の既知の制約](./modules/hats-time-frame-module.md#known-limitations)を参照。

## HatsFractionTokenModule {#hatsfractiontokenmodule}

[HatsFractionTokenModule の既知の制約](./modules/hats-fraction-token-module.md#known-limitations)を参照。
