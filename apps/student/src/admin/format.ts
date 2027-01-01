// The request time in the device's locale and time zone, such as "Dec 18, 2026, 2:05 PM", or
// undefined when it can't be read (the screen then says "Time not available").
export function requestedTime(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  } catch {
    // An engine without dateStyle support still shows a readable local time.
    return date.toLocaleString();
  }
}
