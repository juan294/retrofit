const ID = /^[0-9a-f]{32}$/;

export function isAnalysisId(id: unknown): id is string {
  return typeof id === "string" && ID.test(id);
}
