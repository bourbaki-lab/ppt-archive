/** The names that are read from an object of this type. Every one has to be listed, so the list cannot fall behind the type. */
export type Keys<T> = Record<keyof T, 1>;

/**
 * A name nobody reads is a word or a number that goes missing from the picture without a sound.
 * So it is said out loud, with the names that do work there.
 */
export function strayKeys(of: object, known: object, where = ""): string | null {
  const odd = Object.keys(of).filter((k) => !Object.hasOwn(known, k));
  return odd.length ? `${where && where + "에 적은 "}${odd.map((k) => `"${k}"`).join(", ")}는 그림에 나오지 않습니다. 여기에 쓸 수 있는 이름: ${Object.keys(known).join(", ")}` : null;
}
