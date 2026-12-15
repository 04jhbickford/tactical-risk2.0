// Remote snapshot handler. A changed round, seat, or phase drops the local
// move gesture. A same-epoch load leaves a selection that still belongs
// to this seat.

export function applyRemoteMovementReset(gameState, {
  resetMovementUi = null,
  cancelMovement = null,
  clearDrag = null,
} = {}) {
  if (!gameState?._movementEpochChanged) return false;
  if (typeof resetMovementUi === 'function') resetMovementUi();
  if (typeof cancelMovement === 'function') cancelMovement();
  if (typeof clearDrag === 'function') clearDrag();
  gameState._movementEpochChanged = false;
  return true;
}
