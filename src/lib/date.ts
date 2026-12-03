export function formatDate(date: string | null): string {
  if (!date) return 'No deadline';
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
}

export function localDateString(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function isOverdue(date: string | null, status: string): boolean {
  return Boolean(date && status !== 'completed' && date < localDateString());
}
