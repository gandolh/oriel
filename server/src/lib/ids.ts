export function createIdMaker(): () => string {
  let next = 0;
  return () => {
    next += 1;
    return String(next);
  };
}
