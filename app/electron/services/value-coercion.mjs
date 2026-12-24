export function asString(value, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

export function asPositiveInt(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback;
}
