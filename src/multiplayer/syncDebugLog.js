// Debug-tab details for a SyncManager event. Version 0 and isActivePlayer
// false are real values and must stay in the log. A missing version falls
// back to the sync manager's local version so the line never prints
// version=undefined.

export function syncDebugLogDetails(event, data, syncManager) {
  if (event === 'push_stale_blocked') {
    const localVersion = numericVersion(data?.localVersion, syncManager);
    return {
      version: localVersion,
      localVersion,
      remoteVersion: data?.remoteVersion ?? null,
      localSeq: data?.localSeq ?? null,
      remoteSeq: data?.remoteSeq ?? null,
      confirmedSeat: data?.confirmedSeat ?? null,
      remoteSeat: data?.remoteSeat ?? null,
      isActivePlayer: activeFlag(data, syncManager),
    };
  }

  const payload = data && typeof data === 'object' && !(data instanceof Error) ? data : {};
  return {
    version: numericVersion(
      payload.version ?? payload.attemptedVersion ?? payload.localVersion,
      syncManager,
    ),
    currentPlayerId: payload.currentPlayerId ?? payload.currentPlayer ?? null,
    isActivePlayer: activeFlag(payload, syncManager),
  };
}

function numericVersion(value, syncManager) {
  if (value != null && value !== '' && Number.isFinite(Number(value))) return Number(value);
  const local = syncManager?.localVersion;
  if (local != null && local !== '' && Number.isFinite(Number(local))) return Number(local);
  return 0;
}

function activeFlag(data, syncManager) {
  if (data && typeof data === 'object' && typeof data.isActivePlayer === 'boolean') {
    return data.isActivePlayer;
  }
  if (typeof syncManager?.checkIsActivePlayer === 'function') {
    return !!syncManager.checkIsActivePlayer();
  }
  return false;
}
