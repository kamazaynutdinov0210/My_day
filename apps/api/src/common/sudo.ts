/** How long a step-up ("sudo") verification stays valid (V2-09). */
export const SUDO_FRESH_MS = 10 * 60_000;

export function isSudoFresh(sudoVerifiedAt: Date | string | null | undefined, now = new Date()): boolean {
  if (!sudoVerifiedAt) return false;
  const at = sudoVerifiedAt instanceof Date ? sudoVerifiedAt.getTime() : new Date(sudoVerifiedAt).getTime();
  if (Number.isNaN(at)) return false;
  return now.getTime() - at >= 0 && now.getTime() - at <= SUDO_FRESH_MS;
}
