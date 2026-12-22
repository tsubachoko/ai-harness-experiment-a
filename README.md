# JSON 管理 CMS

JSON データを登録・編集し、設定に応じて HTTP で配信する小規模な CMS。ローカルだけで動き、外部サービスを使わない。

- 仕様: [`instructions/cms-spec.md`](instructions/cms-spec.md)（開発の進め方: [`instructions/run-procedure.md`](instructions/run-procedure.md)）
- 設計と、仕様の解釈で決めたこと: [`docs/design.md`](docs/design.md)
- 作業の記録: [`reports/`](reports/)

## 起動

Node.js 22.22 以上が必要（React Router 8 の要件）。

```sh
npm ci
npm run build
npm start        # http://localhost:3000
```

| 環境変数 | 既定値 | 内容 |
| --- | --- | --- |
| `PORT` | `3000` | 待ち受けるポート。使用中なら起動に失敗する |
| `DATA_DIR` | `./data` | データの置き場所。なければ作成し、初期ユーザーを登録する |

初期ユーザー: `admin` / `admin1234`、`editor` / `editor1234`、`viewer` / `viewer1234`

データを最初からやり直すには、サーバーを止めて `DATA_DIR` を消す。起動時に出る `ExperimentalWarning: SQLite` は、Node.js 組み込みの SQLite を使っているためで、問題ない。

## 公開された JSON を取得する

エントリの編集画面で「公開する」を選んで保存すると、認証なしで取得できる。

```sh
curl http://localhost:3000/api/public/my-slug
```

## 開発

```sh
npm run dev      # 変更を自動で反映する開発サーバー（http://localhost:5173）
npm run check    # すべての検証（約 15 秒）。コミット前に通す
npm run fix      # 整形と、自動で直せる Lint の修正
```

`npm run check` は次をまとめて行う。個別にも実行できる。

| コマンド | 内容 |
| --- | --- |
| `npm run lint` | Biome（整形、Lint、アクセシビリティ） |
| `npm run typecheck` | 型検査 |
| `npm test` | 単体テスト（検証規則、JSON の整形、サービス層） |
| `npm run build` → `npm run e2e` | `npm start` で起動した本番ビルドを、ブラウザと HTTP で確かめる |

E2E は、テストごとに空きポートと一時ディレクトリを使うので、手元の `./data` には触れない。Chromium がなければ先に `npx playwright install chromium` を実行する。
