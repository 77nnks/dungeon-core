# DUNGEON CORE — ダンジョンの心臓

勇者が攻略するダンジョンを、あなた自身が作る。

**[ブラウザで遊ぶ](https://77nnks.github.io/dungeon-core/)** · マウスとキーボードを備えた PC 向け。WebGL 2 が必要です。

![ダンジョンコアが浮かぶタイトル画面](docs/screenshots/title.jpg)

地下の心臓となり、岩盤を掘って資源を集め、罠や魔力砲台を置き、魔物を召喚して冒険者を迎え撃つ3Dダンジョン防衛ゲームです。シードで鉱脈の配置が変わります。全10ウェーブを戦い、最後に侵入する勇者を倒すと勝利です。

| 初期ダンジョン | ウェーブ中 | 発展したダンジョン |
| --- | --- | --- |
| ![初期ダンジョン](docs/screenshots/dungeon.jpg) | ![最初のウェーブで交戦中](docs/screenshots/combat.jpg) | ![最終波前の防衛拠点](docs/screenshots/developed.jpg) |

## 遊び方

1. 「ニューゲーム」を選びます。シードを入力すると同じ鉱脈配置を再現できます。
2. コア脇の金鉱脈を掘り、床に召喚室と魔力砲台を建てます。財宝庫はゴールド、魔力生成室はマナを生成します。
3. 召喚した魔物を防衛地点へ誘導し、右の「ウェーブ開始」で迎撃します。冒険者は床の矢印に沿って侵入します。
4. 戦闘中は追加召喚や魔法で支援できます。報酬で施設を追加・強化して次のウェーブに備えます。

準備中の進行は同じブラウザに自動保存されます。戦闘中にページを閉じた場合、「つづきから」でそのウェーブの準備状態に戻ります。効果音と描画品質は設定から変更できます。

## 操作

| 入力 | 操作 |
| --- | --- |
| 左クリック / 右クリック | 選択・配置 / ツール解除 |
| ホイール / 中ボタンドラッグ | ズーム / カメラ移動 |
| `WASD` / `Q` `E` / `F` | カメラ移動 / 回転 / コアにフォーカス |
| `1`–`7` / `8` / `9` | 採掘と建設 / 防衛地点 / 召喚 |
| `X` / `C` | ダークバースト / 再生の儀式 |
| `Space` / `Esc` | 一時停止・再開 / ツール解除またはメニュー |

## 開発

Three.js、TypeScript、Vite、HTML/CSS、Web Audio API、LocalStorage。Node.js 24 と npm を使用します。

```sh
npm ci
npm run dev
```

```sh
npm run typecheck
npm test
npm run build
npm run preview
```

ビルドの確認 URL は `http://localhost:4173/dungeon-core/` です。ブラウザテストを実行すると Vite Preview を起動します。

```sh
npx playwright install chromium
npm run test:e2e
```

Linux の依存ライブラリも入れる場合は `npx playwright install --with-deps chromium` を使います。公開後の疎通確認には `DUNGEON_PREVIEW_URL` に公開 URL を指定し、`npm run test:e2e -- --grep "@public"` を実行します。

## 構成

| パス | 内容 |
| --- | --- |
| `src/config.ts` | 資源、施設、ユニット、魔法、ウェーブの調整値 |
| `src/game/` · `src/world/` | ゲームルール、固定時間刻み、セーブ、生成と経路探索 |
| `src/render/` · `src/audio/` | 3Dジオラマ、カメラ、演出、合成音 |
| `src/ui/` · `src/styles/` | 日本語の HUD、操作メニュー、設定 |
| `tests/` | Vitest と Playwright の回帰テスト |
| `docs/` | [ゲーム設計](docs/GAME_DESIGN.md)、[構成](docs/ARCHITECTURE.md)、[アート](docs/ART_DIRECTION.md)、[開発記録](docs/DEVELOPMENT_LOG.md)、[ロードマップ](docs/ROADMAP.md) |

GitHub Actions がプルリクエストを検証します。公開は `main` の更新後に検証を通過した `dist/` を GitHub Pages へデプロイします。リポジトリの **Settings → Pages** で **GitHub Actions** を選び、Vite のベースパス `/dungeon-core/` を維持してください。[Vite のデプロイガイド](https://vite.dev/guide/static-deploy.html#github-pages)

## 素材とライセンス

3Dモデル、石材テクスチャ、アイコン、効果音はこのゲームのために制作したものです。Three.js は MIT、Cinzel は SIL Open Font License 1.1 で配布しています。[Three.js のライセンス](public/licenses/three.txt) · [Cinzel のライセンス](public/licenses/cinzel.txt)

プロジェクト本体のソースコードのライセンスは未確定です。

企画・設計・実装・検証に Codex を活用しました。
