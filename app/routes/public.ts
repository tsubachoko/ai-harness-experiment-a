import { formatJson } from "~/lib/json";
import { getDb } from "~/server/db.server";
import { getPublication } from "~/server/entries.server";
import type { Route } from "./+types/public";

const HEADERS = {
  "Content-Type": "application/json",
  // 設定の変更をすぐ反映させるため、途中の経路に応答を残さない
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

export function loader({ params }: Route.LoaderArgs) {
  const publication = getPublication(getDb(), params.slug);
  if (!publication) return Response.json({ error: "not found" }, { status: 404, headers: HEADERS });
  const { slug, version, savedAt, body, outputFormat } = publication;
  const text = publication.outputEnvelope
    ? `{"slug":${JSON.stringify(slug)},"version":${version},"updatedAt":${JSON.stringify(savedAt)},"data":${body}}`
    : body;
  return new Response(stream(formatJson(text, outputFormat)), { headers: HEADERS });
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
