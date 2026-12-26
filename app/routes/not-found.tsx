import { denied, requireUser } from "~/server/http.server";
import type { Route } from "./+types/not-found";

export { ErrorScreen as ErrorBoundary } from "~/components/messages";

export async function loader({ request }: Route.LoaderArgs) {
  await requireUser(request);
  throw denied(404, "ページが見つかりません");
}

export const action = loader;

export default function NotFound() {
  return null;
}
