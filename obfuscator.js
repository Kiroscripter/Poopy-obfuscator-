// api/obfuscator.js
// Configurable text-only obfuscator. Replace/enhance with your real obfuscator when ready.

const crypto = require('crypto');

const LUA_KEYWORDS = new Set([
  "and","break","do","else","elseif","end","false","for","function","goto","if","in","local",
  "nil","not","or","repeat","return","then","true","until","while"
]);

// very small safe list of globals we prefer not to mangle by default
const SAFE_GLOBALS = new Set([
  "game","workspace","script","require","Instance","Vector3","CFrame","math","string","table",
  "pairs","ipairs","next","print","warn","Vector2","Enum","workspace","Players","RunService"
]);

// helper: simple comment stripper (line and --[[block]])
function stripComments(code) {
  // naive removal — doesn't understand strings — good enough for many cases
  code = code.replace(/--\[\[[\s\S]*?\]\]/g, "");
  code = code.replace(/--[^\n]*/g, "");
  return code;
}

// tiny minifier: remove excessive newlines and trim trailing spaces
function minify(code) {
  // keep newlines short but maintain readability (not aggressive)
  return code.replace(/\r/g, "").replace(/\n{2,}/g, "\n").split("\n").map(l => l.trim()).join("\n");
}

// identifier mangle: rename local-looking identifiers to short tokens
function mangleIdentifiers(code, preserve = new Set()) {
  // matches words that look like identifiers
  const identifierRe = /\b([A-Za-z_][A-Za-z0-9_]*)\b/g;
  const idMap = new Map();
  let counter = 0;
  function nextId() { counter++; return "_a" + (counter).toString(36); }

  return code.replace(identifierRe, (match) => {
    if (LUA_KEYWORDS.has(match)) return match;
    if (preserve.has(match)) return match;
    if (SAFE_GLOBALS.has(match)) return match;
    if (!idMap.has(match)) idMap.set(match, nextId());
    return idMap.get(match);
  });
}

// string encryption: replace literal strings with runtime decoder calls (very basic)
function encryptStrings(code) {
  // Note: This substitution is naive and may break complex Lua constructs. Use with care.
  // We'll replace "..." and '...' occurrences with decoded("__HEX__")
  const strings = [];
  let id = 0;
  const replaced = code.replace(/("([^"\\]|\\.)*"|'([^'\\]|\\.)*')/g, (s) => {
    // remove surrounding quotes
    const inner = s.slice(1, -1);
    const hex = Buffer.from(inner, 'utf8').toString('hex');
    const token = `__STR${id}__`;
    strings.push({ token, hex });
    id++;
    return `decode("${token}")`;
  });

  // Build a small decoder snippet appended at top — decoder maps tokens to strings
  let decoder = 'local function decode(t)\n';
  decoder += '  local m = {\n';
  for (const s of strings) {
    // safe hex map
    decoder += `    ["${s.token}"] = "${s.hex}",\n`;
  }
  decoder += '  }\n';
  decoder += '  local hex = m[t] or ""\n';
  decoder += '  local out = ""\n';
  decoder += '  for i=1,#hex,2 do local byte = tonumber(hex:sub(i,i+1),16); if byte then out = out .. string.char(byte) end end\n';
  decoder += '  return out\nend\n';
  return decoder + '\n' + replaced;
}

/**
 * obfuscate(code, opts)
 * opts: {
 *   stripComments: boolean,
 *   mangleIdentifiers: boolean,
 *   encryptStrings: boolean,
 *   minify: boolean,
 *   preserveIdentifiers: [string]
 * }
 */
async function obfuscate(code, opts = {}) {
  let out = String(code);

  // early return if obfuscation disabled
  if (!opts || opts.obfuscate === false) {
    return out;
  }

  if (opts.stripComments !== false) {
    out = stripComments(out);
  }

  // optional minify early or last: do minify last for better results
  if (opts.mangleIdentifiers) {
    const preserve = new Set(opts.preserveIdentifiers || []);
    out = mangleIdentifiers(out, preserve);
  }

  if (opts.encryptStrings) {
    out = encryptStrings(out);
  }

  if (opts.minify) {
    out = minify(out);
  }

  return out;
}

module.exports = { obfuscate };
