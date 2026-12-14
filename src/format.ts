export function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return "0B";
  if (bps < 1024) return `${Math.round(bps)}B`;
  const kb = bps / 1024;
  if (kb < 1024) return `${kb >= 100 ? Math.round(kb) : kb.toFixed(0)}K`;
  const mb = kb / 1024;
  return `${mb >= 10 ? mb.toFixed(0) : mb.toFixed(1)}M`;
}

export function formatSpeedPair(upBps: number, downBps: number): string {
  return `↑${formatSpeed(upBps)} ↓${formatSpeed(downBps)}`;
}
