export type Time = number | [number, number];
export interface Clock<T extends Time> {
  name: string;
  from(n: number, d?: number): T;
  add(a: T, b: T): T;
  sub(a: T, b: T): T;
  cmp(a: T, b: T): number;
}
function safe(n: number) {
  if (!Number.isSafeInteger(n)) throw new RangeError("unsafe integer");
  return n;
}
function fraction(n: number, d = 1): [number, number] {
  safe(n); safe(d);
  if (d <= 0) throw new RangeError("invalid denominator");
  let a = Math.abs(n), b = d;
  while (b) [a, b] = [b, a % b];
  return [n / a, d / a];
}
function combine([a,b]: number[], [c,d]: number[], sign: number) {
  return fraction(safe(safe(a*d) + sign*safe(b*c)), safe(b*d));
}
export const rational: Clock<[number,number]> = {
  name: "rational", from: fraction,
  add: (a,b) => combine(a,b,1), sub: (a,b) => combine(a,b,-1),
  cmp: ([a,b],[c,d]) => Math.sign(safe(safe(a*d)-safe(c*b)))
};
export const tick: Clock<number> = {
  name: "tick960",
  from(n,d=1) {
    safe(n); safe(d);
    if (d <= 0 || safe(n*960) % d) throw new RangeError("off 960-PPQ grid");
    return safe(n*960/d);
  },
  add: (a,b) => safe(a+b), sub: (a,b) => safe(a-b), cmp: (a,b) => Math.sign(a-b)
};
