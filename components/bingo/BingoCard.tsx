'use client';

import * as React from 'react';
import { motion } from 'framer-motion';
import { BINGO_LETTERS, FREE_CELL, BingoCard as BingoCardType, letterForNumber } from '@/lib/bingo/bingo';
import { cn } from '@/components/ui/Button';

/** One accent per B-I-N-G-O column, used on cards, balls, and board. */
export const COLUMN_STYLES = [
  { text: 'text-sky-400', daub: 'bg-sky-500 text-white shadow-[0_0_12px_rgba(14,165,233,0.55)]', ring: 'ring-sky-400/70', ball: 'from-sky-400 to-sky-700' },
  { text: 'text-rose-400', daub: 'bg-rose-500 text-white shadow-[0_0_12px_rgba(244,63,94,0.55)]', ring: 'ring-rose-400/70', ball: 'from-rose-400 to-rose-700' },
  { text: 'text-emerald-400', daub: 'bg-emerald-500 text-black shadow-[0_0_12px_rgba(16,185,129,0.55)]', ring: 'ring-emerald-400/70', ball: 'from-emerald-400 to-emerald-700' },
  { text: 'text-amber-400', daub: 'bg-amber-400 text-black shadow-[0_0_12px_rgba(245,158,11,0.55)]', ring: 'ring-amber-400/70', ball: 'from-amber-300 to-amber-600' },
  { text: 'text-violet-400', daub: 'bg-violet-500 text-white shadow-[0_0_12px_rgba(139,92,246,0.55)]', ring: 'ring-violet-400/70', ball: 'from-violet-400 to-violet-700' },
] as const;

export function columnStyleForNumber(n: number) {
  return COLUMN_STYLES[Math.min(4, Math.max(0, Math.floor((n - 1) / 15)))];
}

interface BingoCardProps {
  card: BingoCardType;
  /** Numbers currently daubed (marked) on this card. */
  marked: Set<number>;
  /** All numbers called so far (for the tap-me hint in manual mode). */
  called: Set<number>;
  /** Cell indices of a winning line to highlight in gold. */
  winningLine?: number[] | null;
  /** Tap handler for manual daubing; omit for a read-only card. */
  onCellTap?: (n: number) => void;
  title?: string;
  subtitle?: string;
  compact?: boolean;
}

export function BingoCardView({
  card,
  marked,
  called,
  winningLine,
  onCellTap,
  title,
  subtitle,
  compact = false,
}: BingoCardProps) {
  const winSet = new Set(winningLine ?? []);
  return (
    <div className="w-full max-w-[440px] mx-auto bg-slate-900/80 border border-slate-800 rounded-3xl p-3 sm:p-4 shadow-2xl">
      {(title || subtitle) && (
        <div className="flex items-baseline justify-between gap-3 px-1 pb-3">
          {title && <p className="font-black text-white truncate">{title}</p>}
          {subtitle && <p className="text-sm text-slate-400 shrink-0">{subtitle}</p>}
        </div>
      )}
      <div className="grid grid-cols-5 gap-1.5 sm:gap-2" role="grid" aria-label={title ?? 'Bingo card'}>
        {BINGO_LETTERS.map((letter, col) => (
          <div
            key={letter}
            className={cn('text-center font-black tracking-widest pb-1', COLUMN_STYLES[col].text, compact ? 'text-lg' : 'text-2xl')}
          >
            {letter}
          </div>
        ))}
        {card.map((n, i) => {
          const col = i % 5;
          const isFree = i === FREE_CELL;
          const isMarked = isFree || marked.has(n);
          const isCalled = !isFree && called.has(n);
          const isWin = winSet.has(i);
          const cellClass = cn(
            'aspect-square rounded-xl sm:rounded-2xl flex items-center justify-center font-black select-none transition-colors',
            compact ? 'text-base' : 'text-xl sm:text-2xl',
            isWin
              ? 'bg-yellow-300 text-black ring-4 ring-yellow-100 shadow-[0_0_18px_rgba(253,224,71,0.8)]'
              : isMarked
                ? COLUMN_STYLES[col].daub
                : 'bg-slate-950 border border-slate-800 text-slate-200',
            // Called but not yet daubed (manual mode): gentle hint ring.
            !isMarked && isCalled && cn('ring-2 ring-dashed animate-pulse', COLUMN_STYLES[col].ring)
          );
          const label = isFree ? 'FREE' : String(n);
          if (onCellTap && !isFree) {
            return (
              <motion.button
                key={i}
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={() => onCellTap(n)}
                className={cellClass}
                aria-label={`${letterForNumber(n)} ${n}${isMarked ? ', marked' : isCalled ? ', called, tap to mark' : ''}`}
                aria-pressed={isMarked}
              >
                {label}
              </motion.button>
            );
          }
          return (
            <div key={i} className={cellClass} aria-label={isFree ? 'Free space' : `${letterForNumber(n)} ${n}`}>
              {isFree ? <span className={compact ? 'text-[10px]' : 'text-xs sm:text-sm'}>FREE ★</span> : label}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Big current ball + the last few calls. */
export function CurrentBall({ called }: { called: number[] }) {
  const current = called.length > 0 ? called[called.length - 1] : null;
  const recent = called.slice(-6, -1).reverse();
  return (
    <div className="flex items-center gap-4">
      <motion.div
        key={current ?? 'none'}
        initial={{ scale: 0.6, rotate: -12, opacity: 0 }}
        animate={{ scale: 1, rotate: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 260, damping: 18 }}
        className={cn(
          'w-24 h-24 sm:w-28 sm:h-28 shrink-0 rounded-full flex flex-col items-center justify-center bg-gradient-to-br shadow-2xl border-4 border-white/20',
          current ? columnStyleForNumber(current).ball : 'from-slate-700 to-slate-900'
        )}
        aria-live="polite"
        aria-label={current ? `Current ball ${letterForNumber(current)} ${current}` : 'No ball called yet'}
      >
        {current ? (
          <>
            <span className="text-sm font-black tracking-[0.3em] text-white/85">{letterForNumber(current)}</span>
            <span className="text-4xl sm:text-5xl font-black text-white leading-none">{current}</span>
          </>
        ) : (
          <span className="text-white/70 font-black text-center px-2 text-sm">READY?</span>
        )}
      </motion.div>
      <div className="min-w-0">
        <p className="text-xs font-bold tracking-widest text-slate-500 mb-2">
          {called.length} OF 75 CALLED
        </p>
        {recent.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {recent.map(n => (
              <span
                key={n}
                className={cn(
                  'inline-flex items-center justify-center w-10 h-10 rounded-full bg-gradient-to-br text-white font-black text-sm border-2 border-white/15',
                  columnStyleForNumber(n).ball
                )}
              >
                {n}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-slate-400 text-sm">Waiting for the first ball…</p>
        )}
      </div>
    </div>
  );
}

/**
 * Full 1-75 called board. Numbers stay full readable size and the
 * grid wraps (10 across on phones, 15 across on wider screens) —
 * nothing is shrunk or hidden.
 */
export function CalledBoard({ called }: { called: number[] }) {
  const calledSet = new Set(called);
  const current = called.length > 0 ? called[called.length - 1] : null;
  return (
    <div className="w-full bg-slate-900/60 border border-slate-800 rounded-3xl p-3 sm:p-4">
      <p className="text-xs font-bold tracking-widest text-slate-500 px-1 pb-3">CALLED NUMBERS</p>
      <div className="grid grid-cols-10 sm:grid-cols-[repeat(15,minmax(0,1fr))] gap-1.5">
        {Array.from({ length: 75 }, (_, i) => i + 1).map(n => {
          const isCalled = calledSet.has(n);
          return (
            <div
              key={n}
              className={cn(
                'aspect-square rounded-lg flex items-center justify-center font-black text-sm sm:text-base',
                n === current
                  ? 'bg-yellow-300 text-black ring-2 ring-yellow-100'
                  : isCalled
                    ? cn('bg-gradient-to-br text-white', columnStyleForNumber(n).ball)
                    : 'bg-slate-950 border border-slate-800/80 text-slate-600'
              )}
            >
              {n}
            </div>
          );
        })}
      </div>
    </div>
  );
}
