import { createHash } from "node:crypto";
import { matchesEtag } from "~/lib/etag";
import { formatJson } from "~/lib/json";
import { getDb } from "~/server/db.server";
import { getPublication } from "~/server/entries.server";
import type { Route } from "./+types/public";

const HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

export function loader({ request, params }: Route.LoaderArgs) {
  const publication = getPublication(getDb(), params.slug);
  if (!publication) return Response.json({ error: "not found" }, { status: 404, headers: HEADERS });
  const { slug, version, savedAt, body, outputFormat, publicationId } = publication;
  const text = publication.outputEnvelope
    ? `{"slug":${JSON.stringify(slug)},"version":${version},"updatedAt":${JSON.stringify(savedAt)},"data":${body}}`
    : body;
  // 公開の番号も含め、公開し直したら、内容が前と同じでも古い ETag を無効にする（F-API-4）。
  // 応答は経路で圧縮されることがあるので、バイト単位の一致を約束しない弱い ETag にする
  const hash = createHash("sha256").update(`${publicationId}\n${outputFormat}\n${text}`);
  const etag = `W/"${hash.digest("base64url")}"`;
  // 手元に残してよいが、使う前に必ず確認させる。設定の変更や非公開をすぐ反映させるため
  const headers = { ...HEADERS, "Cache-Control": "no-cache", ETag: etag };
  if (matchesEtag(request.headers.get("If-None-Match"), etag)) {
    const { "Content-Type": _, ...rest } = headers;
    return new Response(null, { status: 304, headers: rest });
  }
  return new Response(stream(formatJson(text, outputFormat)), { headers });
}

export const action = () =>
  Response.json(
    { error: "method not allowed" },
    { status: 405, headers: { ...HEADERS, Allow: "GET, HEAD" } },
  );

const CHUNK = 64 * 1024;

function stream(parts: Generator<string>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    pull(controller) {
      let chunk = "";
      while (chunk.length < CHUNK) {
        const { done, value } = parts.next();
        if (done) {
          if (chunk) controller.enqueue(encoder.encode(chunk));
          controller.close();
          return;
        }
        chunk += value;
      }
      controller.enqueue(encoder.encode(chunk));
    },
  });
}
