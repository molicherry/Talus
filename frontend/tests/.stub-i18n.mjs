// Minimal stand-in for src/i18n so src/lib/api-error.ts can run under Node.
// Only the surface api-error.ts touches is provided.
export default {
  has: () => false,
  t: (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key),
};
