# DUNGEON CORE の開発

DUNGEON CORE は3Dのダンジョン経営・防衛ゲームです。掘削と建設で侵入路を設計し、魔物と罠で10ウェーブを防ぎます。ゲームは PC ブラウザ内で完結します。公開先は GitHub Pages です。

## 構成

- Three.js、strict TypeScript、Vite、HTML/CSS、Web Audio、LocalStorage を使用します。実行環境は Node.js 24 を基準にします。
- `src/game/` はゲーム進行、戦闘、セーブを扱います。`src/world/` はマップ生成、座標、BFS、射線を扱います。
- `src/config.ts` にバランス調整値があります。`src/render/`、`src/audio/`、`src/ui/` がゲームの状態とイベントを表示・再生します。`src/main.ts` がそれらを接続します。
- `tests/` の Vitest は描画なしでルールを検証します。Playwright は本番ビルドを Chromium で操作します。設計と作業記録は `docs/` にあります。

## 変更時の方針

- ルールの変更は `Simulation` の操作と固定ステップにまとめます。パラメーターを調整する場合は `src/config.ts` を先に確認し、時間単位は秒で統一します。
- 採掘は開放セルに隣接する岩盤に限ります。施設と罠は床と同じく通行可能で、侵入口からコアへの経路を維持します。
- 描画の位置補間、エフェクト、入力イベントと経済・戦闘判定を分けます。セーブ形式を変更する場合は `storage.ts` のバージョンと旧データの扱いを確認します。
- ビジュアルは紫のコア、琥珀色の灯り、石造の古代遺跡を軸にします。ツールの可否、射線、ダメージと回復は色と表示の両方で区別します。
- 地形はインスタンス化し、モデルのジオメトリとマテリアルを共有します。エフェクトには上限を設け、経路探索は掘削時にキャッシュを破棄します。HUD の更新は表示値の変化に合わせます。
- 目的ごとにコミットし、`feat:`、`fix:`、`test:`、`ci:`、`docs:` などで内容を示します。npm の依存関係を変更したらロックファイルも更新します。

## 確認コマンド

```sh
npm ci
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

`npm run preview` で `/dungeon-core/` 配下を確認します。CI はプルリクエストを検証し、公開ワークフローは `main` の検証と Pages へのデプロイを行います。公開後は `DUNGEON_PREVIEW_URL=https://77nnks.github.io/dungeon-core/` を指定して `npm run test:e2e -- --grep "@public"` を実行します。

## 現在の範囲

- 戦闘中に離脱した場合は、そのウェーブの準備地点から再開します。
- 高品質の描画には GPU のある環境を想定しています。ソフトウェア描画では低品質にすると Bloom と影がオフになります。
- 拡張候補は `docs/ROADMAP.md` を参照してください。ソースコードのライセンスはリポジトリ所有者の決定待ちです。
