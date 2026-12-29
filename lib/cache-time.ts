export function isFresh(timestamp: number | null, maxAgeMs: number) {
  if (typeof timestamp !== "number") return false;
  const age = Date.now() - timestamp;
  return age >= 0 && age < maxAgeMs;
}
