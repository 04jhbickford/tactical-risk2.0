// Desktop refresh reloads the local autosave into the phase it was saved in.
// Online matches stay on the multiplayer resume path. A missing save stays
// on the home screen.

const LOCAL_RESUME_PHASES = new Set([
  'playing',
  'unit_placement',
  'capital_placement',
  'territory_draft',
]);

export function shouldResumeLocalDesktopSave({
  width,
  save,
  onlineMatch = false,
} = {}) {
  const n = Number(width);
  if (!Number.isFinite(n) || n < 1024) return false;
  if (onlineMatch) return false;
  if (!save || typeof save !== 'object') return false;
  if (save.isMultiplayer) return false;
  return LOCAL_RESUME_PHASES.has(save.phase);
}
