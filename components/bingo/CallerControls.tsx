'use client';

import * as React from 'react';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/Button';
import { Pause, Play, Megaphone } from 'lucide-react';

export const SPEED_OPTIONS = [
  { label: 'Slow · 5s', ms: 5000 },
  { label: 'Normal · 3s', ms: 3000 },
  { label: 'Fast · 1.5s', ms: 1500 },
] as const;

interface CallerControlsProps {
  onCallNext: () => void;
  callDisabled?: boolean;
  autoCall: boolean;
  onAutoCallChange: (value: boolean) => void;
  speedMs: number;
  onSpeedChange: (ms: number) => void;
  /** Shown when the caller is not the local player (online guest view). */
  waitingText?: string;
}

/** Call-next + auto-call + speed, shared by online host, solo, local. */
export function CallerControls({
  onCallNext,
  callDisabled,
  autoCall,
  onAutoCallChange,
  speedMs,
  onSpeedChange,
  waitingText,
}: CallerControlsProps) {
  if (waitingText) {
    return (
      <div className="w-full bg-slate-900/60 border border-slate-800 rounded-3xl px-5 py-4 text-center text-slate-300 font-medium">
        {waitingText}
      </div>
    );
  }
  return (
    <div className="w-full bg-slate-900/60 border border-slate-800 rounded-3xl p-4 flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={onCallNext} disabled={callDisabled} className="gap-2 flex-1 min-w-[160px]">
          <Megaphone className="w-5 h-5" /> CALL NEXT BALL
        </Button>
        <Button
          variant={autoCall ? 'secondary' : 'outline'}
          onClick={() => onAutoCallChange(!autoCall)}
          className="gap-2"
          aria-pressed={autoCall}
        >
          {autoCall ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
          {autoCall ? 'PAUSE AUTO-CALL' : 'AUTO-CALL'}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold tracking-widest text-slate-500 mr-1">SPEED</span>
        {SPEED_OPTIONS.map(option => (
          <button
            key={option.ms}
            type="button"
            onClick={() => onSpeedChange(option.ms)}
            aria-pressed={speedMs === option.ms}
            className={cn(
              'rounded-full px-4 py-2 text-sm font-bold border-2 transition-colors',
              speedMs === option.ms
                ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600'
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

interface AutoDaubToggleProps {
  autoDaub: boolean;
  onChange: (value: boolean) => void;
}

export function AutoDaubToggle({ autoDaub, onChange }: AutoDaubToggleProps) {
  return (
    <button
      type="button"
      onClick={() => onChange(!autoDaub)}
      aria-pressed={autoDaub}
      className={cn(
        'rounded-full px-4 py-2 text-sm font-bold border-2 transition-colors',
        autoDaub
          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
          : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600'
      )}
    >
      Auto-daub {autoDaub ? 'ON' : 'OFF'}
    </button>
  );
}
