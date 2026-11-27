import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { formatDateISO } from '../utils/fitnessMath';

interface CalendarDatePickerProps {
  selectedDate: string;
  todayISO: string;
  activeDates: Set<string>;
  onSelectDate: (iso: string) => void;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

export const CalendarDatePicker: React.FC<CalendarDatePickerProps> = ({
  selectedDate,
  todayISO,
  activeDates,
  onSelectDate,
}) => {
  const [open, setOpen] = useState(false);

  const [viewYear, viewMonth] = useMemo(() => {
    const [y, m] = selectedDate.split('-').map(Number);
    return [y || new Date().getFullYear(), (m || new Date().getMonth() + 1) - 1];
  }, [selectedDate]);

  const [displayYear, setDisplayYear] = useState(viewYear);
  const [displayMonth, setDisplayMonth] = useState(viewMonth);

  const handleOpen = () => {
    const [y, m] = selectedDate.split('-').map(Number);
    setDisplayYear(y || new Date().getFullYear());
    setDisplayMonth((m || new Date().getMonth() + 1) - 1);
    setOpen(true);
  };

  const monthLabel = useMemo(() => {
    return new Date(displayYear, displayMonth, 1).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
    });
  }, [displayYear, displayMonth]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(displayYear, displayMonth, 1).getDay();
    const daysInMonth = new Date(displayYear, displayMonth + 1, 0).getDate();
    const cells: Array<{ iso: string | null; day: number | null }> = [];
    for (let i = 0; i < firstDay; i++) {
      cells.push({ iso: null, day: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = formatDateISO(new Date(displayYear, displayMonth, d));
      cells.push({ iso, day: d });
    }
    return cells;
  }, [displayYear, displayMonth]);

  const shiftMonth = (delta: number) => {
    const next = new Date(displayYear, displayMonth + delta, 1);
    setDisplayYear(next.getFullYear());
    setDisplayMonth(next.getMonth());
  };

  const formattedSelected = useMemo(() => {
    const [y, m, d] = selectedDate.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }, [selectedDate]);

  return (
    <>
      <motion.button
        whileTap={{ scale: 0.94 }}
        type="button"
        onClick={handleOpen}
        aria-label="Open calendar date picker"
        className="min-h-[42px] px-3 py-1.5 rounded-2xl bg-[#18181E] border border-white/10 hover:border-red-500/60 text-xs font-semibold text-white flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors"
      >
        <CalendarIcon className="w-3.5 h-3.5 text-red-500 shrink-0" />
        <span className="font-mono tabular-nums">{formattedSelected}</span>
      </motion.button>

      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
              className="fixed inset-0 bg-black/75"
              aria-hidden="true"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Select date from calendar"
              initial={{ opacity: 0, y: 40, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 30, scale: 0.98 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-full sm:max-w-sm bg-[#121216] border border-white/10 rounded-t-3xl sm:rounded-3xl p-5 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-white">Jump to Date</h2>
                  <p className="text-[11px] text-zinc-400">
                    Red dot indicates dates with saved fitness logs
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close calendar"
                  className="w-9 h-9 rounded-xl bg-[#18181E] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Month Navigation */}
              <div className="flex items-center justify-between bg-[#18181E] border border-white/[0.06] rounded-2xl px-2 py-1.5">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  aria-label="Previous month"
                  className="w-9 h-9 rounded-xl flex items-center justify-center text-zinc-300 hover:bg-white/[0.06] hover:text-white"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-sm font-bold text-white">{monthLabel}</span>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  aria-label="Next month"
                  className="w-9 h-9 rounded-xl flex items-center justify-center text-zinc-300 hover:bg-white/[0.06] hover:text-white"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* Weekday Headers */}
              <div className="grid grid-cols-7 gap-1 text-center">
                {WEEKDAYS.map((w) => (
                  <span key={w} className="text-[11px] font-semibold text-zinc-500 py-1">
                    {w}
                  </span>
                ))}
              </div>

              {/* Calendar Grid */}
              <div className="grid grid-cols-7 gap-1">
                {calendarCells.map((cell, idx) => {
                  if (!cell.iso || cell.day === null) {
                    return <div key={`blank-${idx}`} className="h-10" />;
                  }
                  const isSelected = cell.iso === selectedDate;
                  const isToday = cell.iso === todayISO;
                  const hasData = activeDates.has(cell.iso);
                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      onClick={() => {
                        onSelectDate(cell.iso!);
                        setOpen(false);
                      }}
                      aria-label={`Select ${cell.iso}`}
                      aria-pressed={isSelected}
                      className={`relative h-10 rounded-xl text-xs font-mono tabular-nums flex flex-col items-center justify-center transition-colors ${
                        isSelected
                          ? 'bg-red-600 text-white font-bold'
                          : isToday
                          ? 'bg-red-600/15 border border-red-500/50 text-red-300 font-semibold'
                          : 'text-zinc-200 hover:bg-white/[0.06]'
                      }`}
                    >
                      <span>{cell.day}</span>
                      {hasData && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full mt-0.5 ${
                            isSelected ? 'bg-white' : 'bg-red-500'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Quick Footer Actions */}
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.08]">
                <input
                  type="date"
                  aria-label="Pick exact date"
                  value={selectedDate}
                  onChange={(e) => {
                    if (e.target.value) {
                      onSelectDate(e.target.value);
                      setOpen(false);
                    }
                  }}
                  className="flex-1 min-h-[40px] px-3 py-1.5 text-xs font-mono bg-[#18181E] text-white border border-white/10 rounded-xl focus:outline-none focus:ring-2 focus:ring-red-600"
                />
                <button
                  type="button"
                  onClick={() => {
                    onSelectDate(todayISO);
                    setOpen(false);
                  }}
                  className="min-h-[40px] px-4 py-1.5 text-xs font-semibold bg-red-600 text-white rounded-xl hover:bg-red-500 whitespace-nowrap shrink-0"
                >
                  Today
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
