import type { ExerciseCategory } from '../types/fitness';

export type CanonicalMuscleKey =
  | 'chest'
  | 'back'
  | 'shoulders'
  | 'arms'
  | 'legs'
  | 'core'
  | 'cardio';

export interface MuscleThemeConfig {
  key: CanonicalMuscleKey;
  label: string;
  shortLabel: string;
  accentHex: string;
  glowRgba: string;
  badgeBgHex: string;
  borderLeftClass: string;
  pillClass: string;
  activeTabClass: string;
  dotClass: string;
  cardBgClass: string;
}

export const MUSCLE_THEMES: Record<CanonicalMuscleKey, MuscleThemeConfig> = {
  chest: {
    key: 'chest',
    label: 'Chest',
    shortLabel: 'Chest',
    accentHex: '#EF4444',
    glowRgba: 'rgba(239,68,68,0.28)',
    badgeBgHex: '#450A0A',
    borderLeftClass: 'border-l-red-500',
    pillClass: 'bg-red-500/15 text-red-300 border-red-500/40',
    activeTabClass: 'bg-red-500/20 text-red-200 border-red-500',
    dotClass: 'bg-red-500',
    cardBgClass: 'bg-red-950/20 border-red-500/30',
  },
  back: {
    key: 'back',
    label: 'Back',
    shortLabel: 'Back',
    accentHex: '#38BDF8',
    glowRgba: 'rgba(56,189,248,0.26)',
    badgeBgHex: '#082F49',
    borderLeftClass: 'border-l-sky-400',
    pillClass: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
    activeTabClass: 'bg-sky-500/20 text-sky-200 border-sky-400',
    dotClass: 'bg-sky-400',
    cardBgClass: 'bg-sky-950/20 border-sky-500/30',
  },
  shoulders: {
    key: 'shoulders',
    label: 'Shoulders',
    shortLabel: 'Shoulders',
    accentHex: '#F59E0B',
    glowRgba: 'rgba(245,158,11,0.26)',
    badgeBgHex: '#451A03',
    borderLeftClass: 'border-l-amber-400',
    pillClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    activeTabClass: 'bg-amber-500/20 text-amber-200 border-amber-400',
    dotClass: 'bg-amber-400',
    cardBgClass: 'bg-amber-950/20 border-amber-500/30',
  },
  arms: {
    key: 'arms',
    label: 'Arms (Bi & Tri)',
    shortLabel: 'Arms',
    accentHex: '#A855F7',
    glowRgba: 'rgba(168,85,247,0.26)',
    badgeBgHex: '#3B0764',
    borderLeftClass: 'border-l-violet-400',
    pillClass: 'bg-violet-500/15 text-violet-300 border-violet-500/35',
    activeTabClass: 'bg-violet-500/20 text-violet-200 border-violet-400',
    dotClass: 'bg-violet-400',
    cardBgClass: 'bg-violet-950/20 border-violet-500/30',
  },
  legs: {
    key: 'legs',
    label: 'Legs & Glutes',
    shortLabel: 'Legs',
    accentHex: '#10B981',
    glowRgba: 'rgba(16,185,129,0.26)',
    badgeBgHex: '#022C22',
    borderLeftClass: 'border-l-emerald-400',
    pillClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    activeTabClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-400',
    dotClass: 'bg-emerald-400',
    cardBgClass: 'bg-emerald-950/20 border-emerald-500/30',
  },
  core: {
    key: 'core',
    label: 'Core & Abs',
    shortLabel: 'Core',
    accentHex: '#FB923C',
    glowRgba: 'rgba(251,146,60,0.26)',
    badgeBgHex: '#431407',
    borderLeftClass: 'border-l-orange-400',
    pillClass: 'bg-orange-500/15 text-orange-300 border-orange-500/35',
    activeTabClass: 'bg-orange-500/20 text-orange-200 border-orange-400',
    dotClass: 'bg-orange-400',
    cardBgClass: 'bg-orange-950/20 border-orange-500/30',
  },
  cardio: {
    key: 'cardio',
    label: 'Cardio & HIIT',
    shortLabel: 'Cardio',
    accentHex: '#22D3EE',
    glowRgba: 'rgba(34,211,238,0.26)',
    badgeBgHex: '#083344',
    borderLeftClass: 'border-l-cyan-400',
    pillClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35',
    activeTabClass: 'bg-cyan-500/20 text-cyan-200 border-cyan-400',
    dotClass: 'bg-cyan-400',
    cardBgClass: 'bg-cyan-950/20 border-cyan-500/30',
  },
};

export const MUSCLE_ORDER: CanonicalMuscleKey[] = [
  'chest',
  'back',
  'shoulders',
  'arms',
  'legs',
  'core',
  'cardio',
];

export function resolveMuscleKey(
  muscleGroup: string,
  category?: ExerciseCategory
): CanonicalMuscleKey {
  if (category === 'cardio' || category === 'hiit') return 'cardio';
  if (category === 'core') return 'core';
  const s = (muscleGroup || '').toLowerCase();
  if (s.includes('chest') || s.includes('pec')) return 'chest';
  if (s.includes('back') || s.includes('lat') || s.includes('rear delt') || s.includes('posterior')) return 'back';
  if (s.includes('shoulder') || s.includes('delt') || s.includes('trap')) return 'shoulders';
  if (s.includes('bicep') || s.includes('tricep') || s.includes('arm') || s.includes('forearm')) return 'arms';
  if (s.includes('quad') || s.includes('hamstring') || s.includes('glute') || s.includes('calf') || s.includes('calves') || s.includes('leg')) return 'legs';
  if (s.includes('core') || s.includes('abs')) return 'core';
  if (s.includes('cardio') || s.includes('hiit') || s.includes('full body')) return 'cardio';
  return 'chest';
}

export function getMuscleTheme(muscleGroup: string, category?: ExerciseCategory): MuscleThemeConfig {
  return MUSCLE_THEMES[resolveMuscleKey(muscleGroup, category)];
}

type MotionGlyph =
  | 'bench'
  | 'fly'
  | 'press'
  | 'raise'
  | 'pushup'
  | 'deadlift'
  | 'pulldown'
  | 'row'
  | 'curl'
  | 'tricep'
  | 'squat'
  | 'legpress'
  | 'lunge'
  | 'calf'
  | 'core'
  | 'treadmill'
  | 'bike'
  | 'hiit';

function inferGlyph(name: string, muscleGroup: string, category: ExerciseCategory): MotionGlyph {
  const s = `${name} ${muscleGroup}`.toLowerCase();
  if (/bike|cycl|spin/.test(s)) return 'bike';
  if (/treadmill|run|jog|walk|stair|elliptical/.test(s)) return 'treadmill';
  if (/hiit|battle|kettlebell|circuit|jump|burpee|zumba|box/.test(s) || category === 'hiit') return 'hiit';
  if (/plank|crunch|leg raise|abs|core|twist|sit-?up/.test(s) || category === 'core') return 'core';
  if (/bench|chest press|pullover/.test(s)) return 'bench';
  if (/fly|pec deck|crossover/.test(s)) return 'fly';
  if (/push-?up|dip/.test(s)) return 'pushup';
  if (/overhead|shoulder press|arnold|military/.test(s)) return 'press';
  if (/lateral|front raise|shrug/.test(s)) return 'raise';
  if (/tricep|pushdown|skull|kickback/.test(s)) return 'tricep';
  if (/deadlift|rdl|good morning|hip thrust/.test(s)) return 'deadlift';
  if (/pulldown|pull-?up|chin-?up/.test(s)) return 'pulldown';
  if (/row|face pull/.test(s)) return 'row';
  if (/curl|bicep|hammer|preacher/.test(s)) return 'curl';
  if (/leg press|hack squat/.test(s)) return 'legpress';
  if (/lunge|split squat|step-?up/.test(s)) return 'lunge';
  if (/calf|calves/.test(s)) return 'calf';
  if (/squat|quad|hamstring|leg ext|leg curl|glute/.test(s)) return 'squat';
  if (category === 'cardio') return 'treadmill';
  return 'bench';
}

function renderArtworkPaths(glyph: MotionGlyph, accent: string): string {
  switch (glyph) {
    case 'bench':
      return `
        <line x1="28" y1="88" x2="132" y2="88" stroke="#52525B" stroke-width="5" stroke-linecap="round"/>
        <rect x="44" y="88" width="8" height="22" rx="3" fill="#3F3F46"/>
        <rect x="108" y="88" width="8" height="22" rx="3" fill="#3F3F46"/>
        <line x1="24" y1="42" x2="136" y2="42" stroke="#E4E4E7" stroke-width="4" stroke-linecap="round"/>
        <rect x="18" y="28" width="10" height="28" rx="3" fill="${accent}"/>
        <rect x="30" y="32" width="7" height="20" rx="2" fill="${accent}" opacity="0.8"/>
        <rect x="132" y="28" width="10" height="28" rx="3" fill="${accent}"/>
        <rect x="123" y="32" width="7" height="20" rx="2" fill="${accent}" opacity="0.8"/>
        <circle cx="80" cy="70" r="8" fill="#F4F4F5"/>
        <path d="M58 68 L80 42 L102 68" fill="none" stroke="${accent}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 'fly':
      return `
        <line x1="22" y1="24" x2="22" y2="108" stroke="#52525B" stroke-width="5" stroke-linecap="round"/>
        <line x1="138" y1="24" x2="138" y2="108" stroke="#52525B" stroke-width="5" stroke-linecap="round"/>
        <circle cx="80" cy="38" r="8" fill="#F4F4F5"/>
        <path d="M22 46 Q52 72 78 68 Q108 72 138 46" fill="none" stroke="${accent}" stroke-width="4" stroke-linecap="round"/>
        <line x1="80" y1="48" x2="80" y2="96" stroke="#E4E4E7" stroke-width="6" stroke-linecap="round"/>
        <circle cx="78" cy="68" r="5" fill="${accent}"/>`;
    case 'press':
      return `
        <line x1="26" y1="30" x2="134" y2="30" stroke="#E4E4E7" stroke-width="4" stroke-linecap="round"/>
        <rect x="20" y="18" width="10" height="24" rx="3" fill="${accent}"/>
        <rect x="130" y="18" width="10" height="24" rx="3" fill="${accent}"/>
        <circle cx="80" cy="52" r="8" fill="#F4F4F5"/>
        <path d="M56 30 L64 62 L96 62 L104 30" fill="none" stroke="${accent}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
        <line x1="80" y1="64" x2="80" y2="104" stroke="#A1A1AA" stroke-width="6" stroke-linecap="round"/>`;
    case 'raise':
      return `
        <circle cx="80" cy="34" r="8" fill="#F4F4F5"/>
        <line x1="80" y1="44" x2="80" y2="92" stroke="#E4E4E7" stroke-width="6" stroke-linecap="round"/>
        <path d="M30 56 L72 50 L88 50 L130 56" fill="none" stroke="${accent}" stroke-width="4.5" stroke-linecap="round"/>
        <rect x="20" y="49" width="14" height="12" rx="3" fill="${accent}"/>
        <rect x="126" y="49" width="14" height="12" rx="3" fill="${accent}"/>
        <path d="M40 78 A44 44 0 0 1 28 64" fill="none" stroke="#71717A" stroke-width="2" stroke-dasharray="3 3"/>
        <path d="M120 78 A44 44 0 0 0 132 64" fill="none" stroke="#71717A" stroke-width="2" stroke-dasharray="3 3"/>`;
    case 'pushup':
      return `
        <line x1="20" y1="100" x2="140" y2="100" stroke="#3F3F46" stroke-width="4" stroke-linecap="round"/>
        <circle cx="116" cy="56" r="8" fill="#F4F4F5"/>
        <line x1="34" y1="86" x2="108" y2="62" stroke="${accent}" stroke-width="6" stroke-linecap="round"/>
        <line x1="98" y1="67" x2="106" y2="98" stroke="#E4E4E7" stroke-width="4.5" stroke-linecap="round"/>
        <line x1="34" y1="86" x2="28" y2="98" stroke="#A1A1AA" stroke-width="4" stroke-linecap="round"/>`;
    case 'deadlift':
      return `
        <line x1="22" y1="92" x2="138" y2="92" stroke="#E4E4E7" stroke-width="4" stroke-linecap="round"/>
        <circle cx="28" cy="92" r="16" fill="none" stroke="${accent}" stroke-width="5"/>
        <circle cx="132" cy="92" r="16" fill="none" stroke="${accent}" stroke-width="5"/>
        <circle cx="80" cy="34" r="8" fill="#F4F4F5"/>
        <path d="M80 44 L66 74 L74 102 M80 44 L94 74 L86 102" fill="none" stroke="${accent}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
        <line x1="70" y1="74" x2="70" y2="92" stroke="#E4E4E7" stroke-width="3.5"/>
        <line x1="90" y1="74" x2="90" y2="92" stroke="#E4E4E7" stroke-width="3.5"/>`;
    case 'pulldown':
      return `
        <line x1="80" y1="12" x2="80" y2="30" stroke="#71717A" stroke-width="3"/>
        <path d="M32 34 Q80 26 128 34" fill="none" stroke="#E4E4E7" stroke-width="4.5" stroke-linecap="round"/>
        <circle cx="80" cy="56" r="8" fill="#F4F4F5"/>
        <path d="M42 36 L68 68 L92 68 L118 36" fill="none" stroke="${accent}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
        <line x1="80" y1="68" x2="80" y2="104" stroke="#A1A1AA" stroke-width="6" stroke-linecap="round"/>`;
    case 'row':
      return `
        <circle cx="106" cy="40" r="8" fill="#F4F4F5"/>
        <line x1="54" y1="66" x2="98" y2="48" stroke="${accent}" stroke-width="6" stroke-linecap="round"/>
        <line x1="54" y1="66" x2="46" y2="102" stroke="#A1A1AA" stroke-width="5" stroke-linecap="round"/>
        <line x1="64" y1="66" x2="74" y2="102" stroke="#A1A1AA" stroke-width="5" stroke-linecap="round"/>
        <line x1="88" y1="54" x2="94" y2="86" stroke="#E4E4E7" stroke-width="4" stroke-linecap="round"/>
        <line x1="74" y1="86" x2="114" y2="86" stroke="#E4E4E7" stroke-width="4" stroke-linecap="round"/>
        <circle cx="74" cy="86" r="9" fill="${accent}"/>
        <circle cx="114" cy="86" r="9" fill="${accent}"/>`;
    case 'curl':
      return `
        <circle cx="76" cy="34" r="8" fill="#F4F4F5"/>
        <line x1="76" y1="44" x2="76" y2="102" stroke="#E4E4E7" stroke-width="6" stroke-linecap="round"/>
        <path d="M76 52 L92 74 L112 52" fill="none" stroke="${accent}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
        <rect x="106" y="42" width="16" height="12" rx="4" fill="${accent}"/>
        <path d="M98 86 A28 28 0 0 0 116 64" fill="none" stroke="#71717A" stroke-width="2" stroke-dasharray="3 3"/>`;
    case 'tricep':
      return `
        <line x1="34" y1="22" x2="126" y2="22" stroke="#52525B" stroke-width="4"/>
        <line x1="80" y1="22" x2="80" y2="60" stroke="#A1A1AA" stroke-width="3"/>
        <path d="M62 60 L80 60 L98 60" stroke="#E4E4E7" stroke-width="4.5" stroke-linecap="round"/>
        <circle cx="52" cy="46" r="8" fill="#F4F4F5"/>
        <path d="M52 56 L52 102 M52 60 L72 60 L80 84" fill="none" stroke="${accent}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 'squat':
      return `
        <line x1="38" y1="22" x2="38" y2="108" stroke="#3F3F46" stroke-width="4"/>
        <line x1="122" y1="22" x2="122" y2="108" stroke="#3F3F46" stroke-width="4"/>
        <line x1="20" y1="40" x2="140" y2="40" stroke="#E4E4E7" stroke-width="4" stroke-linecap="round"/>
        <rect x="16" y="26" width="10" height="28" rx="3" fill="${accent}"/>
        <rect x="134" y="26" width="10" height="28" rx="3" fill="${accent}"/>
        <circle cx="80" cy="30" r="8" fill="#F4F4F5"/>
        <path d="M80 42 L62 72 L68 104 M80 42 L98 72 L92 104" fill="none" stroke="${accent}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 'legpress':
      return `
        <line x1="28" y1="98" x2="66" y2="74" stroke="#52525B" stroke-width="6" stroke-linecap="round"/>
        <line x1="76" y1="74" x2="124" y2="34" stroke="#3F3F46" stroke-width="4" stroke-dasharray="4 4"/>
        <rect x="104" y="24" width="22" height="36" rx="4" transform="rotate(-35 115 42)" fill="${accent}"/>
        <circle cx="42" cy="70" r="8" fill="#F4F4F5"/>
        <path d="M48 80 L76 80 L106 44" fill="none" stroke="#E4E4E7" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 'lunge':
      return `
        <circle cx="80" cy="28" r="8" fill="#F4F4F5"/>
        <line x1="80" y1="38" x2="80" y2="68" stroke="#E4E4E7" stroke-width="5.5" stroke-linecap="round"/>
        <path d="M80 68 L106 76 L108 104 M80 68 L54 88 L40 102" fill="none" stroke="${accent}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
        <rect x="60" y="64" width="10" height="16" rx="3" fill="${accent}"/>
        <rect x="90" y="64" width="10" height="16" rx="3" fill="${accent}"/>`;
    case 'calf':
      return `
        <rect x="52" y="94" width="56" height="12" rx="3" fill="#3F3F46"/>
        <circle cx="80" cy="28" r="8" fill="#F4F4F5"/>
        <line x1="80" y1="38" x2="80" y2="88" stroke="#E4E4E7" stroke-width="6" stroke-linecap="round"/>
        <path d="M68 94 L80 78 L92 94" fill="none" stroke="${accent}" stroke-width="5" stroke-linecap="round"/>
        <line x1="48" y1="40" x2="112" y2="40" stroke="${accent}" stroke-width="4" stroke-linecap="round"/>`;
    case 'core':
      return `
        <circle cx="40" cy="72" r="8" fill="#F4F4F5"/>
        <path d="M46 78 L98 78 L124 94" fill="none" stroke="${accent}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
        <line x1="48" y1="78" x2="48" y2="96" stroke="#E4E4E7" stroke-width="4.5" stroke-linecap="round"/>
        <line x1="22" y1="98" x2="138" y2="98" stroke="#3F3F46" stroke-width="4" stroke-linecap="round"/>`;
    case 'treadmill':
      return `
        <line x1="26" y1="98" x2="130" y2="82" stroke="#52525B" stroke-width="7" stroke-linecap="round"/>
        <line x1="118" y1="84" x2="128" y2="42" stroke="#71717A" stroke-width="4.5" stroke-linecap="round"/>
        <circle cx="76" cy="30" r="8" fill="#F4F4F5"/>
        <path d="M76 40 L72 64 L54 88 M72 64 L92 78 L84 90" fill="none" stroke="${accent}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M60 48 L88 52" fill="none" stroke="#E4E4E7" stroke-width="4" stroke-linecap="round"/>`;
    case 'bike':
      return `
        <circle cx="44" cy="84" r="18" fill="none" stroke="#52525B" stroke-width="5"/>
        <circle cx="116" cy="84" r="16" fill="none" stroke="${accent}" stroke-width="5"/>
        <path d="M44 84 L74 52 L106 84 Z" fill="none" stroke="#E4E4E7" stroke-width="4" stroke-linejoin="round"/>
        <line x1="106" y1="84" x2="118" y2="46" stroke="#A1A1AA" stroke-width="4" stroke-linecap="round"/>
        <line x1="66" y1="48" x2="82" y2="48" stroke="${accent}" stroke-width="5" stroke-linecap="round"/>
        <line x1="110" y1="46" x2="124" y2="46" stroke="#E4E4E7" stroke-width="4.5" stroke-linecap="round"/>`;
    case 'hiit':
      return `
        <path d="M22 68 L44 68 L54 34 L68 92 L82 26 L96 86 L108 56 L138 56" fill="none" stroke="${accent}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="82" cy="26" r="5" fill="#F4F4F5"/>
        <circle cx="122" cy="90" r="12" fill="none" stroke="#E4E4E7" stroke-width="4"/>
        <path d="M114 78 Q122 68 130 78" fill="none" stroke="${accent}" stroke-width="4" stroke-linecap="round"/>`;
  }
}

export function getExerciseImageUrl(exercise: {
  name: string;
  muscleGroup: string;
  category: ExerciseCategory;
  imageUrl?: string;
}): string {
  if (exercise.imageUrl && exercise.imageUrl.trim().startsWith('http')) {
    return exercise.imageUrl.trim();
  }
  return buildExerciseSvgDataUrl(exercise.name, exercise.muscleGroup, exercise.category);
}

export function buildExerciseSvgDataUrl(
  name: string,
  muscleGroup: string,
  category: ExerciseCategory
): string {
  const theme = getMuscleTheme(muscleGroup, category);
  const glyph = inferGlyph(name, muscleGroup, category);
  const label = (muscleGroup || theme.shortLabel).toUpperCase().slice(0, 14);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="120" viewBox="0 0 160 120">
    <defs>
      <radialGradient id="g" cx="50%" cy="45%" r="55%">
        <stop offset="0%" stop-color="${theme.glowRgba}"/>
        <stop offset="100%" stop-color="#09090B" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="160" height="120" rx="14" fill="#111116"/>
    <rect width="160" height="120" rx="14" fill="url(#g)"/>
    <path d="M0 30 H160 M0 60 H160 M0 90 H160 M40 0 V120 M80 0 V120 M120 0 V120" stroke="#FFFFFF" stroke-opacity="0.04" stroke-width="1"/>
    ${renderArtworkPaths(glyph, theme.accentHex)}
    <rect x="8" y="8" width="80" height="16" rx="6" fill="${theme.badgeBgHex}" stroke="${theme.accentHex}" stroke-opacity="0.55"/>
    <text x="48" y="19" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="8.5" font-weight="700" fill="#F4F4F5">${label.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
