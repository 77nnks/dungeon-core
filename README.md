# DUNGEON CORE — ダンジョンの心臓

勇者が攻略するダンジョンを、あなた自身が作る。

**[ブラウザで遊ぶ](https://77nnks.github.io/dungeon-core/)** · マウスとキーボードを備えた PC 向け。WebGL 2 が必要です。

![ダンジョンコアが浮かぶタイトル画面](docs/screenshots/title.jpg)

地下の心臓となり、岩盤を掘って資源を集め、罠や魔力砲台を置き、魔物を召喚して冒険者を迎え撃つ3Dダンジョン防衛ゲームです。難易度は入門・標準・苛烈の3段階です。第10波の勇者を倒すと、育てた拠点で深層防衛に進めます。

| 採掘と近道候補 | ウェーブ中 | 発展したダンジョン |
| --- | --- | --- |
| ![採掘中のミニマップと短縮距離](docs/screenshots/dungeon.jpg) | ![最初のウェーブで交戦中](docs/screenshots/combat.jpg) | ![最終波前の防衛拠点](docs/screenshots/developed.jpg) |

## 遊び方

1. 「ニューゲーム」で難易度を選びます。同じシードで初期通路と鉱脈の配置を再現できます。
2. コア脇の金鉱脈を掘り、床に召喚室と魔力砲台を建てます。初回は3Dマップに建設候補が表示されます。
3. 床の矢印とミニマップでコアへの侵入経路を確認します。採掘ツールを選ぶと近道候補が水色の枠で表示され、該当する岩にカーソルを合わせると短縮距離が分かります。
4. 魔物を召喚して防衛地点を決め、「ウェーブ開始」で迎撃します。戦闘中は追加召喚や魔法で支援できます。スライムは敵を減速させ、補助施設の訓練室と回復室は周囲の味方を支援します。
5. ウェーブを防衛したら、刻印や資源からなる3つの候補から報酬を選びます。勇者撃破後は、「深層防衛へ進む」で第11波以降に挑めます。

準備中の進行と勇者撃破時の拠点を同じブラウザに自動保存します。戦闘中にページを閉じた場合は、そのウェーブの準備から続けられます。v1.0.0 と v1.1.0 のセーブでは、保存時の地形と施設を引き継ぎます。v1.0.0 のセーブと記録は難易度「標準」で読み込まれます。

タイトルの「遠征記録」で、難易度別の最高記録と実績を確認できます。設定では音量、環境音、描画品質を変更できます。

![第1波を防衛した後の報酬選択](docs/screenshots/boons.jpg)

## 操作

| 入力 | 操作 |
| --- | --- |
| 左クリック / 右クリック | 選択・配置 / ツール解除 |
| ホイール / 中ボタンドラッグ | ズーム / カメラ移動 |
| `WASD` / `Q` `E` / `F` | カメラ移動 / 回転 / コアにフォーカス |
| `1`–`7` / `8` / `9` | 採掘と建設 / 防衛地点 / 召喚 |
| `B` / `M` / `P` | 補助施設 / ミニマップの表示切替 / 3D画面をPNGで保存 |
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

Linux の依存ライブラリも入れる場合は `npx playwright install --with-deps chromium` を使います。インストール済みの Chrome と GPU を使う場合は、環境変数 `DUNGEON_HARDWARE=1` を指定します。公開後の疎通確認は `DUNGEON_PREVIEW_URL` に公開 URL を指定し、`npm run test:e2e -- --grep "@public"` を実行します。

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
