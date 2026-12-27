'use client';

import * as React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../ui/Button';

export interface GuessRecord {
  id: string;
  guess: string;
  number_score: number;
  position_score: number;
  player_id: string;
  isMine: boolean;
  target_player_id?: string;
  created_at?: string;
}

export type HistoryAccent = 'emerald' | 'blue' | 'amber';

export interface HistoryColumn {
  title: string;
  guesses: GuessRecord[];
  accent: HistoryAccent;
}

interface GuessHistoryProps {
  guesses: GuessRecord[];
  myPlayerName: string;
  opponentName: string;
  /** Per-player columns (3-player mode). Overrides the 2-column split. */
  columns?: HistoryColumn[];
}

const ACCENT_CLASSES: Record<HistoryAccent, string> = {
  emerald: 'border-emerald-500/30 bg-emerald-950/20',
  blue: 'border-blue-500/30 bg-blue-950/20',
  amber: 'border-amber-500/30 bg-amber-950/20',
};

export function GuessHistory({ guesses, myPlayerName, opponentName, columns }: GuessHistoryProps) {
  const cols: HistoryColumn[] = columns ?? [
    { title: myPlayerName, guesses: guesses.filter(g => g.isMine), accent: 'emerald' },
    { title: opponentName, guesses: guesses.filter(g => !g.isMine), accent: 'blue' },
  ];

  if (guesses.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-48 text-slate-500 italic border-2 border-dashed border-slate-800 rounded-xl">
        <p>No guesses yet.</p>
        <p className="text-sm">The hunt begins.</p>
      </div>
    );
  }

  const dense = cols.length >= 3;

  const renderGuessList = (column: HistoryColumn) => (
    <div key={column.title} className={cn('flex-1 flex flex-col min-h-0', cols.length > 3 ? 'min-w-[104px]' : 'min-w-0')}>
      <div
        className={cn(
          'shrink-0 font-bold text-slate-400 uppercase text-center sticky top-0 bg-slate-900 pb-3 pt-1 z-10 border-b border-slate-800 mb-4 break-words leading-tight',
          dense ? 'text-[10px] tracking-wide min-h-10 flex flex-col items-center justify-end' : 'text-xs tracking-wider truncate'
        )}
      >
        {dense && column.title.includes(' → ') ? (
          <>
            <span className="max-w-full break-words">{column.title.split(' → ')[0]}</span>
            <span className="max-w-full break-words text-slate-500">→ {column.title.split(' → ')[1]}</span>
          </>
        ) : (
          column.title
        )}
      </div>
      <div
        className={cn(
          'flex-1 min-h-0 min-w-0 w-full flex flex-col overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y [-webkit-overflow-scrolling:touch] scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-transparent pb-4',
          dense ? 'gap-2 pr-0.5' : 'gap-3 pr-2'
        )}
      >
        <AnimatePresence initial={false}>
          {column.guesses.map((guess, index) => (
            <motion.div
              key={guess.id}
              initial={{ opacity: 0, y: -20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.3, type: 'spring' }}
              className={cn(
                'flex flex-col shrink-0 rounded-xl border-2 shadow-sm w-full max-w-full min-w-0 overflow-hidden',
                dense ? 'p-2' : 'p-3',
                ACCENT_CLASSES[column.accent]
              )}
            >
              <div className={cn('flex shrink-0 items-center mb-2 min-w-0', dense ? 'flex-col justify-center gap-1' : 'justify-between')}>
                <div
                  className={cn(
                    'font-mono font-bold text-white whitespace-nowrap',
                    dense ? 'text-base tracking-[0.12em]' : 'text-xl tracking-widest'
                  )}
                >
                  {guess.guess}
                </div>
                {guess.position_score === 4 && (
                  <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider bg-emerald-500/10 px-1 py-0.5 rounded">
                    Cracked
                  </span>
                )}
              </div>

              <div className={cn('flex shrink-0 justify-between w-full min-w-0', dense ? 'gap-1' : 'gap-2')}>
                <div
                  className={cn(
                    'flex shrink-0 flex-col items-center bg-slate-950/50 rounded py-1 flex-1 min-w-0',
                    dense ? 'px-0.5' : 'px-2'
                  )}
                >
                  <span className={cn('text-slate-400 font-bold whitespace-nowrap', dense ? 'text-[9px]' : 'text-[10px]')}>NUM</span>
                  <span className={cn('font-bold text-blue-400', dense ? 'text-base' : 'text-lg')}>{guess.number_score}</span>
                </div>
                <div
                  className={cn(
                    'flex shrink-0 flex-col items-center bg-slate-950/50 rounded py-1 flex-1 min-w-0',
                    dense ? 'px-0.5' : 'px-2'
                  )}
                >
                  <span className={cn('text-slate-400 font-bold whitespace-nowrap', dense ? 'text-[9px]' : 'text-[10px]')}>POS</span>
                  <span className={cn('font-bold text-emerald-400', dense ? 'text-base' : 'text-lg')}>{guess.position_score}</span>
                </div>
              </div>

              {index === 0 && (
                <div className="mt-2 shrink-0 pt-2 border-t border-slate-800/50 text-[11px] italic text-slate-400 text-center leading-tight">
                  {guess.position_score === 4 && 'Secret revealed.'}
                  {guess.number_score === 4 && guess.position_score === 3 && 'One position away.'}
                  {guess.number_score === 4 && guess.position_score < 3 && 'All digits, wrong pos.'}
                  {guess.number_score === 3 && guess.position_score === 3 && 'Almost cracked.'}
                  {guess.number_score > 0 && guess.number_score < 3 && 'Getting close.'}
                  {guess.number_score === 0 && 'Completely cold.'}
                </div>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );

  return (
    <div className={cn('flex h-full min-h-0 min-w-0 w-full', dense ? 'gap-2' : 'gap-4', cols.length > 3 ? 'overflow-x-auto overflow-y-hidden touch-pan-x pb-2' : 'overflow-hidden')}>
      {cols.map((column, i) => (
        <React.Fragment key={column.title}>
          {i > 0 && <div className="w-px bg-slate-800 shrink-0" />}
          {renderGuessList(column)}
        </React.Fragment>
      ))}
    </div>
  );
}
