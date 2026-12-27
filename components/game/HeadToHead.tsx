'use client';

import * as React from 'react';
import { Trophy, Trash2 } from 'lucide-react';
import {
  MatchRecord,
  aggregateHeadToHead,
  clearMatchHistory,
  loadMatchHistory,
} from '@/lib/game/history';

/** Small "vs Luna: W4 L2 D1" lines shown on game-over scoreboards. */
export function RecordLines({ lines }: { lines: string[] }) {
  if (lines.length === 0) return null;
  return (
    <div className="w-full max-w-sm text-sm font-bold text-slate-300 bg-slate-900/80 border border-slate-800 rounded-2xl px-5 py-3 mb-6">
      <p className="text-xs font-bold text-slate-500 tracking-widest uppercase mb-1">
        Head-to-head (this browser)
      </p>
      {lines.map(line => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function outcomeLabel(record: MatchRecord): string {
  const outcomes = record.opponents.map(o => o.outcome);
  if (outcomes.every(o => o === 'win')) return 'Won';
  if (outcomes.every(o => o === 'draw')) return 'Draw';
  if (outcomes.some(o => o === 'draw')) return 'Draw';
  return 'Lost';
}

const MODE_LABEL: Record<MatchRecord['mode'], string> = {
  online: 'Online',
  vs_ai: 'vs AI',
  pass_play: 'Pass & Play',
};

/**
 * Home-screen head-to-head section. Reads only this browser's
 * localStorage; renders nothing when no matches are recorded.
 */
export function HeadToHeadSection() {
  const [matches, setMatches] = React.useState<MatchRecord[]>([]);
  const [confirmingClear, setConfirmingClear] = React.useState(false);

  /* eslint-disable react-hooks/set-state-in-effect -- hydrating from localStorage on mount */
  React.useEffect(() => {
    setMatches(loadMatchHistory());
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  if (matches.length === 0) return null;

  const entries = aggregateHeadToHead(matches);
  const recent = matches.slice(0, 10);

  const handleClear = () => {
    if (!confirmingClear) {
      setConfirmingClear(true);
      return;
    }
    clearMatchHistory();
    setMatches([]);
    setConfirmingClear(false);
  };

  return (
    <section className="w-full max-w-2xl bg-slate-900/50 backdrop-blur-xl border border-slate-800 rounded-3xl p-5 sm:p-8 shadow-2xl mb-16 text-left">
      <div className="flex items-center justify-between gap-4 mb-1">
        <h2 className="text-xl font-black text-white uppercase tracking-wider flex items-center gap-2">
          <Trophy className="w-5 h-5 text-amber-400" /> Head-to-Head
        </h2>
        <button
          onClick={handleClear}
          className={
            confirmingClear
              ? 'flex items-center gap-1 text-sm font-bold text-red-400 underline underline-offset-4'
              : 'flex items-center gap-1 text-sm font-bold text-slate-500 hover:text-red-400 underline underline-offset-4'
          }
        >
          <Trash2 className="w-4 h-4" />
          {confirmingClear ? 'Tap again to clear all' : 'Clear history'}
        </button>
      </div>
      <p className="text-sm text-slate-500 mb-5">
        Saved only in this browser — clearing browser data deletes it.
      </p>

      <ul className="max-h-64 overflow-y-auto overscroll-contain space-y-2 pr-1">
        {entries.map(entry => (
          <li
            key={`${entry.localPlayerName}|${entry.opponentName}`}
            className="flex items-center gap-3 bg-slate-950/60 border border-slate-800 rounded-xl px-4 py-3"
          >
            <div className="flex-1 min-w-0">
              <p className="font-bold text-slate-200 break-words">
                {entry.localPlayerName} vs {entry.opponentName}
              </p>
              <p className="text-xs text-slate-500">
                {entry.played} {entry.played === 1 ? 'match' : 'matches'} · last{' '}
                {formatDate(entry.lastPlayedAt)}
              </p>
            </div>
            <p className="font-black text-white whitespace-nowrap">
              <span className="text-emerald-400">W{entry.wins}</span>{' '}
              <span className="text-red-400">L{entry.losses}</span>{' '}
              <span className="text-amber-400">D{entry.draws}</span>
            </p>
          </li>
        ))}
      </ul>

      <h3 className="text-sm font-bold text-slate-500 tracking-widest uppercase mt-6 mb-3">
        Recent matches
      </h3>
      <ul className="max-h-64 overflow-y-auto overscroll-contain space-y-2 pr-1">
        {recent.map(record => (
          <li
            key={record.id}
            className="bg-slate-950/60 border border-slate-800 rounded-xl px-4 py-3"
          >
            <p className="font-bold text-slate-200 break-words">
              {record.localPlayerName} vs{' '}
              {record.opponents.map(o => o.name).join(', ')} — {outcomeLabel(record)}
            </p>
            <p className="text-xs text-slate-500">
              {MODE_LABEL[record.mode]} · {formatDate(record.playedAt)} ·{' '}
              {record.opponents
                .map(o => `${o.myGuesses}–${o.opponentGuesses} guesses vs ${o.name}`)
                .join(' · ')}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
