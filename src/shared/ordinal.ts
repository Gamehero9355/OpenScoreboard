/** 1 -> "1st", 2 -> "2nd", 4 -> "4th". */
export function ordinal(value: number): string {
  const suffixes = ['th', 'st', 'nd', 'rd'];
  const mod = value % 100;

  return `${value}${suffixes[(mod - 20) % 10] ?? suffixes[mod] ?? 'th'}`;
}
