import useSessionStore from "../store/sessionStore";

/**
 * "Frequently used first" for the dropdowns.
 *
 * Every time a user picks an option in a dropdown (a customer, an item, a broker, a supplier, a transporter ...)
 * it is counted here, per user and organisation, in the browser's localStorage. The dropdown then lists the
 * options that user picks most - recent picks count more - above the rest (see antdFrequentSelect.js).
 *
 * A dropdown is told apart by its form field id (customer_id, broker_id, items_0_item_name -> items_#_item_name),
 * so the same field in two screens shares what was learned; a dropdown without an id uses its placeholder.
 */

const PREFIX = "dms.frequentSelect.v1";

/** how many options are lifted to the top of a dropdown */
export const MAX_FREQUENT = 8;
/** a dropdown with fewer options than this is left alone (a short list is already easy to scan) */
export const MIN_OPTIONS = 6;
/** a pick loses half of its weight after this long, so what is used now beats what was used long ago */
const HALF_LIFE_MS = 45 * 24 * 60 * 60 * 1000;
/** at most this many picks are remembered per dropdown (the weakest are forgotten first) */
const MAX_REMEMBERED = 40;

let cache = { key: null, data: {} };

const storageKey = () => {
  const s = useSessionStore.getState();
  const uid = s.user?.user_id ?? s.user?.userId ?? s.user?.email ?? "user";
  return `${PREFIX}:${s.currentOrgId ?? "-"}:${uid}`;
};

// { [scope]: { [value]: [count, lastPickedAt] } }
const read = () => {
  const key = storageKey();
  if (cache.key !== key) {
    let data = {};
    try {
      const raw = localStorage.getItem(key);
      if (raw) data = JSON.parse(raw) || {};
    } catch {
      data = {};
    }
    cache = { key, data };
  }
  return cache.data;
};

const write = () => {
  try {
    localStorage.setItem(cache.key, JSON.stringify(cache.data));
  } catch {
    /* storage full / blocked: the order just is not remembered */
  }
};

// another tab picked something: read it again next time
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key && e.key.startsWith(PREFIX)) cache = { key: null, data: {} };
  });
}

/** the key of an option value; null when it cannot be remembered (object, empty ...) */
export const valueKey = (value) => {
  if (value && typeof value === "object" && "value" in value) return valueKey(value.value);
  if (typeof value === "string") return value === "" ? null : value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
};

/** which dropdown this is: its form field id with the row numbers taken out, else its placeholder */
export const scopeOf = (id, placeholder) => {
  if (id) return String(id).replace(/(^|_)\d+(?=_|$)/g, "$1#");
  if (typeof placeholder === "string" && placeholder.trim()) return `ph:${placeholder.trim().toLowerCase()}`;
  return null;
};

const score = ([count, at], now) => count * Math.pow(0.5, Math.max(0, now - at) / HALF_LIFE_MS);

/** count one pick of `value` in the dropdown `scope` */
export const recordSelection = (scope, value) => {
  const v = valueKey(value);
  if (!scope || v === null) return;
  const entries = (read()[scope] ||= {});
  const old = entries[v];
  entries[v] = [(old ? old[0] : 0) + 1, Date.now()];
  const keys = Object.keys(entries);
  if (keys.length > MAX_REMEMBERED) {
    const now = Date.now();
    keys
      .sort((a, b) => score(entries[a], now) - score(entries[b], now))
      .slice(0, keys.length - MAX_REMEMBERED)
      .forEach((k) => delete entries[k]);
  }
  write();
};

/** Map of option value -> place (0 = first) of the most used options of the dropdown; null when nothing is learned yet */
export const getRanks = (scope) => {
  if (!scope) return null;
  const entries = read()[scope];
  if (!entries) return null;
  const now = Date.now();
  const top = Object.entries(entries)
    .map(([v, e]) => ({ v, s: score(e, now), at: e[1] }))
    .sort((a, b) => b.s - a.s || b.at - a.at)
    .slice(0, MAX_FREQUENT);
  return top.length ? new Map(top.map((x, i) => [x.v, i])) : null;
};
