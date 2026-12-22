import { index, layout, type RouteConfig, route } from "@react-router/dev/routes";

export default [
  index("routes/index.ts"),
  route("healthz", "routes/healthz.ts"),
  route("api/public/:slug", "routes/public.ts"),
  route("login", "routes/login.tsx"),
  route("logout", "routes/logout.ts"),
  layout("routes/layout.tsx", [
    route("entries", "routes/entries.tsx"),
    route("entries/new", "routes/entry-new.tsx"),
    route("entries/:id", "routes/entry-edit.tsx"),
    route("history", "routes/history.tsx"),
    route("history/:id", "routes/history-detail.tsx"),
    route("users", "routes/users.tsx"),
    route("users/new", "routes/user-new.tsx"),
    route("users/:username", "routes/user-edit.tsx"),
    route("*", "routes/not-found.tsx"),
  ]),
] satisfies RouteConfig;
