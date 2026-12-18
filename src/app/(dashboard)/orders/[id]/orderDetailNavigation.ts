export function isTaskReturnHref(raw: string) {
  if (/^\/tasks(?:[?#]|$)/.test(raw)) return true;
  if (!raw.startsWith("/?")) return false;
  const query = raw.slice(2).split("#", 1)[0];
  const work = new URLSearchParams(query).getAll("work");
  return work.length === 1 && work[0] === "1";
}
