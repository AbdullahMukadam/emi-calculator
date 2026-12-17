export function devWarn(...args: unknown[]) {
  if (!import.meta.env.DEV) return;
  console.warn(...args);
}
