import { getDb } from "~/server/db.server";

export function loader() {
  getDb().prepare("SELECT 1").get();
  return new Response("ok", { headers: { "Cache-Control": "no-store" } });
}
