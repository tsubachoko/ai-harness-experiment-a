# JSON CMS

- 仕様は `instructions/cms-spec.md`、解釈の決定は `docs/design.md`。迷ったら先に後者を見る。決めたらそこに足す。
- `npm run check` が全検証（Lint・型・単体・ビルド・E2E、約 15 秒）。コミット前に必ず通す。失敗したものだけ出力される。
- 1 件だけ試す: `npx vitest run -t "名前"` / `npm run build && npx playwright test --trace off -g "名前"`（E2E はビルド済みの本番サーバーに対して走る）。
- 変更操作は `app/server/` の関数 1 つ = 1 トランザクション。その中で `authorize` → 検証 → 本体と `record` の順に書く。画面側に規則を書かない。
- 本文の JSON は値に変換して書き戻さない（数値やキー順が変わる）。`formatJson` を使う。
- 見た目を変えたら、画面を撮って自分の目で確かめる。E2E は「文字が出ているか」しか見ていない。
