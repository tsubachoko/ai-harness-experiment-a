import type { Issue } from "~/lib/model";

/** 利用者に理由を示して断る操作。それ以外の例外は不具合として扱う。 */
export class Rejected extends Error {
  readonly status: number;
  readonly issues: Issue[];

  constructor(status: number, issues: Issue[] | string) {
    const list = typeof issues === "string" ? [{ message: issues }] : issues;
    super(list.map((issue) => issue.message).join(" / "));
    this.status = status;
    this.issues = list;
  }
}
