/** Whole days from `todayIso` until `deadlineIso` (negative once past). */
export function daysRemaining(deadlineIso: string, todayIso: string): number {
  const deadline = new Date(`${deadlineIso}T00:00:00Z`).getTime();
  const today = new Date(`${todayIso}T00:00:00Z`).getTime();
  if (Number.isNaN(deadline) || Number.isNaN(today)) throw new RangeError("Invalid ISO date");
  return Math.round((deadline - today) / 86_400_000);
}
