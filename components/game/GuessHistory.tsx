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
}

interface GuessHistoryProps {
  guesses: GuessRecord[];
  myPlayerName: string;
  opponentName: string;
}

export function GuessHistory({ guesses, myPlayerName, opponentName }: GuessHistoryProps) {
  const myGuesses = guesses.filter(g => g.isMine);
  const theirGuesses = guesses.filter(g => !g.isMine);

  if (guesses.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-48 text-slate-500 italic border-2 border-dashed border-slate-800 rounded-xl">
        <p>No guesses yet.</p>
        <p className="text-sm">The hunt begins.</p>
      </div>
    );
  }

  const renderGuessList = (list: GuessRecord[], title: string, isMine: boolean) => (
    <div className="flex-1 flex flex-col min-w-0 min-h-0">
      <div className="text-xs font-bold text-slate-400 uppercase tracking-wider text-center sticky top-0 bg-slate-900 pb-3 pt-1 z-10 border-b border-slate-800 mb-4">
        {title}
      </div>
      <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-y-auto overscroll-contain touch-pan-y [-webkit-overflow-scrolling:touch] pr-2 scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-transparent pb-4">
        <AnimatePresence initial={false}>
          {list.map((guess, index) => (
            <motion.div
              key={guess.id}
              initial={{ opacity: 0, y: -20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.3, type: 'spring' }}
              className={cn(
                "flex flex-col p-3 rounded-xl border-2 shadow-sm",
                isMine 
                  ? "border-emerald-500/30 bg-emerald-950/20" 
                  : "border-blue-500/30 bg-blue-950/20"
              )}
            >
              <div className="flex justify-between items-center mb-2">
                <div className="text-xl font-mono font-bold tracking-widest text-white">
                  {guess.guess}
                </div>
                {guess.position_score === 4 && (
                  <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider bg-emerald-500/10 px-1 py-0.5 rounded">
                    Cracked
                  </span>
                )}
              </div>
              
              <div className="flex justify-between gap-2">
                <div className="flex flex-col items-center bg-slate-950/50 rounded px-2 py-1 flex-1">
                  <span className="text-[10px] text-slate-400 font-bold">NUM</span>
                  <span className="text-lg font-bold text-blue-400">{guess.number_score}</span>
                </div>
                <div className="flex flex-col items-center bg-slate-950/50 rounded px-2 py-1 flex-1">
                  <span className="text-[10px] text-slate-400 font-bold">POS</span>
                  <span className="text-lg font-bold text-emerald-400">{guess.position_score}</span>
                </div>
              </div>

              {index === 0 && (
                <div className="mt-2 pt-2 border-t border-slate-800/50 text-[11px] italic text-slate-400 text-center leading-tight">
                  {guess.position_score === 4 && 'Secret revealed.'}
                  {guess.number_score === 4 && guess.position_score === 3 && 'One position away.'}
                  {guess.number_score === 4 && guess.position_score < 3 && 'All digits, wrong pos.'}
                  {guess.number_score === 3 && guess.position_score === 3 && 'Almost cracked.'}
                  {guess.number_score > 0 && guess.number_score < 3 && "Getting close."}
                  {guess.number_score === 0 && "Completely cold."}
                </div>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );

  return (
    <div className="flex gap-4 h-full min-h-0 overflow-hidden">
      {renderGuessList(myGuesses, myPlayerName, true)}
      <div className="w-px bg-slate-800 shrink-0" />
      {renderGuessList(theirGuesses, opponentName, false)}
    </div>
  );
}
