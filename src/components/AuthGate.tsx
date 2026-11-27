import React from 'react';
import { motion } from 'motion/react';
import { Activity, Camera, Dumbbell, Footprints, Scale, ShieldCheck, Sparkles } from 'lucide-react';
import { AfzyFitLogo } from './AfzyFitLogo';

interface AuthGateProps {
  onSignIn: () => Promise<void>;
  signingIn: boolean;
  error: string | null;
}

export const AuthGate: React.FC<AuthGateProps> = ({ onSignIn, signingIn, error }) => {
  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 flex flex-col justify-between px-5 py-8 sm:py-12">
      <div className="w-full max-w-md mx-auto flex-1 flex flex-col justify-center space-y-7">
        {/* Brand & Mobile-First Hero */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className="space-y-4"
        >
          <AfzyFitLogo size="lg" />

          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white leading-[1.08]">
            Real-time steps, AI food &amp; body mastery.
          </h1>
          <p className="text-sm text-zinc-400 leading-relaxed">
            Built for mobile. Live step tracking, Gemini food estimates across every unit, Cult Smart Scale PDF AI, and your personal Gemini coach synced privately to Firebase.
          </p>
        </motion.div>

        {/* Compact Capability List */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
          className="bg-[#121216] border border-white/[0.08] rounded-3xl p-4 space-y-3"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-red-600/15 border border-red-500/25 flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4 text-red-500" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white">Live Step Counter</p>
              <p className="text-xs text-zinc-400">Real-time motion sensor tracking + Steps &amp; Gym burn</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-red-600/15 border border-red-500/25 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-red-500" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white">AI Search Food Tracker &amp; Gemini Coach</p>
              <p className="text-xs text-zinc-400">Gemini nutrition estimates for dishes, instant unit math</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-red-600/15 border border-red-500/25 flex items-center justify-center shrink-0">
              <Camera className="w-4 h-4 text-red-500" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white">BMI, Cult PDF AI &amp; Progress Photos</p>
              <p className="text-xs text-zinc-400">Live BMI range gauge, Cult scale PDF scan &amp; dated photos</p>
            </div>
          </div>
        </motion.div>

        {/* Primary Thumb-Zone Google Sign-In CTA */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
          className="space-y-3"
        >
          <motion.button
            whileTap={{ scale: 0.97 }}
            type="button"
            onClick={onSignIn}
            disabled={signingIn}
            className="w-full min-h-[52px] px-5 py-3.5 text-sm font-bold bg-red-600 text-white rounded-2xl hover:bg-red-500 disabled:opacity-60 transition-colors flex items-center justify-center gap-2.5"
          >
            <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.48-1.71 4.35-5.27 4.35-3.17 0-5.76-2.62-5.76-5.85s2.59-5.85 5.76-5.85c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.78 4.21 14.68 3.3 12.17 3.3 7.21 3.3 3.2 7.31 3.2 12.27s4.01 8.97 8.97 8.97c5.18 0 8.62-3.64 8.62-8.77 0-.59-.06-1.04-.14-1.37z"
              />
            </svg>
            {signingIn ? 'Connecting to Firebase...' : 'Continue with Google'}
          </motion.button>

          {error && (
            <p className="text-xs text-red-300 bg-red-950/50 border border-red-500/30 rounded-2xl px-4 py-3">
              {error}
            </p>
          )}

          <div className="flex items-center justify-center gap-2 text-[11px] text-zinc-500 pt-1">
            <ShieldCheck className="w-3.5 h-3.5 text-red-500/80" />
            <span>Private owner-only Firebase sync · Real-time cloud storage</span>
          </div>
        </motion.div>
      </div>

      <div className="w-full max-w-md mx-auto pt-6 flex items-center justify-center gap-3 text-[11px] text-zinc-600">
        <span className="flex items-center gap-1">
          <Footprints className="w-3 h-3" /> Steps
        </span>
        <span>·</span>
        <span className="flex items-center gap-1">
          <Dumbbell className="w-3 h-3" /> Gym
        </span>
        <span>·</span>
        <span className="flex items-center gap-1">
          <Scale className="w-3 h-3" /> Cult AI
        </span>
      </div>
    </div>
  );
};
