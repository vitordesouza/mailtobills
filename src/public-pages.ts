// Only these paths have public policy documents. The same list drives the
// build, navigation, public HTTP routes and offline review copy.
export const policies = new Map([
  ["/termos", { title: "Termos e condições", source: "terms" }],
  ["/reembolsos", { title: "Política de reembolso", source: "refunds" }],
  ["/privacidade", { title: "Privacidade", source: "privacy" }],
]);

export function isPublicPage(path: string) {
  return path === "/" || path === "/exemplo" || policies.has(path);
}
