/** Collision-free id for layers (Date.now() alone can repeat within the same millisecond). */
export function newLayerId(): string {
  const uuid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `layer-${uuid}`;
}
