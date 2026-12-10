import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ExternalLink, MessageSquare, Send, Sparkles, Trash2, X } from 'lucide-react';
import type { ChatMessage, UserProfile, WeightEntry } from '../types/fitness';
import { AfzyFitLogo } from './AfzyFitLogo';
import { readApiResponse } from '../utils/apiResponse';
import { formatCoachReply } from '../utils/coachReply';

interface FitnessChatbotProps {
  profile: UserProfile;
  selectedDate: string;
  todayContext: {
    date: string;
    steps: number;
    stepDistanceKm: number;
    stepCalories: number;
    gymCalories: number;
    completedSets: number;
    combinedBurn: number;
    caloriesEaten: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    targetIntakeKcal: number;
  };
  latestBody?: WeightEntry;
}

const QUICK_PROMPTS = [
  'Exact calories in 1 plate chicken biryani',
  'Review my burn & food intake today',
  'Plan to drop fat while keeping muscle',
  'High-protein Indian dinner under 500 kcal',
];

export const FitnessChatbot: React.FC<FitnessChatbotProps> = ({
  profile,
  selectedDate,
  todayContext,
  latestBody,
}) => {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'model',
      text: `Hey ${profile.name || 'Athlete'}! I'm your AfzyFIt AI Coach connected to your live stats. Ask me about food estimates, fat-loss adjustments, or workout guidance.`,
      timestamp: new Date().toISOString(),
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open, loading]);

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
    };

    const historyPayload = messages
      .filter((m) => m.id !== 'welcome')
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          history: historyPayload,
          context: {
            profile,
            today: todayContext,
            latestBody,
          },
        }),
      });
      const data = await readApiResponse<{ reply?: string; sources?: ChatMessage['sources'] }>(
        res,
        'AI Coach'
      );

      const botMsg: ChatMessage = {
        id: `model-${Date.now()}`,
        role: 'model',
        text: String(data.reply || 'Done!'),
        sources: Array.isArray(data.sources) ? data.sources : [],
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chat request failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  return (
    <>
      {/* Compact Floating Black & Red AI Coach Trigger */}
      {!open && (
        <motion.button
          whileTap={{ scale: 0.9 }}
          whileHover={{ scale: 1.05 }}
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open AfzyFIt AI Coach Chat"
          className="fixed bottom-[70px] right-3 lg:bottom-5 lg:right-5 z-40 h-9 px-3 rounded-full bg-[#141419]/95 hover:bg-red-600 text-white font-bold text-[11px] shadow-[0_6px_18px_rgba(239,68,68,0.32)] border border-red-500/70 flex items-center gap-1.5 transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5 text-red-400 shrink-0" />
          <span>AI</span>
        </motion.button>
      )}

      {/* Slide-Up Mobile-First Chat Drawer */}
      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-end sm:justify-end p-0 sm:p-5">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
              className="fixed inset-0 bg-black/70"
              aria-hidden="true"
            />
            <motion.section
              role="dialog"
              aria-modal="true"
              aria-label="AfzyFIt AI Fitness Coach"
              initial={{ opacity: 0, y: 60 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 50 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-full sm:w-[380px] h-[72vh] sm:h-[540px] max-h-[80vh] bg-[#0D0D11] border border-white/10 rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden shadow-2xl"
            >
              {/* Header */}
              <div className="px-4 py-3.5 bg-[#121216] border-b border-white/[0.08] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <AfzyFitLogo size="sm" showWordmark={false} />
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-white flex items-center gap-1.5">
                      <span>AfzyFIt AI Coach</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-red-600/20 text-red-400 border border-red-500/30">
                        Search + Live
                      </span>
                    </h2>
                    <p className="text-[11px] text-zinc-400 truncate font-mono tabular-nums">
                      {selectedDate} · {todayContext.combinedBurn} kcal burn · {todayContext.caloriesEaten} kcal eaten
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setMessages([
                        {
                          id: 'welcome',
                          role: 'model',
                          text: `Fresh chat started! Ask me about any food calories, your ${selectedDate} stats, or workout plan.`,
                          timestamp: new Date().toISOString(),
                        },
                      ])
                    }
                    aria-label="Clear chat history"
                    className="w-8 h-8 rounded-xl bg-[#18181E] text-zinc-400 hover:text-red-400 flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close AI Coach chat"
                    className="w-8 h-8 rounded-xl bg-[#18181E] text-zinc-400 hover:text-white flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Scrollable Messages */}
              <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
                {messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap ${
                          isUser
                            ? 'bg-red-600 text-white rounded-br-md'
                            : 'bg-[#18181E] border border-white/[0.08] text-zinc-100 rounded-bl-md'
                        }`}
                      >
                        {isUser || msg.id === 'welcome' ? msg.text : formatCoachReply(msg.text)}
                      </div>

                      {!isUser && msg.sources && msg.sources.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-1.5 max-w-[90%]">
                          {msg.sources.map((src) => (
                            <a
                              key={src.uri}
                              href={src.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#141419] border border-white/10 hover:border-red-500/50 text-[10px] text-zinc-300 hover:text-white"
                            >
                              <ExternalLink className="w-2.5 h-2.5 text-red-400 shrink-0" />
                              <span className="truncate max-w-[140px]">{src.title}</span>
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}

                {loading && (
                  <div className="flex items-center gap-2 text-xs text-zinc-400 bg-[#18181E] border border-white/[0.06] rounded-2xl px-3.5 py-2.5 w-fit">
                    <MessageSquare className="w-3.5 h-3.5 text-red-500 animate-pulse" />
                    <span>Checking nutrition &amp; your live stats...</span>
                  </div>
                )}

                {error && (
                  <p className="text-xs text-red-300 bg-red-950/50 border border-red-500/30 rounded-2xl px-3.5 py-2">
                    {error}
                  </p>
                )}
              </div>

              {/* Quick Prompts */}
              <div className="px-3 py-2 border-t border-white/[0.06] bg-[#101014] flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={loading}
                    onClick={() => void sendMessage(q)}
                    className="px-2.5 py-1.5 rounded-xl bg-[#18181E] border border-white/10 hover:border-red-500/50 text-[11px] text-zinc-300 hover:text-white whitespace-nowrap shrink-0 transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>

              {/* Composer */}
              <form
                onSubmit={handleSubmit}
                className="p-3 bg-[#121216] border-t border-white/[0.08] flex items-center gap-2"
              >
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask calories, workouts, fat loss..."
                  aria-label="Message AfzyFIt AI Coach"
                  className="flex-1 min-h-[44px] px-3.5 py-2 text-sm bg-[#18181E] text-white placeholder:text-zinc-500 border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
                />
                <motion.button
                  whileTap={{ scale: 0.92 }}
                  type="submit"
                  disabled={loading || !input.trim()}
                  aria-label="Send message"
                  className="w-11 h-11 rounded-2xl bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white flex items-center justify-center shrink-0 transition-colors"
                >
                  <Send className="w-4 h-4" />
                </motion.button>
              </form>
            </motion.section>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
