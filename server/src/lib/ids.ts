/** A counter that makes ids "1", "2", ... unique within one connection. */
export function createIdMaker(): () => string {
  let next = 0;
  return () => {
    next += 1;
    return String(next);
  };
}
