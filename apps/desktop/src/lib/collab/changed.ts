/**
 * Where a text changed, from its two versions: what lies between the part
 * both begin with and the part both end with.
 *
 * One range, which is what an agent's write of a passage is. A write that
 * touches the top and the bottom of a file gives the whole stretch between;
 * that is still where to look.
 */
export function changedRange(
  before: string,
  after: string,
): { from: number; to: number } | null {
  if (before === after) return null;
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before.charCodeAt(start) === after.charCodeAt(start)) start += 1;
  let end = 0;
  while (
    end < shorter - start &&
    before.charCodeAt(before.length - 1 - end) === after.charCodeAt(after.length - 1 - end)
  ) {
    end += 1;
  }
  return { from: start, to: after.length - end };
}
