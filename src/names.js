// Naming rules, and suggestions that turn a bad name into a good one.
const LETTERS = { æ: "ae", ø: "o", å: "a", ß: "ss", đ: "d", ł: "l", þ: "th", ð: "d", œ: "oe" };

const STYLES = {
  SnakeName: "lower case words with _ between, such as due_date",
  PascalName: "words with a capital first letter, such as OrderLine",
  CamelName: "camelCase, such as sendMail",
  OperationName: "camelCase, optionally after a group and a dot, such as task.create",
  EnumValue: "letters, digits and _, starting with a letter, such as in_progress",
};

export const isNameRule = (ref) => Object.hasOwn(STYLES, ref);
export const describeStyle = (rule) => STYLES[rule];

const words = (s) =>
  s
    .replace(/[æøåßđłþðœ]/giu, (c) => {
      const plain = LETTERS[c.toLowerCase()];
      return c === c.toLowerCase() ? plain : plain[0].toUpperCase() + plain.slice(1);
    })
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);

const capital = (w) => w[0].toUpperCase() + w.slice(1);
const camel = (ws) => ws.map((w, i) => (i ? capital(w) : w[0].toLowerCase() + w.slice(1))).join("");

/** A valid name close to `name`, or null when nothing sensible is left. */
export function suggestName(rule, name) {
  const ws = words(name);
  while (ws.length && /^[0-9]/.test(ws[0])) ws.shift();
  if (!ws.length) return null;
  let out;
  if (rule === "SnakeName") out = ws.join("_").toLowerCase();
  else if (rule === "PascalName") out = ws.map(capital).join("");
  else if (rule === "EnumValue") out = ws.join("_");
  else if (rule === "OperationName" && name.includes(".")) {
    const i = name.indexOf(".");
    const parts = [words(name.slice(0, i)), words(name.slice(i + 1))].filter((p) => p.length);
    out = parts.map(camel).join(".");
  } else out = camel(ws);
  return out.length <= 60 && out !== name ? out : null;
}

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

const parts = (s) =>
  s
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/**
 * " Did you mean ...?" when one of the options is close to `name`, otherwise "".
 * Close is a few letters apart, or the only option with the same words and more: weight and weight_kg.
 */
export function didYouMean(name, options) {
  let best = null;
  let bestDistance = Math.max(1, Math.floor(name.length / 3)) + 1;
  for (const o of options) {
    const d = distance(name.toLowerCase(), o.toLowerCase());
    if (d < bestDistance) {
      best = o;
      bestDistance = d;
    }
  }
  if (!best) {
    const mine = parts(name);
    const close = options.filter((o) => {
      const theirs = parts(o);
      const [few, many] = mine.length <= theirs.length ? [mine, theirs] : [theirs, mine];
      return few.length > 0 && few.every((w) => many.includes(w));
    });
    if (close.length === 1) [best] = close;
  }
  return best ? ` Did you mean "${best}"?` : "";
}
