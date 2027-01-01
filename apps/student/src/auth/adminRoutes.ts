// The accounts service's two admin routes (#73): the only addresses `session.adminRequest` sends to,
// and the only ones whose error bodies may carry an admin code.
export const adminRoutes = {
  list: "/v1/admin/access-requests",
  decide: "/v1/admin/access-decisions",
} as const;

const adminPathnames: ReadonlySet<string> = new Set(Object.values(adminRoutes));

// Whether `path` is exactly one of those, with or without a query. An exact match, because fetch
// resolves dot segments: "/v1/admin/../scores" would reach a student route without the approval check.
export const isAdminRoute = (path: string) =>
  adminPathnames.has(path.split("?", 1)[0]);
