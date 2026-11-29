import zlib from 'node:zlib';
import crypto from 'node:crypto';

export interface ParsedCultMetrics {
  reportName?: string;
  weightKg?: number;
  weightStatus?: string;
  bmi?: number;
  healthScore?: number;
  bodyType?: string;
  healthEvaluation?: string;
  bodyFatPercent?: number;
  fatMassKg?: number;
  muscleMassKg?: number;
  muscleMassStatus?: string;
  skeletalMuscleKg?: number;
  skeletalMusclePercent?: number;
  skeletalMuscleStatus?: string;
  leanBodyMassKg?: number;
  visceralFat?: number;
  subcutaneousFatKg?: number;
  subcutaneousFatPercent?: number;
  bodyWaterKg?: number;
  bodyWaterPercent?: number;
  boneMassKg?: number;
  boneMassStatus?: string;
  proteinKg?: number;
  proteinPercent?: number;
  othersKg?: number;
  bmrKcal?: number;
  metabolicAge?: number;
  idealWeightKg?: number;
  weightControlKg?: number;
  fatControlKg?: number;
  muscleControlKg?: number;
  reportDate?: string;
  reportTimestamp?: string;
  reportFingerprint?: string;
  heightCm?: number;
  age?: number;
  gender?: string;
  detectedFields: string[];
  originalUnits: Record<string, string>;
  validationWarnings: string[];
}

interface TextRun {
  font: string;
  text: string;
}

const BODY_TYPE_LABELS = [
  'Lean',
  'Lean muscular',
  'Muscular',
  'Lack of exercise',
  'Standard',
  'Standard muscular',
  'Edematous obese',
  'Overweight muscular',
  'Muscular overweight',
];

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/**
 * Inflates all FlateDecode streams from raw PDF bytes and returns decoded UTF-8/Latin1 strings.
 */
function extractPdfStreams(pdfBuffer: Buffer): string[] {
  const raw = pdfBuffer.toString('latin1');
  const streams: string[] = [];
  const streamRegex = /<<([\s\S]*?)>>\s*stream\r?\n([\s\S]*?)\r?\n?endstream/g;
  let match: RegExpExecArray | null;

  while ((match = streamRegex.exec(raw)) !== null) {
    const dict = match[1];
    const bodyLatin1 = match[2];
    const rawBytes = Buffer.from(bodyLatin1, 'latin1');

    if (/\/FlateDecode\b/.test(dict)) {
      try {
        const inflated = zlib.inflateSync(rawBytes);
        streams.push(inflated.toString('latin1'));
      } catch {
        // Retry skipping leading/trailing whitespace or partial stream
        try {
          const trimmed = rawBytes.subarray(0, rawBytes.length);
          streams.push(zlib.inflateSync(trimmed).toString('latin1'));
        } catch {
          // Ignore unreadable image/font binary streams
        }
      }
    } else {
      streams.push(bodyLatin1);
    }
  }
  return streams;
}

/**
 * Parses PDF /ToUnicode CMap streams into hex-code -> Unicode character lookup tables.
 */
function parseToUnicodeCmaps(streams: string[]): Array<Map<string, string>> {
  const maps: Array<Map<string, string>> = [];

  for (const s of streams) {
    if (!s.includes('begincmap')) continue;
    const cmap = new Map<string, string>();

    // Parse beginbfchar blocks
    const bfCharBlocks = s.match(/beginbfchar([\s\S]*?)endbfchar/g) ?? [];
    for (const block of bfCharBlocks) {
      const pairRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
      let m: RegExpExecArray | null;
      while ((m = pairRegex.exec(block)) !== null) {
        const src = m[1].toUpperCase();
        const dstHex = m[2];
        if (dstHex.length <= 4) {
          const code = parseInt(dstHex, 16);
          if (code > 0) cmap.set(src, String.fromCharCode(code));
        } else {
          let str = '';
          for (let i = 0; i + 4 <= dstHex.length; i += 4) {
            const code = parseInt(dstHex.slice(i, i + 4), 16);
            if (code > 0) str += String.fromCharCode(code);
          }
          if (str) cmap.set(src, str);
        }
      }
    }

    // Parse beginbfrange blocks
    const bfRangeBlocks = s.match(/beginbfrange([\s\S]*?)endbfrange/g) ?? [];
    for (const block of bfRangeBlocks) {
      const rangeRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
      let m: RegExpExecArray | null;
      while ((m = rangeRegex.exec(block)) !== null) {
        const start = parseInt(m[1], 16);
        const end = parseInt(m[2], 16);
        let dst = parseInt(m[3], 16);
        const padLen = m[1].length;
        for (let c = start; c <= end && c - start < 512; c++, dst++) {
          const key = c.toString(16).toUpperCase().padStart(padLen, '0');
          if (dst > 0) cmap.set(key, String.fromCharCode(dst));
        }
      }
    }

    if (cmap.size > 0) {
      maps.push(cmap);
    }
  }
  return maps;
}

/**
 * Maps font references in page content stream to their CMap by resolving font object numbers.
 */
function buildFontCmapByName(pdfBuffer: Buffer): Map<string, Map<string, string>> {
  const raw = pdfBuffer.toString('latin1');
  const objMap = new Map<number, string>();
  const objRegex = /(\d+)\s+0\s+obj\b([\s\S]*?)\bendobj/g;
  let m: RegExpExecArray | null;
  while ((m = objRegex.exec(raw)) !== null) {
    objMap.set(Number(m[1]), m[2]);
  }

  const inflateObjStream = (objBody: string): string => {
    const sm = /<<([\s\S]*?)>>\s*stream\r?\n([\s\S]*?)\r?\n?endstream/.exec(objBody);
    if (!sm) return objBody;
    const rawBytes = Buffer.from(sm[2], 'latin1');
    if (/\/FlateDecode\b/.test(sm[1])) {
      try {
        return zlib.inflateSync(rawBytes).toString('latin1');
      } catch {
        return '';
      }
    }
    return sm[2];
  };

  const fontCmaps = new Map<string, Map<string, string>>();
  // Look for /F5 12 0 R style font resource entries
  const fontRefRegex = /\/(F\d+)\s+(\d+)\s+0\s+R/g;
  while ((m = fontRefRegex.exec(raw)) !== null) {
    const fontName = `/${m[1]}`;
    const fontObjNum = Number(m[2]);
    const fontBody = objMap.get(fontObjNum) ?? '';
    const toUnicodeMatch = /\/ToUnicode\s+(\d+)\s+0\s+R/.exec(fontBody);
    if (!toUnicodeMatch) continue;
    const cmapObjNum = Number(toUnicodeMatch[1]);
    const cmapBody = objMap.get(cmapObjNum) ?? '';
    const cmapText = inflateObjStream(cmapBody);
    const parsedList = parseToUnicodeCmaps([cmapText]);
    if (parsedList.length > 0) {
      fontCmaps.set(fontName, parsedList[0]);
    }
  }

  return fontCmaps;
}

function decodeHexToken(hex: string, cmap?: Map<string, string>): string {
  if (!cmap || cmap.size === 0) return '';
  let out = '';
  const clean = hex.replace(/\s+/g, '').toUpperCase();
  const step = clean.length >= 4 && clean.length % 4 === 0 ? 4 : 2;
  for (let i = 0; i + step <= clean.length; i += step) {
    const code = clean.slice(i, i + step);
    const ch = cmap.get(code);
    if (ch) out += ch;
  }
  return out;
}

function decodeLiteralString(raw: string): string {
  return raw
    .replace(/\\([()\\])/g, '$1')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t');
}

/**
 * Extracts ordered text runs (with their PDF font tags) from a PDF buffer.
 */
export function extractPdfTextRuns(pdfBuffer: Buffer): TextRun[] {
  const streams = extractPdfStreams(pdfBuffer);
  const fontCmaps = buildFontCmapByName(pdfBuffer);
  const fallbackCmaps = parseToUnicodeCmaps(streams);
  const runs: TextRun[] = [];

  for (const s of streams) {
    // Skip CMap/Font definition streams
    if (s.includes('begincmap') || (!s.includes('BT') && !s.includes('TJ') && !s.includes('Tj'))) {
      continue;
    }

    const tokenRegex = /\/([A-Za-z0-9]+)\s+[\d.]+\s+Tf|\[((?:[^\]\\]|\\.)*?)\]\s*TJ|<([0-9A-Fa-f\s]+)>\s*Tj|\(((?:[^()\\]|\\.)*)\)\s*Tj/g;
    let curFont = '';
    let tok: RegExpExecArray | null;
    while ((tok = tokenRegex.exec(s)) !== null) {
      if (tok[1]) {
        curFont = `/${tok[1]}`;
        continue;
      }
      const cmap = fontCmaps.get(curFont) ?? fallbackCmaps[0];
      let text = '';
      if (tok[2] !== undefined) {
        // TJ array containing <hex> and/or (literal)
        const inner = tok[2];
        const partRegex = /<([0-9A-Fa-f\s]+)>|\(((?:[^()\\]|\\.)*)\)/g;
        let pm: RegExpExecArray | null;
        while ((pm = partRegex.exec(inner)) !== null) {
          if (pm[1]) text += decodeHexToken(pm[1], cmap);
          else if (pm[2]) text += decodeLiteralString(pm[2]);
        }
      } else if (tok[3] !== undefined) {
        text = decodeHexToken(tok[3], cmap);
      } else if (tok[4] !== undefined) {
        text = decodeLiteralString(tok[4]);
      }

      if (text.trim()) {
        runs.push({ font: curFont, text: text.trim() });
      }
    }
  }

  return runs;
}

/**
 * Detects which Body Type cell is highlighted (Cult PDFs render the selected cell with bold font, e.g., /F15 instead of /F10).
 */
function detectHighlightedBodyType(runs: TextRun[]): string | undefined {
  let startIdx = -1;
  for (let i = 0; i < runs.length - 1; i++) {
    if (/^Body$/i.test(runs[i].text) && /^type$/i.test(runs[i + 1].text)) {
      startIdx = i + 2;
      break;
    }
  }
  if (startIdx < 0) return undefined;

  let endIdx = runs.length;
  for (let i = startIdx; i < runs.length - 2; i++) {
    if (
      (/^Muscle$/i.test(runs[i].text) && /^mass$/i.test(runs[i + 1].text) && /^:$/i.test(runs[i + 2].text)) ||
      (/^Other$/i.test(runs[i].text) && /^indicators$/i.test(runs[i + 1].text))
    ) {
      endIdx = i;
      break;
    }
  }

  const slice = runs.slice(startIdx, endIdx);

  // Skip header "Body fat percentage" and collect grid label tokens
  const gridStart = slice.findIndex((r) => /^Lean$/i.test(r.text));
  const gridSlice = gridStart >= 0 ? slice.slice(gridStart) : slice;

  const fontCounts = new Map<string, number>();
  const labelWords = new Set([
    'lean',
    'muscular',
    'lack',
    'of',
    'exercise',
    'standard',
    'edematous',
    'obese',
    'overweight',
  ]);
  for (const r of gridSlice) {
    if (labelWords.has(r.text.trim().toLowerCase())) {
      fontCounts.set(r.font, (fontCounts.get(r.font) ?? 0) + 1);
    }
  }

  // The selected cell uses the minority/bold font (1-3 tokens) while the 8 unselected cells share the majority font
  let boldFont: string | null = null;
  let minCount = Infinity;
  for (const [font, count] of fontCounts.entries()) {
    if (fontCounts.size > 1 && count >= 1 && count <= 3 && count < minCount) {
      minCount = count;
      boldFont = font;
    }
  }

  if (boldFont) {
    const highlightedTokens = gridSlice
      .filter((r) => r.font === boldFont && labelWords.has(r.text.trim().toLowerCase()))
      .map((r) => r.text.trim());
    const candidate = highlightedTokens.join(' ').trim();
    const matched = BODY_TYPE_LABELS.find((b) => b.toLowerCase() === candidate.toLowerCase());
    if (matched) return matched;
    if (candidate.length > 0 && candidate.length <= 40) {
      return candidate.charAt(0).toUpperCase() + candidate.slice(1);
    }
  }

  return undefined;
}

function validateMetric(
  key: string,
  val: number | undefined,
  min: number,
  max: number,
  warnings: string[]
): number | undefined {
  if (val === undefined || !Number.isFinite(val)) return undefined;
  if (val < min || val > max) {
    warnings.push(`${key} value (${val}) was outside realistic bounds [${min}, ${max}] and was skipped.`);
    return undefined;
  }
  return val;
}

export function buildCultReportFingerprint(metrics: Partial<ParsedCultMetrics>): string {
  const canonical = [
    metrics.reportDate ?? '',
    metrics.reportTimestamp ?? '',
    metrics.weightKg ?? '',
    metrics.bmi ?? '',
    metrics.bodyFatPercent ?? '',
    metrics.muscleMassKg ?? '',
    metrics.visceralFat ?? '',
    metrics.bmrKcal ?? '',
  ].join('|');
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 24);
}

/**
 * Deterministically parses a Cult.fit Smart Scale PDF buffer into validated metrics with original units.
 */
export function parseCultSmartScalePdf(pdfBuffer: Buffer): ParsedCultMetrics | null {
  const runs = extractPdfTextRuns(pdfBuffer);
  if (runs.length === 0) return null;

  const spacedText = runs.map((r) => r.text).join(' ');
  const isCultReport =
    /Measurement\s*Report/i.test(spacedText) ||
    /Cult\s*Smart\s*Scale/i.test(spacedText) ||
    (/Body\s*composition\s*analysis/i.test(spacedText) && /Visceral\s*fat/i.test(spacedText));

  if (!isCultReport) {
    return null;
  }

  const warnings: string[] = [];
  const originalUnits: Record<string, string> = {};
  const detectedFields: string[] = [];

  const mark = (field: string, rawDisplay?: string) => {
    if (!detectedFields.includes(field)) detectedFields.push(field);
    if (rawDisplay) originalUnits[field] = rawDisplay;
  };

  // 1. Report Name, Date & Timestamp (e.g., "Measurement Report Afzal 2026.11.29 10:30:07 Male gender")
  let reportName: string | undefined;
  let reportDate: string | undefined;
  let reportTimestamp: string | undefined;

  const headerDateMatch = spacedText.match(
    /(?:Measurement\s*Report\s+)([A-Za-z][A-Za-z0-9 ._-]{0,40}?)\s+(\d{4})[.\-/](\d{2})[.\-/](\d{2})\s+(\d{2}:\d{2}:\d{2})/i
  );
  if (headerDateMatch) {
    reportName = headerDateMatch[1].trim();
    reportDate = `${headerDateMatch[2]}-${headerDateMatch[3]}-${headerDateMatch[4]}`;
    reportTimestamp = `${reportDate} ${headerDateMatch[5]}`;
    mark('reportDate', reportTimestamp);
  } else {
    const dateOnlyMatch = spacedText.match(/(\d{4})[.\-/](\d{2})[.\-/](\d{2})(?:\s+(\d{2}:\d{2}:\d{2}))?/);
    if (dateOnlyMatch) {
      reportDate = `${dateOnlyMatch[1]}-${dateOnlyMatch[2]}-${dateOnlyMatch[3]}`;
      reportTimestamp = dateOnlyMatch[4] ? `${reportDate} ${dateOnlyMatch[4]}` : reportDate;
      mark('reportDate', reportTimestamp);
    }
  }

  // 2. Gender, Age, Height, Health Score
  const genderMatch = spacedText.match(/\b(Male|Female|Other)\s+gender\b/i);
  const gender = genderMatch ? genderMatch[1].toLowerCase() : undefined;
  if (gender) mark('gender', genderMatch![1]);

  const ageMatch = spacedText.match(/\b(\d{1,3})\s+age\b/i);
  const age = validateMetric('age', ageMatch ? Number(ageMatch[1]) : undefined, 10, 115, warnings);
  if (age !== undefined) mark('age', `${age} yrs`);

  const heightMatch = spacedText.match(/\b(\d{2,3}(?:\.\d+)?)\s*cm\s+height\b/i);
  const heightCm = validateMetric(
    'heightCm',
    heightMatch ? Number(heightMatch[1]) : undefined,
    80,
    250,
    warnings
  );
  if (heightCm !== undefined) mark('heightCm', `${heightMatch![1]} cm`);

  const healthScoreMatch = spacedText.match(/\b(\d{1,3}(?:\.\d+)?)\s+HEALTH\s*SCORE\b/i);
  const healthScore = validateMetric(
    'healthScore',
    healthScoreMatch ? Number(healthScoreMatch[1]) : undefined,
    0,
    100,
    warnings
  );
  if (healthScore !== undefined) mark('healthScore', `${healthScoreMatch![1]} / 100`);

  // 3. Weight (preserve exact value e.g. 91 or 91.25)
  const weightMainMatch =
    spacedText.match(/\bWeight-(\d{2,3}(?:\.\d+)?)\b/i) ??
    spacedText.match(/\b(\d{2,3}(?:\.\d+)?)\s+weight\s*\(\s*kg\s*\)/i);
  const weightStatusMatch = spacedText.match(
    /Weight\s*\(\s*kg\s*\)[\s\S]{0,120}?\b(\d{2,3}(?:\.\d+)?)\s*\(\s*([A-Za-z]+)\s*\)/i
  );
  const rawWeightNum = weightMainMatch
    ? Number(weightMainMatch[1])
    : weightStatusMatch
    ? Number(weightStatusMatch[1])
    : undefined;
  const weightKg = validateMetric('weightKg', rawWeightNum, 20, 350, warnings);
  const weightStatus = weightStatusMatch?.[2];
  if (weightKg !== undefined) {
    mark('weightKg', `${weightMainMatch ? weightMainMatch[1] : weightStatusMatch![1]} kg${weightStatus ? ` (${weightStatus})` : ''}`);
  }

  // 4. Body composition breakdown
  const waterMatch = spacedText.match(/Total\s*body\s*water\s*(\d+(?:\.\d+)?)\s*(kg|%)/i);
  let bodyWaterKg: number | undefined;
  let bodyWaterPercent: number | undefined;
  if (waterMatch) {
    const val = Number(waterMatch[1]);
    if (waterMatch[2].toLowerCase() === 'kg') {
      bodyWaterKg = validateMetric('bodyWaterKg', val, 5, 150, warnings);
      if (bodyWaterKg !== undefined) mark('bodyWaterKg', `${waterMatch[1]} kg`);
      if (bodyWaterKg !== undefined && weightKg) {
        bodyWaterPercent = round1((bodyWaterKg / weightKg) * 100);
      }
    } else {
      bodyWaterPercent = validateMetric('bodyWaterPercent', val, 15, 85, warnings);
      if (bodyWaterPercent !== undefined) mark('bodyWaterPercent', `${waterMatch[1]}%`);
    }
  }

  const proteinMassMatch = spacedText.match(/Protein\s*mass\s*(\d+(?:\.\d+)?)\s*(kg|%)/i);
  const proteinPctExplicit = spacedText.match(/Protein\s*(?:rate|ratio|percentage)?\s*(\d+(?:\.\d+)?)\s*%/i);
  let proteinKg: number | undefined;
  let proteinPercent: number | undefined;
  if (proteinMassMatch) {
    const val = Number(proteinMassMatch[1]);
    if (proteinMassMatch[2].toLowerCase() === 'kg') {
      proteinKg = validateMetric('proteinKg', val, 1, 80, warnings);
      if (proteinKg !== undefined) mark('proteinKg', `${proteinMassMatch[1]} kg`);
      if (proteinKg !== undefined && weightKg) {
        proteinPercent = round1((proteinKg / weightKg) * 100);
      }
    } else {
      proteinPercent = validateMetric('proteinPercent', val, 2, 50, warnings);
      if (proteinPercent !== undefined) mark('proteinPercent', `${proteinMassMatch[1]}%`);
    }
  } else if (proteinPctExplicit) {
    proteinPercent = validateMetric('proteinPercent', Number(proteinPctExplicit[1]), 2, 50, warnings);
    if (proteinPercent !== undefined) mark('proteinPercent', `${proteinPctExplicit[1]}%`);
  }

  const fatMassMatch = spacedText.match(/Fat\s*mass\s*(\d+(?:\.\d+)?)\s*kg/i);
  const fatMassKg = validateMetric(
    'fatMassKg',
    fatMassMatch ? Number(fatMassMatch[1]) : undefined,
    0.5,
    200,
    warnings
  );
  if (fatMassKg !== undefined) mark('fatMassKg', `${fatMassMatch![1]} kg`);

  const othersMatch = spacedText.match(/\bOthers\s*(\d+(?:\.\d+)?)\s*kg/i);
  const othersKg = validateMetric(
    'othersKg',
    othersMatch ? Number(othersMatch[1]) : undefined,
    0,
    50,
    warnings
  );
  if (othersKg !== undefined) mark('othersKg', `${othersMatch![1]} kg`);

  // 5. Weight management table
  const stdWeightMatch = spacedText.match(/Standard\s*weight\s*(\d+(?:\.\d+)?)\s*kg/i);
  const idealWeightKg = validateMetric(
    'idealWeightKg',
    stdWeightMatch ? Number(stdWeightMatch[1]) : undefined,
    20,
    250,
    warnings
  );
  if (idealWeightKg !== undefined) mark('idealWeightKg', `${stdWeightMatch![1]} kg`);

  const wtCtrlMatch = spacedText.match(/Weight\s*control\s*(-?\d+(?:\.\d+)?)\s*kg/i);
  const weightControlKg = validateMetric(
    'weightControlKg',
    wtCtrlMatch ? Number(wtCtrlMatch[1]) : undefined,
    -200,
    200,
    warnings
  );
  if (weightControlKg !== undefined) mark('weightControlKg', `${wtCtrlMatch![1]} kg`);

  const fatCtrlMatch = spacedText.match(/Fat\s*control\s*(-?\d+(?:\.\d+)?)\s*kg/i);
  const fatControlKg = validateMetric(
    'fatControlKg',
    fatCtrlMatch ? Number(fatCtrlMatch[1]) : undefined,
    -200,
    200,
    warnings
  );
  if (fatControlKg !== undefined) mark('fatControlKg', `${fatCtrlMatch![1]} kg`);

  const muscleCtrlMatch = spacedText.match(/Muscle\s*control\s*(-?\d+(?:\.\d+)?)\s*kg/i);
  const muscleControlKg = validateMetric(
    'muscleControlKg',
    muscleCtrlMatch ? Number(muscleCtrlMatch[1]) : undefined,
    -100,
    100,
    warnings
  );
  if (muscleControlKg !== undefined) mark('muscleControlKg', `${muscleCtrlMatch![1]} kg`);

  const bmrMatch = spacedText.match(/\bBMR\s*(\d+(?:\.\d+)?)\s*kcal/i);
  const bmrKcal = validateMetric(
    'bmrKcal',
    bmrMatch ? Number(bmrMatch[1]) : undefined,
    500,
    6000,
    warnings
  );
  if (bmrKcal !== undefined) mark('bmrKcal', `${bmrMatch![1]} kcal`);

  // 6. Fat Analysis
  const fatRatioMatch =
    spacedText.match(/Fat\s*Ratio\s*(\d+(?:\.\d+)?)\s*%/i) ??
    spacedText.match(/Body\s*fat\s*(?:percentage|ratio)\s*(\d+(?:\.\d+)?)\s*%/i);
  const bodyFatPercent = validateMetric(
    'bodyFatPercent',
    fatRatioMatch ? Number(fatRatioMatch[1]) : undefined,
    1,
    75,
    warnings
  );
  if (bodyFatPercent !== undefined) mark('bodyFatPercent', `${fatRatioMatch![1]}%`);

  const visceralMatch = spacedText.match(/Visceral\s*fat\s*(\d+(?:\.\d+)?)/i);
  const visceralFat = validateMetric(
    'visceralFat',
    visceralMatch ? Number(visceralMatch[1]) : undefined,
    1,
    60,
    warnings
  );
  if (visceralFat !== undefined) mark('visceralFat', `${visceralMatch![1]}`);

  // 7. Bone & Muscle Mass Analysis (scale ticks precede the measured value like "3.2(Standard)")
  const boneMatch =
    spacedText.match(
      /Bone\s*Mass\s*\(\s*kg\s*\)\s*(?:\d+\s+){0,15}(\d+(?:\.\d+)?)\s*\(\s*([A-Za-z]+)\s*\)/i
    ) ??
    spacedText.match(/Bone\s*Mass\s*\(\s*kg\s*\)\s*(\d+(?:\.\d+)?)\b/i);
  const boneMassKg = validateMetric(
    'boneMassKg',
    boneMatch ? Number(boneMatch[1]) : undefined,
    0.5,
    15,
    warnings
  );
  const boneMassStatus = boneMatch?.[2];
  if (boneMassKg !== undefined) {
    mark('boneMassKg', `${boneMatch![1]} kg${boneMassStatus ? ` (${boneMassStatus})` : ''}`);
  }

  // Note: scale ticks 1..10 or 15..150 appear between "Muscle mass(kg)" and the measured value "61.0(Excellent)"
  const muscleMatch = spacedText.match(
    /(?<!Skeletal\s)Muscle\s*mass\s*\(\s*kg\s*\)\s*(?:\d+\s+){0,15}(\d+(?:\.\d+)?)\s*\(\s*([A-Za-z]+)\s*\)/i
  );
  const muscleMassKg = validateMetric(
    'muscleMassKg',
    muscleMatch ? Number(muscleMatch[1]) : undefined,
    5,
    200,
    warnings
  );
  const muscleMassStatus = muscleMatch?.[2];
  if (muscleMassKg !== undefined) {
    mark('muscleMassKg', `${muscleMatch![1]} kg${muscleMassStatus ? ` (${muscleMassStatus})` : ''}`);
  }

  const skelMatch = spacedText.match(
    /Skeletal\s*Muscle\s*mass\s*\(\s*kg\s*\)\s*(?:\d+\s+){0,15}(\d+(?:\.\d+)?)\s*\(\s*([A-Za-z]+)\s*\)/i
  );
  const skeletalMuscleKg = validateMetric(
    'skeletalMuscleKg',
    skelMatch ? Number(skelMatch[1]) : undefined,
    5,
    150,
    warnings
  );
  const skeletalMuscleStatus = skelMatch?.[2];
  if (skeletalMuscleKg !== undefined) {
    mark('skeletalMuscleKg', `${skelMatch![1]} kg${skeletalMuscleStatus ? ` (${skeletalMuscleStatus})` : ''}`);
  }

  // 8. BMI (appears after scale ticks 12 14 16 18 19 20 21 24 29 36 43)
  const bmiMatch = spacedText.match(
    /BMI\s*\(\s*kg\/m²?\s*\)\s*\([^)]*\)\s*(?:\d+\s+){3,15}(\d+(?:\.\d+)?)/i
  );
  const bmi = validateMetric(
    'bmi',
    bmiMatch ? Number(bmiMatch[1]) : undefined,
    8,
    80,
    warnings
  );
  if (bmi !== undefined) mark('bmi', `${bmiMatch![1]} kg/m²`);

  // 9. Body type (highlighted cell)
  const bodyType = detectHighlightedBodyType(runs);
  if (bodyType) mark('bodyType', bodyType);

  // 10. Other indicators
  const bodyAgeMatch = spacedText.match(/(?:Body|Metabolic)\s*age\s*(\d{1,3})/i);
  const metabolicAge = validateMetric(
    'metabolicAge',
    bodyAgeMatch ? Number(bodyAgeMatch[1]) : undefined,
    10,
    110,
    warnings
  );
  if (metabolicAge !== undefined) mark('metabolicAge', `${bodyAgeMatch![1]} yrs`);

  const subFatMatch = spacedText.match(/Subcutaneous\s*fat(?:\s*mass)?\s*(\d+(?:\.\d+)?)\s*(kg|%)/i);
  let subcutaneousFatKg: number | undefined;
  let subcutaneousFatPercent: number | undefined;
  if (subFatMatch) {
    const val = Number(subFatMatch[1]);
    if (subFatMatch[2].toLowerCase() === 'kg') {
      subcutaneousFatKg = validateMetric('subcutaneousFatKg', val, 0, 150, warnings);
      if (subcutaneousFatKg !== undefined) mark('subcutaneousFatKg', `${subFatMatch[1]} kg`);
    } else {
      subcutaneousFatPercent = validateMetric('subcutaneousFatPercent', val, 0, 70, warnings);
      if (subcutaneousFatPercent !== undefined) mark('subcutaneousFatPercent', `${subFatMatch[1]}%`);
    }
  }

  const healthEvalMatch = spacedText.match(/Health\s*Evaluation\s*([A-Za-z]+)/i);
  const healthEvaluation = healthEvalMatch ? healthEvalMatch[1].trim() : undefined;
  if (healthEvaluation) mark('healthEvaluation', healthEvaluation);

  const lbmMatch = spacedText.match(/Lean\s*Body\s*Mass\s*(\d+(?:\.\d+)?)\s*kg/i);
  const leanBodyMassKg = validateMetric(
    'leanBodyMassKg',
    lbmMatch ? Number(lbmMatch[1]) : undefined,
    10,
    250,
    warnings
  );
  if (leanBodyMassKg !== undefined) mark('leanBodyMassKg', `${lbmMatch![1]} kg`);

  const metrics: ParsedCultMetrics = {
    reportName,
    weightKg,
    weightStatus,
    bmi,
    healthScore,
    bodyType,
    healthEvaluation,
    bodyFatPercent,
    fatMassKg,
    muscleMassKg,
    muscleMassStatus,
    skeletalMuscleKg,
    skeletalMuscleStatus,
    leanBodyMassKg,
    visceralFat,
    subcutaneousFatKg,
    subcutaneousFatPercent,
    bodyWaterKg,
    bodyWaterPercent,
    boneMassKg,
    boneMassStatus,
    proteinKg,
    proteinPercent,
    othersKg,
    bmrKcal,
    metabolicAge,
    idealWeightKg,
    weightControlKg,
    fatControlKg,
    muscleControlKg,
    reportDate,
    reportTimestamp,
    heightCm,
    age,
    gender,
    detectedFields,
    originalUnits,
    validationWarnings: warnings,
  };

  metrics.reportFingerprint = buildCultReportFingerprint(metrics);
  return metrics;
}
