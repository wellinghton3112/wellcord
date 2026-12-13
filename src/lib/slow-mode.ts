// Opções de slow mode (mesmos valores do Discord)
export const SLOW_MODE_OPTIONS = [0, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 21600];

export function formatSlowMode(seconds: number): string {
  if (seconds <= 0) return "Desativado";
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${seconds / 60}min`;
  return `${seconds / 3600}h`;
}
