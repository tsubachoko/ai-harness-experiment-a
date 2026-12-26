# JSON 管理 CMS

JSON データを登録・編集し、設定に応じて HTTP で配信する小規模な CMS。ローカルだけで動き、外部サービスを使わない。

- 仕様: [`instructions/cms-spec.md`](instructions/cms-spec.md)に [`instructions/cms-spec-change-1.md`](instructions/cms-spec-change-1.md) の変更を重ねたもの（開発の進め方: [`instructions/run-procedure.md`](instructions/run-procedure.md)、[`instructions/change-procedure.md`](instructions/change-procedure.md)）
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

エントリの編集画面で「バージョン n を公開」を押すと、その時点の本文を認証なしで取得できる。公開したあとの編集は、もう一度公開するまで配信に影響しない。出力形式・エンベロープ・slug の変更は、保存するとすぐに反映される。

```sh
curl -i http://localhost:3000/api/public/my-slug
# 応答の ETag を添えると、変わっていなければ本文なしの 304 が返る
curl -i -H 'If-None-Match: W/"..."' http://localhost:3000/api/public/my-slug
```

エントリを変更できるのは、担当者（作成した人）と admin だけ。担当者は、admin が編集画面で変えられる。

## 旧版のデータからの移行

旧版（公開版と担当者がない版）の `DATA_DIR` は、新版で起動したときに自動で移行する。公開中だったエントリは同じ内容のまま公開中になり、既存のエントリの担当者は `admin` になる。移行したデータは旧版では使えないので、戻す可能性があれば、起動の前にサーバーを止めて `DATA_DIR` を複製しておく。

旧版で実際にデータを作って確かめる手順:

```sh
# 1. 旧版を別の場所に取り出し、新しい DATA_DIR で起動する
mkdir /tmp/cms-old && git archive 5a58ada | tar -x -C /tmp/cms-old
(cd /tmp/cms-old && npm ci && npm run build)
(cd /tmp/cms-old && DATA_DIR=/tmp/cms-data PORT=3001 npm start)

# 2. 別の端末でデータを作り、公開エンドポイントの応答を控えてから、旧版を Ctrl+C で止める
#    （画面 http://localhost:3001 から自由に作ってもよい）
node tests/fixtures/v1/seed.mjs http://localhost:3001 > /tmp/before.json

# 3. 同じ DATA_DIR を使って新版を起動する
npm run build && DATA_DIR=/tmp/cms-data PORT=3001 npm start

# 4. 別の端末で、応答が変わっていないことを確かめる（何も出力されなければ一致）
node -e '
  const before = JSON.parse(require("fs").readFileSync("/tmp/before.json", "utf8"));
  for (const [slug, old] of Object.entries(before))
    fetch(`http://localhost:3001/api/public/${slug}`).then(async (r) => {
      if (r.status !== old.status || (await r.text()) !== old.body) console.log("違う:", slug);
    });'
```

この手順で作ったデータを `tests/fixtures/v1/` に置いてあり、`npm run check` が毎回同じことを確かめる。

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
| `npm test` | 単体テスト（検証規則、JSON の整形、サービス層、旧データの移行） |
| `npm run build` → `npm run e2e` | `npm start` で起動した本番ビルドを、ブラウザと HTTP で確かめる |

単体テストと E2E は、終わるたびに「履歴を再生した結果」と実際のデータが一致することも確かめる（`tests/integrity.ts`）。

E2E は、テストごとに空きポートと一時ディレクトリを使うので、手元の `./data` には触れない。Chromium がなければ先に `npx playwright install chromium` を実行する。
