// diff.js — full, corrected version for your updated UI

// Accumulators for exports
let allDiffText = "";
let allDiffsJSON = [];

// Default pattern string (used as the UI default and fallback)
const defaultPatternStr = "^.*?(in\\d+_\\d+_|(?:\\d+\\.\\d+\\.\\d+\\.\\d+)|(?:\\.{4}xml))";

// Default RegExp object (keeps the original behavior of stripping everything up to and including the first match)
const reCombined = new RegExp(defaultPatternStr);

// Smart mode pattern list (extendable). These are tried in order until one changes the filename.
const smartPatterns = [
  defaultPatternStr,
  "^.*?(\\d+\\.\\d+\\.\\d+\\.\\d+)",
  "^.*?(in\\d+_\\d+_)",
  "^.*?(\\.{4}xml)",
  "^.*?(in\\d+_\\d+_|(?:\\d+\\.\\d+\\.\\d+\\.\\d+)|(?:\\.{4}xml))"
];

// ===== UI helpers =====

function toggleDirectMode() {
  const directMode = document.getElementById("directMode").checked;
  const manualInputs = document.getElementById("manualInputs");
  if (manualInputs) manualInputs.style.display = directMode ? "block" : "none";
}

// ===== Regex helpers =====

// Parse a user-provided regex string. Accepts either:
// - a plain pattern like "^.*?foo"  -> new RegExp(pattern)
// - a slash-delimited form like "/^.*?foo/i" -> extracts flags and pattern
// Falls back to default RegExp on error.
function compileRegexFromString(regexStr) {
  if (!regexStr || regexStr.trim() === "") return reCombined;
  regexStr = regexStr.trim();

  // If user provided a /.../flags style, extract pattern and flags
  if (regexStr.startsWith("/") && regexStr.lastIndexOf("/") > 0) {
    const lastSlash = regexStr.lastIndexOf("/");
    const pattern = regexStr.slice(1, lastSlash);
    const flags = regexStr.slice(lastSlash + 1);
    try {
      return new RegExp(pattern, flags);
    } catch (e) {
      console.error("Invalid slash-style regex from UI:", e);
      return reCombined;
    }
  }

  // Otherwise treat as raw pattern
  try {
    return new RegExp(regexStr);
  } catch (e) {
    console.error("Invalid regex from UI:", e);
    return reCombined;
  }
}

// ===== Filename stem extraction & matching =====

// Normalize to filename (strip directories) and apply regex to remove prefix+match
function extractStem(filename) {
  // Use only the base filename
  const base = String(filename).split(/[\\/]/).pop();

  // Read regex string from UI and compile
  const input = document.getElementById("regexPattern");
  const regexStr = input && input.value ? input.value : defaultPatternStr;
  const re = compileRegexFromString(regexStr);

  // Replace the first match (the regex is expected to match the prefix + pattern)
  return base.replace(re, "");
}

// matchName uses the UI regex (or fallback) to extract stems and compares them
function matchName(pathA, pathB) {
  const stemA = extractStem(pathA);
  const stemB = extractStem(pathB);
  return stemA.includes(stemB) || stemB.includes(stemA);
}

// Smart extraction: try multiple patterns until one changes the filename
function smartExtractStem(filename, patterns) {
  const base = String(filename).split(/[\\/]/).pop();
  for (let pat of patterns) {
    if (!pat || typeof pat !== "string") continue;
    // If the pattern looks like a plain token (no ^ or .*?), we still allow it,
    // but we expect callers to provide full patterns. We compile and try.
    try {
      const re = new RegExp(pat);
      const stem = base.replace(re, "");
      if (stem !== base) return stem;
    } catch (e) {
      console.error("Invalid smart pattern:", pat, e);
      // skip invalid pattern
    }
  }
  return base;
}

function smartMatchName(pathA, pathB, patterns) {
  const stemA = smartExtractStem(pathA, patterns);
  const stemB = smartExtractStem(pathB, patterns);
  return stemA.includes(stemB) || stemB.includes(stemA);
}

// ===== Filters =====

function passesFilters(filename, filters) {
  if (!filters || filters.length === 0) return true;
  return filters.every(f => filename.includes(f));
}

function onlyInputs(files) {
  return Array.from(files).filter(f => f.name.includes("in"));
}

// ===== Core run flow =====

function runFolderDiff() {
  const files1 = document.getElementById("folder1").files;
  const files2 = document.getElementById("folder2").files;
  const manual1 = document.getElementById("manualFile1")?.files[0];
  const manual2 = document.getElementById("manualFile2")?.files[0];
  const filter = document.getElementById("nameFilter").value.trim();
  const filters = filter.split("%").map(f => f.trim()).filter(f => f.length > 0);
  const context = parseInt(document.getElementById("context").value, 10) || 0;
  const directMode = document.getElementById("directMode").checked;
  const smartMode = document.getElementById("smartMode").checked;

  const output = document.getElementById("output");
  output.innerHTML = "";
  allDiffText = "";
  allDiffsJSON = [];

  if (directMode) {
    if (manual1 && manual2) {
      diffPair(manual1, manual2, context, output);
    } else {
      compareDirect(files1, files2, context, output);
    }
   } else if (smartMode) {
    // run two-pass smart diffs with options from UI
      const opts = {
        secondaryLimit: parseInt(document.getElementById("secondaryLimit")?.value, 10) || 3,
        minStemLen: parseInt(document.getElementById("minStemLen")?.value, 10) || 3,
        allowPenalizedInSecondPass: !!document.getElementById("allowPenalized")?.checked,
        disqualifyIfMatchNormGt1: true
      };
    twoPassSmartDiffs(files1, files2, filters, context, output, opts);
    } else {
    getDiffs(files1, files2, filters, context, output);
  }
}

// ===== Pairing strategies =====

async function compareDirect(files1, files2, context, output) {
  const len = Math.min(files1.length, files2.length);
  for (let idx = 0; idx < len; idx++) {
    await diffPair(files1[idx], files2[idx], context, output);
  }
}

async function getDiffs(files1, files2, filters, context, output) {
  files1 = onlyInputs(files1);
  files2 = onlyInputs(files2);
  for (let f1 of files1) {
    if (!passesFilters(f1.name, filters)) continue;
    for (let f2 of files2) {
      if (!passesFilters(f2.name, filters)) continue;
      if (matchName(f1.name, f2.name)) {
        const text1 = await f1.text();
        const text2 = await f2.text();
        const div = document.createElement("div");
        div.innerHTML = `<h3>${f1.name} vs ${f2.name}</h3>`;
        output.appendChild(div);
        const diffText = patienceDiff(text1, text2, context, div);
        allDiffText += `### ${f1.name} vs ${f2.name}\n` + diffText + "\n\n";
      }
    }
  }
}
// Evaluate patterns and return best pattern string and stats
// longest common substring length (O(n*m))
// longest common substring (already in your code)
// ---------- helpers for smart pattern generation ----------

// escape string for safe insertion into regex
// ---------- helpers ----------

// escape string for safe insertion into regex
function escapeForRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// escape HTML for safe injection
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, function (m) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m];
  });
}

// sample an array up to n items
function sampleArray(arr, n) {
  if (!arr || arr.length <= n) return Array.from(arr);
  const out = [];
  const used = new Set();
  while (out.length < n) {
    const idx = Math.floor(Math.random() * arr.length);
    if (!used.has(idx)) { used.add(idx); out.push(arr[idx]); }
  }
  return out;
}

// longest common substring (DP, O(n*m))
function longestCommonSubstring(a, b) {
  const n = a.length, m = b.length;
  if (!n || !m) return 0;
  const dp = new Array(m + 1).fill(0);
  let maxLen = 0;
  for (let i = 1; i <= n; i++) {
    for (let j = m; j >= 1; j--) {
      if (a[i - 1] === b[j - 1]) {
        dp[j] = dp[j - 1] + 1;
        if (dp[j] > maxLen) maxLen = dp[j];
      } else {
        dp[j] = 0;
      }
    }
  }
  return maxLen;
}

// ---------- improved scoring (F-style + median) ----------

/*
 evaluatePatternsForFiles:
 - files1, files2: FileList or arrays of {name: "..."}
 - patterns: array of pattern strings
 - opts: { beta, w, minStemLen }
 Returns sorted array of result objects with fields:
  { pattern, matchCount, matchNorm, medianMatchedChars, avgStemLen, charCoverage, fScore, score }
*/
function evaluatePatternsForFiles(files1, files2, patterns, opts = {}) {
  const names1 = Array.from(files1).map(f => String(f.name).split(/[\\/]/).pop());
  const names2 = Array.from(files2).map(f => String(f.name).split(/[\\/]/).pop());
  const results = [];

  const beta = typeof opts.beta === "number" ? opts.beta : 10;
  const w = typeof opts.w === "number" ? opts.w : 0.5;
  const minStemLen = typeof opts.minStemLen === "number" ? opts.minStemLen : 3;

  // New options controlling matchNorm behavior
  const disqualifyIfMatchNormGt1 = opts.disqualifyIfMatchNormGt1 !== false; // default true
  const penaltyFactor = typeof opts.penaltyFactor === "number" ? opts.penaltyFactor : 0.01; // used if not disqualifying

  for (let pat of patterns) {
    let re;
    try { re = new RegExp(pat); } catch (e) { continue; }

    const stems1 = names1.map(n => n.replace(re, ""));
    const stems2 = names2.map(n => n.replace(re, ""));

    let matchCount = 0;
    const matchedCharsList = [];
    let totalStemLen = 0;

    for (let i = 0; i < stems1.length; i++) {
      for (let j = 0; j < stems2.length; j++) {
        const s1 = stems1[i], s2 = stems2[j];
        if (!s1 || !s2) continue;
        if (s1.length < minStemLen || s2.length < minStemLen) continue;
        if (s1.includes(s2) || s2.includes(s1)) {
          matchCount++;
          const lcs = longestCommonSubstring(s1, s2);
          matchedCharsList.push(lcs);
          totalStemLen += (s1.length + s2.length) / 2;
        }
      }
    }

    const maxPossible = Math.max(1, Math.min(names1.length, names2.length));
    const matchNorm = matchCount / maxPossible;

    // If matchNorm > 1, either disqualify or penalize
    if (matchNorm > 1) {
      if (disqualifyIfMatchNormGt1) {
        // skip adding this pattern entirely
        continue;
      }
      // otherwise apply a heavy penalty later by multiplying final score
    }

    const avgMatchedChars = matchCount ? (matchedCharsList.reduce((a,b)=>a+b,0) / matchCount) : 0;
    const medianMatchedChars = matchCount ? (function(arr){
      arr.sort((a,b)=>a-b);
      const mid = Math.floor(arr.length/2);
      return arr.length % 2 ? arr[mid] : Math.round((arr[mid-1]+arr[mid])/2);
    })(matchedCharsList.slice()) : 0;

    const avgStemLen = matchCount ? totalStemLen / matchCount : 0;
    const charCoverage = avgStemLen ? (avgMatchedChars / avgStemLen) : 0;

    const fScore = ((1 + w*w) * (matchNorm * charCoverage)) / ((w*w * matchNorm) + charCoverage + 1e-12);
    let score = fScore * (1 + beta * (medianMatchedChars / Math.max(1, avgStemLen)));

    // apply penalty if not disqualifying
    if (matchNorm > 1 && !disqualifyIfMatchNormGt1) {
      score = score * penaltyFactor;
    }

    results.push({
      pattern: pat,
      matchCount,
      matchNorm,
      avgMatchedChars,
      medianMatchedChars,
      avgStemLen,
      charCoverage,
      fScore,
      score
    });
  }

  results.sort((a,b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.fScore !== a.fScore) return b.fScore - a.fScore;
    return b.matchCount - a.matchCount;
  });

  return results;
}


// ---------- token discovery & beam helpers (unchanged core idea) ----------

function discoverTokens(names, maxTokens = 40) {
  const tokens = new Map();
  const tokenRegexes = [
    /\d+\.\d+\.\d+\.\d+/g,
    /in\d+_\d+_/g,
    /\d+/g,
    /[A-Za-z]+/g
  ];
  for (let n of names) {
    for (let r of tokenRegexes) {
      const m = n.match(r);
      if (m) for (let t of m) tokens.set(t, (tokens.get(t) || 0) + 1);
    }
  }
  return Array.from(tokens.entries())
    .sort((a,b)=>b[1]-a[1])
    .slice(0, maxTokens)
    .map(x => x[0]);
}

function expandTemplates(tokens, templates, maxTokens = 10) {
  const top = tokens.slice(0, maxTokens);
  const candidates = new Set();
  for (let t of top) {
    for (let tpl of templates) {
      candidates.add(tpl.replace(/TOKEN1|TOKEN2|TOKEN/g, escapeForRegex(t)));
    }
  }
  if (top.length >= 2) {
    candidates.add("^.*?(?:" + escapeForRegex(top[0]) + "|" + escapeForRegex(top[1]) + ")");
  }
  return Array.from(candidates);
}

function mutatePattern(p, tokens) {
  const muts = new Set();
  muts.add(p + "_");
  muts.add(p.replace(/\)$/, ")?"));
  for (let t of tokens.slice(0, 6)) {
    muts.add(p.replace(/TOKEN|TOKEN1|TOKEN2/g, escapeForRegex(t)));
    muts.add(p + "(?:" + escapeForRegex(t) + ")");
  }
  return Array.from(muts);
}
// ---------- token extraction and stats ----------

// Extract tokens from a filename: numbers, IPs, alpha runs, separators, extension
function extractTokens(name) {
  const base = String(name).split(/[\\/]/).pop();
  const tokens = [];
  // IPs and dotted numbers
  const ipMatches = base.match(/\d+\.\d+\.\d+\.\d+/g);
  if (ipMatches) tokens.push(...ipMatches);
  // UUID-like hex groups (simple)
  const hexMatches = base.match(/[0-9a-fA-F]{6,}/g);
  if (hexMatches) tokens.push(...hexMatches);
  // numeric runs
  const numMatches = base.match(/\d+/g);
  if (numMatches) tokens.push(...numMatches);
  // alpha runs
  const alphaMatches = base.match(/[A-Za-z]+/g);
  if (alphaMatches) tokens.push(...alphaMatches);
  // separators and small tokens (underscore, dash)
  const sepMatches = base.match(/[_\-\.]+/g);
  if (sepMatches) tokens.push(...sepMatches);
  // extension
  const extMatch = base.match(/(\.[^.]+)$/);
  if (extMatch) tokens.push(extMatch[1]);
  return tokens.filter(Boolean);
}

// Compute token side specificity stats
function computeTokenStats(namesA, namesB, minCount = 2) {
  const counts = new Map();
  function addTokens(name, side) {
    const toks = extractTokens(name);
    for (let t of toks) {
      const s = counts.get(t) || { a: 0, b: 0 };
      if (side === 'A') s.a++; else s.b++;
      counts.set(t, s);
    }
  }
  namesA.forEach(n => addTokens(n, 'A'));
  namesB.forEach(n => addTokens(n, 'B'));

  const stats = [];
  for (let [token, s] of counts) {
    const total = s.a + s.b;
    if (total < minCount) continue; // ignore very rare tokens
    const pA = s.a / total;
    stats.push({ token, a: s.a, b: s.b, total, pA, sideSpecificity: Math.abs(0.5 - pA) });
  }
  // sort by side specificity descending (most side-specific first)
  stats.sort((x, y) => y.sideSpecificity - x.sideSpecificity || y.total - x.total);
  return stats;
}

// ---------- structural template generation ----------

// Build neutral templates by removing or making optional side markers and replacing numeric tokens
function buildStructuralTemplates(namesA, namesB, opts = {}) {
  const maxSideTokens = opts.maxSideTokens || 12;
  const threshold = typeof opts.sideThreshold === 'number' ? opts.sideThreshold : 0.35; // how far from 0.5 to consider side-specific
  const stats = computeTokenStats(namesA, namesB, opts.minTokenCount || 2);

  // pick candidate side markers
  const sideMarkers = stats.filter(s => s.sideSpecificity >= threshold).slice(0, maxSideTokens).map(s => s.token);

  // templates: start from a few structural forms and neutralize side markers
  const templates = new Set();

  // helper to replace a token in a sample filename with placeholders
  function neutralizeSample(sample) {
    let t = sample;
    // replace side markers with optional groups
    for (let sm of sideMarkers) {
      const esc = escapeForRegex(sm);
      // make it optional and allow numeric variant
      t = t.replace(new RegExp(esc, 'g'), `(?:${esc})?`);
    }
    // replace numeric runs with \d+
    t = t.replace(/\d+/g, '\\d+');
    // collapse repeated separators
    t = t.replace(/[_\-\.]{2,}/g, '[_\\-\\.]+');
    // anchor prefix
    return '^.*?' + escapeForRegex(t).replace(/\\\d\+/g, '\\d+').replace(/\\\(\?:/g, '(?:').replace(/\\\)/g, ')');
  }

  // use a few representative filenames from both sides to seed templates
  const samples = sampleArray(namesA.concat(namesB), 20);
  for (let s of samples) {
    templates.add(neutralizeSample(s));
    // also try removing leading tokens up to first separator
    const base = String(s).split(/[\\/]/).pop();
    const afterFirstSep = base.replace(/^[^_\-\.]+[_\-\.]/, '');
    if (afterFirstSep && afterFirstSep !== base) templates.add('^.*?' + escapeForRegex(afterFirstSep).replace(/\d+/g, '\\d+'));
  }

  // add generic templates that neutralize common side markers
  for (let sm of sideMarkers.slice(0, 6)) {
    templates.add('^.*?(?:' + escapeForRegex(sm) + ')?(.*)$');
    templates.add('^.*?(?:' + escapeForRegex(sm) + '\\d*_)?(.*)$');
  }

  return { templates: Array.from(templates), sideMarkers };
}

// ---------- integrate into beam search ----------

function beamSearchWithStructuralPatterns(files1, files2, opts = {}) {
  const beamWidth = opts.beamWidth || 8;
  const depth = opts.depth || 3;
  const sampleSize = opts.sampleSize || 200;
  const beta = typeof opts.beta === "number" ? opts.beta : 10;
  const w = typeof opts.w === "number" ? opts.w : 0.5;
  const minStemLen = opts.minStemLen || 3;

  const names1 = sampleArray(Array.from(files1).map(f => f.name.split(/[\\/]/).pop()), sampleSize);
  const names2 = sampleArray(Array.from(files2).map(f => f.name.split(/[\\/]/).pop()), sampleSize);

  // discover tokens and side markers
const { templates: structuralTemplates, sideMarkers } = buildStructuralTemplates(names1, names2, {
  maxSideTokens: opts.maxSideTokens || 12,
  sideThreshold: typeof opts.sideThreshold === 'number' ? opts.sideThreshold : 0.35,
  minTokenCount: opts.minTokenCount || 2,
  forcedSideMarkers: opts.forcedSideMarkers || []
});


  // start beam with structural templates plus earlier expandTemplates seeds
  let beam = new Set(structuralTemplates.slice(0, 40));

  // also include some concrete templates from tokens
  const tokens = discoverTokens(names1.concat(names2), 60);
  const extra = expandTemplates(tokens, [
    "^.*?(TOKEN)",
    "^.*?(TOKEN_)",
    "^.*?(TOKEN\\d+_)",
    "^.*?(?:TOKEN1|TOKEN2)"
  ], 12);
  extra.forEach(e => beam.add(e));

  beam = Array.from(beam).slice(0, 200); // cap initial beam

  for (let d = 0; d < depth; d++) {
    const sampleFiles1 = names1.map(n => ({ name: n }));
    const sampleFiles2 = names2.map(n => ({ name: n }));
    const evals = evaluatePatternsForFiles(sampleFiles1, sampleFiles2, beam, { beta, w, minStemLen });

    const top = evals.slice(0, beamWidth).map(r => r.pattern);
    const nextSet = new Set(top);
    for (let p of top) {
      mutatePattern(p, tokens).forEach(m => {
        if (m.length < 200) nextSet.add(m);
      });
      // structural mutation: remove side markers or make them optional
      for (let sm of sideMarkers.slice(0, 6)) {
        const esc = escapeForRegex(sm);
        nextSet.add(p.replace(new RegExp(esc, 'g'), `(?:${esc})?`));
        nextSet.add(p.replace(new RegExp(esc, 'g'), '\\d+'));
      }
    }
    beam = Array.from(nextSet).slice(0, 400);
  }

  // final evaluation on full file lists
  const final = evaluatePatternsForFiles(files1, files2, beam, { beta, w, minStemLen });
  // return final results plus discovered side markers for UI
  return { final, sideMarkers };
}
// Render discovered side markers as checkboxes
let lastDiscoveredSideMarkers = []; // cached list

function discoverAndRenderSideMarkers() {
  const files1 = document.getElementById("folder1").files;
  const files2 = document.getElementById("folder2").files;
  if (!files1.length || !files2.length) {
    alert("Select both folders first.");
    return;
  }

  const sideThreshold = parseFloat(document.getElementById("sideThreshold").value) || 0.35;
  const minTokenCount = parseInt(document.getElementById("minTokenCount").value, 10) || 2;

  const namesA = Array.from(files1).map(f => String(f.name).split(/[\\/]/).pop());
  const namesB = Array.from(files2).map(f => String(f.name).split(/[\\/]/).pop());

  const stats = computeTokenStats(namesA, namesB, minTokenCount);
  // filter by threshold and sort by specificity and total
  const markers = stats.filter(s => s.sideSpecificity >= sideThreshold)
                       .sort((a,b) => b.sideSpecificity - a.sideSpecificity || b.total - a.total)
                       .slice(0, 60);

  lastDiscoveredSideMarkers = markers.map(m => m.token);

  const container = document.getElementById("sideMarkerList");
  container.innerHTML = "";
  for (let m of markers) {
    const id = "sm_" + escapeForRegex(m.token).replace(/\\+/g, '');
    const wrapper = document.createElement("label");
    wrapper.style.cssText = "display:inline-flex;align-items:center;padding:4px 6px;border:1px solid #ddd;border-radius:6px;background:#fff;";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = true;
    cb.dataset.token = m.token;
    cb.style.marginRight = "6px";
    const txt = document.createElement("span");
    txt.textContent = `${m.token}  [A:${m.a} B:${m.b}]`;
    wrapper.appendChild(cb);
    wrapper.appendChild(txt);
    container.appendChild(wrapper);
  }
}

// Return array of tokens user selected
function getSelectedSideMarkers() {
  const container = document.getElementById("sideMarkerList");
  if (!container) return [];
  const checks = Array.from(container.querySelectorAll("input[type=checkbox]"));
  return checks.filter(c => c.checked).map(c => c.dataset.token);
}

// Run structural beam search but force the selected side markers
function runStructuralSearchWithSelectedMarkers() {
  const files1 = document.getElementById("folder1").files;
  const files2 = document.getElementById("folder2").files;
  if (!files1.length || !files2.length) {
    alert("Select both folders first.");
    return;
  }

  const selected = getSelectedSideMarkers();
  // call beamSearchWithStructuralPatterns but pass selected markers into opts
  // we will add an option 'forcedSideMarkers' that the generator will use
  const beamWidth = parseInt(document.getElementById("beamWidth").value, 10) || 8;
  const depth = parseInt(document.getElementById("beamDepth").value, 10) || 3;
  const sampleSize = parseInt(document.getElementById("sampleSize").value, 10) || 200;
  const beta = parseFloat(document.getElementById("beta").value) || 10;
  const w = parseFloat(document.getElementById("w")?.value) || 0.5;
  const minStemLen = parseInt(document.getElementById("minStemLen")?.value, 10) || 3;

  // run structural beam search with forced markers
  const { final, sideMarkers } = beamSearchWithStructuralPatterns(files1, files2, {
    beamWidth, depth, sampleSize, beta, w, minStemLen,
    forcedSideMarkers: selected
  });

  // cache results and render top candidates in patternResults
  lastPatternSearchResults = final;
  renderPatternResults(final);
}

// small helper to render pattern results (reuseable)
function renderPatternResults(results) {
  const resultsDiv = document.getElementById("patternResults");
  if (!resultsDiv) return;
  const top = results.slice(0, 30);
  let html = "<table style='width:100%; border-collapse:collapse; font-size:13px;'>";
  html += "<tr style='font-weight:bold; border-bottom:1px solid #ccc;'><td>score</td><td>matches</td><td>matchNorm</td><td>medianChars</td><td>charCov</td><td>pattern</td><td></td></tr>";
  for (let r of top) {
    html += `<tr style='border-bottom:1px solid #eee;'>
      <td>${r.score.toFixed(2)}</td>
      <td>${r.matchCount}</td>
      <td>${(r.matchNorm||0).toFixed(2)}</td>
      <td>${r.medianMatchedChars}</td>
      <td>${(r.charCoverage||0).toFixed(2)}</td>
      <td style="word-break:break-all;">${escapeHtml(r.pattern)}</td>
      <td><button onclick="usePatternInUI(${JSON.stringify(r.pattern)})">Use</button></td>
    </tr>`;
  }
  html += "</table>";
  resultsDiv.innerHTML = html;
}


// beamSearchPatterns: sample-based beam search, returns final evaluated list
function beamSearchPatterns(files1, files2, opts = {}) {
  const beamWidth = opts.beamWidth || 8;
  const depth = opts.depth || 3;
  const sampleSize = opts.sampleSize || 200;
  const beta = typeof opts.beta === "number" ? opts.beta : 10;
  const gamma = typeof opts.gamma === "number" ? opts.gamma : 10; // not used here but kept for parity

  const names1 = sampleArray(Array.from(files1).map(f => f.name.split(/[\\/]/).pop()), sampleSize);
  const names2 = sampleArray(Array.from(files2).map(f => f.name.split(/[\\/]/).pop()), sampleSize);

  const tokens = discoverTokens(names1.concat(names2), 60);
  const templates = [
    "^.*?(TOKEN)",
    "^.*?(TOKEN_)",
    "^.*?(TOKEN\\d+_)",
    "^.*?(?:TOKEN1|TOKEN2)",
    "^.*?(TOKEN)\\.",
    "^.*?_(TOKEN)_"
  ];

  let beam = expandTemplates(tokens, templates, 12);

  for (let d = 0; d < depth; d++) {
    // evaluate on sampled names (wrap names into file-like objects)
    const sampleFiles1 = names1.map(n => ({ name: n }));
    const sampleFiles2 = names2.map(n => ({ name: n }));
    const evals = evaluatePatternsForFiles(files1, files2, beam, {
                                                                      disqualifyIfMatchNormGt1: false,
                                                                      penaltyFactor: 0.01, // or 0.001 for stronger penalty
                                                                      beta: 10,
                                                                      w: 0.5,
                                                                      minStemLen: 3
                                                                    });


    const top = evals.slice(0, beamWidth).map(r => r.pattern);
    const nextSet = new Set(top);
    for (let p of top) {
      mutatePattern(p, tokens).forEach(m => {
        if (m.length < 200) nextSet.add(m);
      });
    }
    beam = Array.from(nextSet);
  }

  // final evaluation on full file lists
  const final = evaluatePatternsForFiles(files1, files2, beam, {
                                                                    disqualifyIfMatchNormGt1: true,
                                                                    penaltyFactor: 0.01, // or 0.001 for stronger penalty
                                                                    beta: 10,
                                                                    w: 0.5,
                                                                    minStemLen: 3
                                                                  });

  return final;
}

// ---------- UI wiring: runPatternSearch and apply pattern ----------

function toggleSmartMode() {
  const smartMode = document.getElementById("smartMode").checked;
  const panel = document.getElementById("smartPanel");
  if (panel) panel.style.display = smartMode ? "block" : "none";
}

function usePatternInUI(pattern) {
  const input = document.getElementById("regexPattern");
  if (input) input.value = pattern;
  // Optionally auto-run the folder diff after applying:
  // runFolderDiff();
}

function runPatternSearch() {
  const files1 = document.getElementById("folder1").files;
  const files2 = document.getElementById("folder2").files;
  if (!files1.length || !files2.length) {
    alert("Please select both folders before running pattern search.");
    return;
  }

  const beamWidth = parseInt(document.getElementById("beamWidth").value, 10) || 8;
  const depth = parseInt(document.getElementById("beamDepth").value, 10) || 3;
  const sampleSize = parseInt(document.getElementById("sampleSize").value, 10) || 200;
  const beta = parseFloat(document.getElementById("beta").value) || 10;
  const gamma = parseFloat(document.getElementById("gamma").value) || 10;
  const w = parseFloat(document.getElementById("w")?.value) || 0.5;
  const minStemLen = parseInt(document.getElementById("minStemLen")?.value, 10) || 3;

  const resultsDiv = document.getElementById("patternResults");
  resultsDiv.innerHTML = "<div>Searching patterns…</div>";

  setTimeout(() => {
    const results = beamSearchPatterns(files1, files2, {
      beamWidth, depth, sampleSize, beta, gamma
    });

    // render top results with Use button
    const top = results.slice(0, 30);
    let html = "<table style='width:100%; border-collapse:collapse; font-size:13px;'>";
    html += "<tr style='font-weight:bold; border-bottom:1px solid #ccc;'><td>score</td><td>matches</td><td>matchNorm</td><td>medianChars</td><td>charCov</td><td>pattern</td><td></td></tr>";
    for (let r of top) {
      html += `<tr style='border-bottom:1px solid #eee;'>
        <td>${r.score.toFixed(2)}</td>
        <td>${r.matchCount}</td>
        <td>${(r.matchNorm||0).toFixed(2)}</td>
        <td>${r.medianMatchedChars}</td>
        <td>${(r.charCoverage||0).toFixed(2)}</td>
        <td style="word-break:break-all;">${escapeHtml(r.pattern)}</td>
        <td><button onclick="usePatternInUI(${JSON.stringify(r.pattern)})">Use</button></td>
      </tr>`;
    }
    html += "</table>";
    resultsDiv.innerHTML = html;
  }, 20);
}

// small helper to escape HTML for safe injection
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, function (m) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m];
  });
}



// Helper: produce stems for a file name using a compiled regex
function stemForNameWithRegex(name, re) {
  return String(name).split(/[\\/]/).pop().replace(re, "");
}

// Helper: attempt to match unmatched files using a single pattern
// Returns array of matched pairs: [{i, j, f1, f2, stem1, stem2}]
function matchUsingPattern(files1, files2, pattern, filters, minStemLen = 3) {
  let re;
  try { re = new RegExp(pattern); } catch (e) { return []; }

  const names1 = Array.from(files1).map(f => f.name);
  const names2 = Array.from(files2).map(f => f.name);

  const stems1 = names1.map(n => stemForNameWithRegex(n, re));
  const stems2 = names2.map(n => stemForNameWithRegex(n, re));

  const pairs = [];
  for (let i = 0; i < stems1.length; i++) {
    if (!passesFilters(names1[i], filters)) continue;
    for (let j = 0; j < stems2.length; j++) {
      if (!passesFilters(names2[j], filters)) continue;
      const s1 = stems1[i], s2 = stems2[j];
      if (!s1 || !s2) continue;
      if (s1.length < minStemLen || s2.length < minStemLen) continue;
      if (s1.includes(s2) || s2.includes(s1)) {
        pairs.push({ i, j, f1: files1[i], f2: files2[j], stem1: s1, stem2: s2 });
      }
    }
  }
  return pairs;
}
// Store last beam search results globally so Apply can reuse them
let lastPatternSearchResults = null;

// Helper to render a small highlight badge in the diff output
function appendMatchBadge(container, label, color) {
  const badge = document.createElement("span");
  badge.textContent = label;
  badge.style.cssText = `display:inline-block;margin-left:8px;padding:2px 6px;border-radius:4px;background:${color};font-size:12px;color:#000;`;
  container.querySelector("h3")?.appendChild(badge);
}

// Run beam search if we don't have cached results, then apply best pattern and run two-pass
async function applyBestAndRun() {
  const files1 = document.getElementById("folder1").files;
  const files2 = document.getElementById("folder2").files;
  if (!files1.length || !files2.length) {
    alert("Please select both folders before applying a pattern.");
    return;
  }

  // If we don't have cached results, run a quick pattern search
  if (!lastPatternSearchResults) {
    // Use the same parameters as runPatternSearch but synchronous
    const beamWidth = parseInt(document.getElementById("beamWidth").value, 10) || 8;
    const depth = parseInt(document.getElementById("beamDepth").value, 10) || 3;
    const sampleSize = parseInt(document.getElementById("sampleSize").value, 10) || 200;
    const beta = parseFloat(document.getElementById("beta").value) || 10;
    const gamma = parseFloat(document.getElementById("gamma").value) || 10;

    // run beam search (synchronous CPU work; keep sample small)
    lastPatternSearchResults = beamSearchPatterns(files1, files2, {
      beamWidth, depth, sampleSize, beta, gamma
    });
  }

  if (!lastPatternSearchResults || !lastPatternSearchResults.length) {
    alert("No candidate patterns found.");
    return;
  }

  // Choose the top pattern that is not disqualified (matchNorm <= 1) if possible
  let best = lastPatternSearchResults.find(r => r.matchNorm <= 1) || lastPatternSearchResults[0];

  // Apply pattern to UI
  const input = document.getElementById("regexPattern");
  if (input) input.value = best.pattern;

  // Show legend
  const legend = document.getElementById("smartLegend");
  if (legend) legend.style.display = "block";

  // Clear previous output and run two-pass
  const output = document.getElementById("output");
  output.innerHTML = "";
  allDiffText = "";

  // Build options from UI
  const opts = {
    secondaryLimit: parseInt(document.getElementById("secondaryLimit")?.value, 10) || 3,
    minStemLen: parseInt(document.getElementById("minStemLen")?.value, 10) || 3,
    allowPenalizedInSecondPass: !!document.getElementById("allowPenalized")?.checked,
    disqualifyIfMatchNormGt1: true
  };

  // Run two-pass and capture which pairs were matched in each pass
  await twoPassSmartDiffsWithHighlight(files1, files2, [], parseInt(document.getElementById("context").value, 10) || 0, output, opts, best.pattern);
}

// A wrapper around twoPassSmartDiffs that highlights primary vs secondary matches in the output
async function twoPassSmartDiffsWithHighlight(files1, files2, filters, context, output, opts, forcedPrimaryPattern = null) {
  // If forcedPrimaryPattern provided, ensure it's used as primary
  const secondaryLimit = opts.secondaryLimit || 3;
  const minStemLen = opts.minStemLen || 3;
  const allowPenalizedInSecondPass = !!opts.allowPenalizedInSecondPass;
  const disqualifyIfMatchNormGt1 = opts.disqualifyIfMatchNormGt1 !== false;

  // Evaluate patterns (use smartPatterns as candidates)
  const evalResults = evaluatePatternsForFiles(files1, files2, smartPatterns, {
    beta: parseFloat(document.getElementById("beta")?.value) || 10,
    w: parseFloat(document.getElementById("w")?.value) || 0.5,
    minStemLen
  });

  // If forcedPrimaryPattern is set, move it to the top of evalResults if present
  if (forcedPrimaryPattern) {
    const idx = evalResults.findIndex(r => r.pattern === forcedPrimaryPattern);
    if (idx >= 0) {
      const chosen = evalResults.splice(idx, 1)[0];
      evalResults.unshift(chosen);
    } else {
      // If not present, add it as highest priority
      evalResults.unshift({ pattern: forcedPrimaryPattern, matchCount: 0, matchNorm: 0, score: 0 });
    }
  }

  // Choose primary candidate respecting disqualification
  const primaryCandidates = evalResults.filter(r => !(disqualifyIfMatchNormGt1 && r.matchNorm > 1));
  const primary = primaryCandidates.length ? primaryCandidates[0] : evalResults[0];

  // Prepare arrays and matched flags
  const arr1 = Array.from(files1);
  const arr2 = Array.from(files2);
  const matched1 = new Array(arr1.length).fill(false);
  const matched2 = new Array(arr2.length).fill(false);

  // Helper to commit pairs and highlight them
  async function commitPairsWithHighlight(pairs, patternLabel, color) {
    let added = 0;
    for (let p of pairs) {
      if (matched1[p.i] || matched2[p.j]) continue;
      matched1[p.i] = true;
      matched2[p.j] = true;
      added++;
      const text1 = await p.f1.text();
      const text2 = await p.f2.text();
      const div = document.createElement("div");
      div.innerHTML = `<h3>${p.f1.name} vs ${p.f2.name} <small>(${patternLabel})</small></h3>`;
      // add colored background to indicate pass
      const wrapper = document.createElement("div");
      wrapper.style.background = color;
      wrapper.style.padding = "6px";
      wrapper.style.marginBottom = "6px";
      wrapper.appendChild(div);
      output.appendChild(wrapper);
      const diffText = patienceDiff(text1, text2, context, wrapper);
      allDiffText += `### ${p.f1.name} vs ${p.f2.name}\n` + diffText + "\n\n";
    }
    return added;
  }

  // PASS 1: primary
  const primaryPairs = matchUsingPattern(arr1, arr2, primary.pattern, filters, minStemLen);
  const uniquePrimaryPairs = [];
  const usedI = new Set(), usedJ = new Set();
  for (let p of primaryPairs) {
    if (usedI.has(p.i) || usedJ.has(p.j)) continue;
    usedI.add(p.i); usedJ.add(p.j);
    uniquePrimaryPairs.push(p);
  }
  const addedPrimary = await commitPairsWithHighlight(uniquePrimaryPairs, "primary", "#e0f7ff");

  // PASS 2: secondary patterns
  const remainingPatterns = evalResults.map(r => r.pattern).filter(pat => pat !== primary.pattern);
  let secondaryAddedTotal = 0;
  let tried = 0;
  for (let pat of remainingPatterns) {
    if (tried >= secondaryLimit) break;
    const rinfo = evalResults.find(r => r.pattern === pat);
    if (rinfo && rinfo.matchNorm > 1 && !allowPenalizedInSecondPass) continue;

    const unmatchedFiles1 = arr1.filter((_, idx) => !matched1[idx]);
    const unmatchedFiles2 = arr2.filter((_, idx) => !matched2[idx]);
    if (!unmatchedFiles1.length || !unmatchedFiles2.length) break;

    const map1 = []; const map2 = [];
    arr1.forEach((f, idx) => { if (!matched1[idx]) map1.push(idx); });
    arr2.forEach((f, idx) => { if (!matched2[idx]) map2.push(idx); });

    const localPairs = matchUsingPattern(unmatchedFiles1, unmatchedFiles2, pat, filters, minStemLen);
    const globalPairs = localPairs.map(lp => ({
      i: map1[lp.i],
      j: map2[lp.j],
      f1: arr1[map1[lp.i]],
      f2: arr2[map2[lp.j]],
      stem1: lp.stem1,
      stem2: lp.stem2
    }));

    const usedI2 = new Set(), usedJ2 = new Set();
    const uniqueSec = [];
    for (let p of globalPairs) {
      if (usedI2.has(p.i) || usedJ2.has(p.j)) continue;
      usedI2.add(p.i); usedJ2.add(p.j);
      uniqueSec.push(p);
    }

    const added = await commitPairsWithHighlight(uniqueSec, `secondary-${tried+1}`, "#fff7e0");
    secondaryAddedTotal += added;
    tried++;
  }

  console.log(`Two-pass complete. primary added ${addedPrimary}, secondary added ${secondaryAddedTotal}.`);
}

// Two-pass smart diffs
async function twoPassSmartDiffs(files1, files2, filters, context, output, opts = {}) {
  // opts: { secondaryLimit, minStemLen, allowPenalizedInSecondPass, disqualifyIfMatchNormGt1 }
  const secondaryLimit = opts.secondaryLimit || 3;
  const minStemLen = opts.minStemLen || 3;
  const allowPenalizedInSecondPass = !!opts.allowPenalizedInSecondPass;
  const disqualifyIfMatchNormGt1 = opts.disqualifyIfMatchNormGt1 !== false;

  // Evaluate candidate patterns (use your evaluatePatternsForFiles)
  const evalResults = evaluatePatternsForFiles(files1, files2, smartPatterns, {
    beta: parseFloat(document.getElementById("beta")?.value) || 10,
    w: parseFloat(document.getElementById("w")?.value) || 0.5,
    minStemLen
  });

  if (!evalResults.length) {
    console.log("No candidate patterns found; falling back to single-regex getDiffs.");
    return getDiffs(files1, files2, filters, context, output);
  }

  // Filter out patterns with matchNorm > 1 for primary selection if requested
  const primaryCandidates = evalResults.filter(r => !(disqualifyIfMatchNormGt1 && r.matchNorm > 1));
  const primary = primaryCandidates.length ? primaryCandidates[0] : evalResults[0];

  console.log("Two-pass: primary pattern chosen:", primary.pattern, primary);

  // Prepare arrays and matched flags
  const arr1 = Array.from(files1);
  const arr2 = Array.from(files2);
  const matched1 = new Array(arr1.length).fill(false);
  const matched2 = new Array(arr2.length).fill(false);

  // Helper to commit pairs to output and mark matched indices
  async function commitPairs(pairs, patternLabel) {
    let added = 0;
    for (let p of pairs) {
      if (matched1[p.i] || matched2[p.j]) continue; // skip if already matched
      matched1[p.i] = true;
      matched2[p.j] = true;
      added++;
      // produce diff
      const text1 = await p.f1.text();
      const text2 = await p.f2.text();
      const div = document.createElement("div");
      div.innerHTML = `<h3>${p.f1.name} vs ${p.f2.name} <small>(${patternLabel})</small></h3>`;
      output.appendChild(div);
      const diffText = patienceDiff(text1, text2, context, div);
      allDiffText += `### ${p.f1.name} vs ${p.f2.name}\n` + diffText + "\n\n";
    }
    return added;
  }

  // PASS 1: use primary pattern
  const primaryPairs = matchUsingPattern(arr1, arr2, primary.pattern, filters, minStemLen);
  // Reduce to one-to-one greedily: prefer exact stem length or first occurrence
  // We'll pick pairs in order but ensure no index is reused
  const uniquePrimaryPairs = [];
  const usedI = new Set(), usedJ = new Set();
  for (let p of primaryPairs) {
    if (usedI.has(p.i) || usedJ.has(p.j)) continue;
    usedI.add(p.i); usedJ.add(p.j);
    uniquePrimaryPairs.push(p);
  }

  const addedPrimary = await commitPairs(uniquePrimaryPairs, "primary");
  console.log(`Two-pass: primary pass added ${addedPrimary} pairs.`);

  // PASS 2: try next best patterns to match remaining files
  const remainingPatterns = evalResults
    .map(r => r.pattern)
    .filter(pat => pat !== primary.pattern);

  let secondaryAddedTotal = 0;
  let tried = 0;
  for (let pat of remainingPatterns) {
    if (tried >= secondaryLimit) break;
    // Evaluate matchNorm for this pattern quickly to skip bad ones
    const rinfo = evalResults.find(r => r.pattern === pat);
    if (rinfo && rinfo.matchNorm > 1 && !allowPenalizedInSecondPass) {
      console.log("Skipping penalized pattern in second pass:", pat);
      continue;
    }

    // Build arrays of unmatched files only
    const unmatchedFiles1 = arr1.filter((_, idx) => !matched1[idx]);
    const unmatchedFiles2 = arr2.filter((_, idx) => !matched2[idx]);

    if (!unmatchedFiles1.length || !unmatchedFiles2.length) break;

    // Map back indices: we need original indices for commitPairs
    // Create maps from local index to global index
    const map1 = [];
    const map2 = [];
    arr1.forEach((f, idx) => { if (!matched1[idx]) map1.push(idx); });
    arr2.forEach((f, idx) => { if (!matched2[idx]) map2.push(idx); });

    // Match using pattern on unmatched sets
    const localPairs = matchUsingPattern(unmatchedFiles1, unmatchedFiles2, pat, filters, minStemLen);
    // Convert local indices to global indices
    const globalPairs = localPairs.map(lp => ({
      i: map1[lp.i],
      j: map2[lp.j],
      f1: arr1[map1[lp.i]],
      f2: arr2[map2[lp.j]],
      stem1: lp.stem1,
      stem2: lp.stem2
    }));

    // Greedy unique selection
    const usedI2 = new Set(), usedJ2 = new Set();
    const uniqueSec = [];
    for (let p of globalPairs) {
      if (usedI2.has(p.i) || usedJ2.has(p.j)) continue;
      usedI2.add(p.i); usedJ2.add(p.j);
      uniqueSec.push(p);
    }

    const added = await commitPairs(uniqueSec, `secondary-${tried+1}`);
    console.log(`Two-pass: pattern ${pat} added ${added} pairs.`);
    secondaryAddedTotal += added;
    tried++;
  }

  console.log(`Two-pass complete. primary added ${addedPrimary}, secondary added ${secondaryAddedTotal}.`);
}



// ===== Per-pair diff =====

async function diffPair(f1, f2, context, output) {
  const text1 = await f1.text();
  const text2 = await f2.text();

  const div = document.createElement("div");
  div.innerHTML = `<h3>${f1.name} vs ${f2.name}</h3>`;
  output.appendChild(div);

  const { textOut, hunksOut } = patienceDiff(text1, text2, context, div);
  allDiffText += `### ${f1.name} vs ${f2.name}\n` + textOut + "\n\n";
  allDiffsJSON.push({
    file1: f1.name,
    file2: f2.name,
    hunks: hunksOut
  });
}

// ===== Patience diff =====

function patienceDiff(text1, text2, context, container) {
  const f1 = text1.split("\n");
  const f2 = text2.split("\n");

  // Count frequencies
  const freq1 = {};
  const freq2 = {};
  f1.forEach(l => freq1[l] = (freq1[l] || 0) + 1);
  f2.forEach(l => freq2[l] = (freq2[l] || 0) + 1);

  // Unique anchors (appear exactly once in both)
  const unique1 = f1.filter(l => freq1[l] === 1 && freq2[l] === 1);
  const anchors = new Set(unique1);

  // Align using anchors
  let i = 0, j = 0;
  const hunks = [];
  while (i < f1.length && j < f2.length) {
    if (f1[i] === f2[j]) {
      hunks.push({ type: "equal", old: i + 1, new: j + 1, text: f1[i] });
      i++; j++;
    } else if (anchors.has(f1[i]) && anchors.has(f2[j]) && f1[i] === f2[j]) {
      hunks.push({ type: "equal", old: i + 1, new: j + 1, text: f1[i] });
      i++; j++;
    } else {
      if (anchors.has(f1[i])) {
        hunks.push({ type: "insert", old: "", new: j + 1, text: f2[j] });
        j++;
      } else if (anchors.has(f2[j])) {
        hunks.push({ type: "delete", old: i + 1, new: "", text: f1[i] });
        i++;
      } else {
        hunks.push({ type: "delete", old: i + 1, new: "", text: f1[i] });
        hunks.push({ type: "insert", old: "", new: j + 1, text: f2[j] });
        i++; j++;
      }
    }
  }
  while (i < f1.length) {
    hunks.push({ type: "delete", old: i + 1, new: "", text: f1[i++] });
  }
  while (j < f2.length) {
    hunks.push({ type: "insert", old: "", new: j + 1, text: f2[j++] });
  }

  return renderWithContext(hunks, context, container);
}

// ===== Rendering =====

function renderWithContext(hunks, context, container) {
  const show = new Array(hunks.length).fill(false);
  hunks.forEach((h, idx) => {
    if (h.type !== "equal") {
      for (let k = Math.max(0, idx - context); k <= Math.min(hunks.length - 1, idx + context); k++) {
        show[k] = true;
      }
    }
  });

  const fragment = document.createDocumentFragment();
  let textOut = "";
  const hunksOut = [];

  hunks.forEach((h, idx) => {
    if (h.type === "equal" && !show[idx]) return;
    const line = `(${pad(h.old, 4)},${pad(h.new, 4)}) ${prefix(h.type)} ${h.text}`;
    textOut += line + "\n";
    hunksOut.push(h);
    const div = document.createElement("div");
    div.className = "line " + h.type;
    div.textContent = line;
    fragment.appendChild(div);
  });

  container.appendChild(fragment);
  return { textOut, hunksOut };
}

// ===== Export / Import =====

function exportDiffs() {
  if (!allDiffText) {
    alert("No diffs available to export.");
    return;
  }
  const blob = new Blob([allDiffText], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "all-diffs.txt";
  a.click();
  URL.revokeObjectURL(url);
}

// (Optional JSON export/import functions can be re-added if you want them back)

// ===== Formatting helpers =====

function prefix(type) {
  if (type === "delete") return "-";
  if (type === "insert") return "+";
  return " ";
}

function pad(n, width) {
  if (n === "" || n === undefined) return "    ";
  return String(n).padStart(width, " ");
}
