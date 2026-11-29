export function mergeUniqueR2Images(existing, incoming) {
  const byKey = new Map();
  for (const item of [...(Array.isArray(existing) ? existing : []), ...(Array.isArray(incoming) ? incoming : [])]) {
    if (item && typeof item.key === "string" && item.key) byKey.set(item.key, item);
  }
  return [...byKey.values()];
}

export function resolveR2NextCursor(requestedCursor, responseCursor, hasMore) {
  if (!hasMore || typeof responseCursor !== "string" || !responseCursor) return null;
  if (requestedCursor && responseCursor === requestedCursor) return null;
  return responseCursor;
}
