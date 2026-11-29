// Product versions are `X.Y.Z` or `X.Y.Z.R`. A missing fourth part means revision 0,
// so `1.8.2` and `1.8.2.0` are the same release.

export function parseProductVersion(value) {
  if (typeof value !== "string") return null;
  const parts = value.trim().split(".");
  if (parts.length < 3 || parts.length > 4) return null;
  if (parts.some((part) => !/^\d+$/.test(part))) return null;
  const numbers = parts.map((part) => Number(part));
  if (numbers.some((part) => !Number.isSafeInteger(part) || part < 0)) return null;
  while (numbers.length < 4) numbers.push(0);
  return numbers;
}

export function compareProductVersions(left, right) {
  const leftParts = parseProductVersion(left);
  const rightParts = parseProductVersion(right);
  if (!leftParts || !rightParts) {
    throw new TypeError("Product versions must contain three or four numeric parts");
  }
  for (let index = 0; index < 4; index += 1) {
    if (leftParts[index] !== rightParts[index]) {
      return leftParts[index] > rightParts[index] ? 1 : -1;
    }
  }
  return 0;
}
