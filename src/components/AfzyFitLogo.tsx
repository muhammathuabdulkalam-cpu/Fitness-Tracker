import React from 'react';
import { motion } from 'motion/react';

interface AfzyFitLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: { box: 'w-8 h-8', svg: 32, text: 'text-lg' },
  md: { box: 'w-10 h-10', svg: 40, text: 'text-xl' },
  lg: { box: 'w-14 h-14', svg: 56, text: 'text-2xl sm:text-3xl' },
};

/**
 * Unique animated 3D hexagonal forged emblem for AfzyFIt.
 * Combines 3D perspective tilt/orbital rotation, dual beveled obsidian-crimson
 * geometry, kinetic inner ring, and forged "AF" lightning prism monogram.
 */
export const AfzyFitLogo: React.FC<AfzyFitLogoProps> = ({
  size = 'md',
  showWordmark = true,
  className = '',
}) => {
  const cfg = SIZE_MAP[size];

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <div
        className={`relative ${cfg.box} shrink-0`}
        style={{ perspective: '420px' }}
        aria-hidden="true"
      >
        {/* Subtle 3D orbital energy halo */}
        <motion.div
          animate={{ rotateZ: 360 }}
          transition={{ duration: 14, repeat: Infinity, ease: 'linear' }}
          className="absolute -inset-[2px] rounded-2xl pointer-events-none opacity-80"
          style={{
            background:
              'conic-gradient(from 0deg, rgba(239,68,68,0.85), rgba(239,68,68,0.05) 35%, rgba(255,255,255,0.22) 55%, rgba(239,68,68,0.08) 75%, rgba(239,68,68,0.85))',
            WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 100%)',
            mask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 100%)',
          }}
        />

        {/* 3D tilting forged emblem prism */}
        <motion.div
          animate={{
            rotateY: [-14, 14, -14],
            rotateX: [7, -7, 7],
          }}
          whileHover={{ scale: 1.08, rotateY: 22 }}
          whileTap={{ scale: 0.94 }}
          transition={{
            rotateY: { duration: 6.5, repeat: Infinity, ease: 'easeInOut' },
            rotateX: { duration: 5.2, repeat: Infinity, ease: 'easeInOut' },
            scale: { type: 'spring', stiffness: 420, damping: 24 },
          }}
          style={{ transformStyle: 'preserve-3d' }}
          className="relative w-full h-full flex items-center justify-center"
        >
          <svg
            width={cfg.svg}
            height={cfg.svg}
            viewBox="0 0 64 64"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="w-full h-full drop-shadow-[0_6px_14px_rgba(239,68,68,0.38)]"
          >
            <defs>
              <linearGradient id={`af-rim-${size}`} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FF6B6B" />
                <stop offset="48%" stopColor="#EF4444" />
                <stop offset="100%" stopColor="#7F1D1D" />
              </linearGradient>
              <linearGradient id={`af-face-${size}`} x1="10" y1="8" x2="54" y2="56" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#22222A" />
                <stop offset="55%" stopColor="#121217" />
                <stop offset="100%" stopColor="#09090B" />
              </linearGradient>
              <linearGradient id={`af-bolt-${size}`} x1="18" y1="12" x2="46" y2="54" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="32%" stopColor="#FCA5A5" />
                <stop offset="68%" stopColor="#EF4444" />
                <stop offset="100%" stopColor="#991B1B" />
              </linearGradient>
            </defs>

            {/* Extruded 3D back bevel shadow */}
            <polygon
              points="32,6 56,19.5 56,47.5 32,61 8,47.5 8,19.5"
              fill="#450A0A"
              opacity="0.7"
            />

            {/* Main obsidian chamfered hexagon */}
            <polygon
              points="32,3.5 55.5,17 55.5,44.5 32,58 8.5,44.5 8.5,17"
              fill={`url(#af-face-${size})`}
              stroke={`url(#af-rim-${size})`}
              strokeWidth="2.4"
            />

            {/* Upper metallic facet highlight */}
            <polygon
              points="32,6.5 52,18 32,27 12,18"
              fill="#FFFFFF"
              opacity="0.07"
            />

            {/* Stylized forged "AF" kinetic blade / pulse monogram */}
            <path
              d="M21 44L30.5 16H36L43.5 31.5H36.8L33 23.2L29.6 32.8H40.5L38.2 38.2H27.7L25.6 44H21Z"
              fill={`url(#af-bolt-${size})`}
            />
            {/* Forward kinetic spark slash */}
            <path
              d="M36.5 39.5L45 35.5L40.5 46.5L34.5 46.5L36.5 39.5Z"
              fill="#EF4444"
            />
          </svg>
        </motion.div>
      </div>

      {showWordmark && (
        <span className={`font-display ${cfg.text} font-extrabold tracking-tight text-white whitespace-nowrap shrink-0`}>
          Afzy<span className="text-red-500">FIt</span>
        </span>
      )}
    </div>
  );
};
