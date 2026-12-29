// I-Regexp (RFC 9485): the small regular expression language that every regex engine agrees on.
// parsePattern checks the syntax and returns the same expression for JavaScript.

const CATEGORY = /^(L[lmotu]?|M[cen]?|N[dlo]?|P[cdefios]?|Z[lps]?|S[ckmo]?|C[cfno]?)$/;
const SINGLE_ESCAPES = new Set([..."()*+-.?[\\]^nrt{|}"]);

class PatternError extends Error {}

/** Returns the JavaScript source of an I-Regexp, anchored to the whole value. Throws when invalid. */
export function patternToSource(pattern) {
  const chars = [...pattern];
  let i = 0;
  const fail = (message) => {
    throw new PatternError(`${message} (at character ${i + 1})`);
  };

  function escape(inClass) {
    i++;
    const c = chars[i];
    if (c === "p" || c === "P") {
      if (chars[i + 1] !== "{") fail("\\p needs a category in braces, such as \\p{L}");
      const end = chars.indexOf("}", i);
      const name = end === -1 ? "" : chars.slice(i + 2, end).join("");
      if (!CATEGORY.test(name)) fail(`unknown character category "${name}"`);
      i = end + 1;
      return { source: `\\${c}{${name}}`, single: false };
    }
    if (c === undefined || !SINGLE_ESCAPES.has(c)) {
      const hint = { d: "[0-9]", w: "[A-Za-z0-9_]", s: "[ \\t\\n\\r]" }[c];
      fail(`\\${c ?? ""} is not allowed${hint ? `; write ${hint}` : ""}`);
    }
    i++;
    return { source: c === "-" && !inClass ? "-" : `\\${c}`, single: true };
  }

  function classChar() {
    const c = chars[i];
    if (c === "\\") return escape(true);
    if (c === undefined || c === "[" || c === "]" || c === "-") {
      fail(c === undefined ? "[ is never closed" : `"${c}" must be escaped inside [ ]`);
    }
    i++;
    return { source: c === "^" ? "\\^" : c, single: true };
  }

  function charClass() {
    i++;
    let out = "[";
    if (chars[i] === "^") {
      out += "^";
      i++;
    }
    let count = 0;
    if (chars[i] === "-") {
      out += "\\-";
      i++;
      count++;
    }
    while (chars[i] !== "]") {
      if (chars[i] === "-" && chars[i + 1] === "]" && count > 0) {
        out += "\\-";
        i++;
        break;
      }
      const from = classChar();
      out += from.source;
      count++;
      if (from.single && chars[i] === "-" && chars[i + 1] !== "]") {
        i++;
        const to = classChar();
        if (!to.single) fail("a range must end with a single character");
        out += `-${to.source}`;
      }
    }
    if (count === 0) fail("[ ] cannot be empty");
    i++;
    return `${out}]`;
  }

  function quantifier() {
    const c = chars[i];
    if (c === "*" || c === "+" || c === "?") {
      i++;
      return c;
    }
    if (c !== "{") return "";
    const end = chars.indexOf("}", i);
    const body = end === -1 ? "" : chars.slice(i + 1, end).join("");
    const m = /^(\d{1,4})(,(\d{1,4})?)?$/.exec(body);
    if (!m) fail("{ must be followed by a count such as {2} or {2,5}");
    if (m[3] !== undefined && Number(m[3]) < Number(m[1])) fail("the counts are in the wrong order");
    i = end + 1;
    return `{${body}}`;
  }

  function expression(depth) {
    let out = "";
    while (i < chars.length) {
      const c = chars[i];
      if (c === "|") {
        out += "|";
        i++;
        continue;
      }
      if (c === ")") {
        if (depth === 0) fail(") has no matching (");
        return out;
      }
      let atom;
      if (c === "(") {
        i++;
        if (chars[i] === "?") fail("(? groups are not allowed");
        const inner = expression(depth + 1);
        if (chars[i] !== ")") fail("( is never closed");
        i++;
        atom = `(?:${inner})`;
      } else if (c === "[") atom = charClass();
      else if (c === "\\") atom = escape(false).source;
      else if (c === ".") {
        i++;
        atom = "[^\\n\\r]";
      } else if (c === "^" || c === "$") {
        fail(`"${c}" is not needed: a pattern always matches the whole value`);
      } else if ("*+?{}]".includes(c)) fail(`"${c}" must be escaped`);
      else {
        i++;
        atom = c === "/" ? "\\/" : c;
      }
      out += atom + quantifier();
    }
    return out;
  }

  return `^(?:${expression(0)})$`;
}

export function compilePattern(pattern) {
  return new RegExp(patternToSource(pattern), "u");
}

/** null when the pattern is valid, otherwise the reason it is not. */
export function patternProblem(pattern) {
  try {
    compilePattern(pattern);
    return null;
  } catch (err) {
    return err.message;
  }
}
