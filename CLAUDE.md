# JSON CMS

- 仕様は `instructions/cms-spec.md` に `instructions/cms-spec-change-1.md` を重ねたもの（食い違いは後者）。解釈の決定は `docs/design.md`。迷ったら先に `docs/design.md` を見る。決めたらそこに足す。
- `npm run check` が全検証（Lint・型・単体・ビルド・E2E、約 15 秒）。失敗したものだけ出力される。コミットは必ず `npm run fix && npm run check && git commit …` の 1 コマンドで行う。検証のあとに 1 文字でも直したら、最初からやり直す。
- 1 件だけ試す: `npx vitest run -t "名前"` / `npm run build && npx playwright test --trace off -g "名前"`（E2E はビルド済みの本番サーバーに対して走る）。
- 変更操作は `app/server/` の関数 1 つ = 1 トランザクション。その中で `authorize` → `assertCanChange`（担当者）→ 検証 → 本体と `record` の順に書く。画面側に規則を書かない。
- スキーマを変えるときは `db.server.ts` の `MIGRATIONS` の後ろに足す。出荷した手順は書き換えない。
- 本文の JSON は値に変換して書き戻さない（数値やキー順が変わる）。`formatJson` を使う。
- 見た目を変えたら、画面を撮って自分の目で確かめる。E2E は「文字が出ているか」しか見ていない。
