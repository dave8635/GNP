'use client';

import * as React from 'react';
import { motion } from 'framer-motion';
import { User } from 'lucide-react';
import { cn } from '../ui/Button';

interface PlayerCardProps {
  name: string;
  isOnline: boolean;
  status: 'playing' | 'waiting' | 'thinking' | 'winner' | 'loser' | 'draw' | 'disconnected';
  isTurn?: boolean;
  /** Small line under the name, e.g. "Guessing B" in 3-player mode. */
  subtitle?: string;
  /** Smaller padding/avatar so three cards fit a phone screen. */
  compact?: boolean;
}

export function PlayerCard({ name, isOnline, status, isTurn, subtitle, compact }: PlayerCardProps) {
  const getInitials = (name: string) => name.substring(0, 2).toUpperCase();

  return (
    <motion.div
      animate={{
        scale: isTurn ? 1.05 : 1,
        boxShadow: isTurn ? '0 0 20px rgba(16, 185, 129, 0.4)' : '0 0 0px rgba(0,0,0,0)',
      }}
      className={cn(
        "relative flex flex-col items-center justify-center rounded-2xl border-2 transition-colors",
        compact ? "p-3" : "p-6",
        isTurn ? "border-emerald-500 bg-slate-900" : "border-slate-800 bg-slate-950 opacity-80"
      )}
    >
      {/* Online indicator */}
      <div className="absolute top-4 right-4 flex items-center gap-2">
        <div className={cn("w-2 h-2 rounded-full", isOnline ? "bg-emerald-500" : "bg-red-500")} />
        <span className={cn("text-xs text-slate-400 font-medium", compact && "hidden sm:inline")}>
          {isOnline ? 'Online' : 'Offline'}
        </span>
      </div>

      {/* Avatar */}
      <div className={cn(
        compact ? "w-10 h-10 text-base mb-2" : "w-16 h-16 text-xl mb-4",
        "rounded-full flex items-center justify-center font-bold",
        isTurn ? "bg-emerald-500/20 text-emerald-400" : "bg-slate-800 text-slate-400"
      )}>
        {name ? getInitials(name) : <User />}
      </div>

      {/* Name */}
      <h3 className={cn("font-bold text-white mb-2 max-w-full truncate", compact ? "text-base" : "text-xl")}>{name || 'Waiting...'}</h3>
      {subtitle && (
        <p className="text-xs text-slate-400 -mt-1 mb-2 text-center">{subtitle}</p>
      )}

      {/* Status Badge */}
      <div className={cn(
        "px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider",
        {
          'bg-emerald-500 text-black': status === 'playing' || status === 'winner',
          'bg-amber-500 text-black animate-pulse': status === 'thinking',
          'bg-amber-400 text-black': status === 'draw',
          'bg-slate-700 text-slate-300': status === 'waiting',
          'bg-red-500 text-black': status === 'loser' || status === 'disconnected',
        }
      )}>
        {status === 'playing' && 'Your Turn'}
        {status === 'thinking' && 'Thinking...'}
        {status === 'waiting' && 'Waiting'}
        {status === 'winner' && 'Winner!'}
        {status === 'loser' && 'Defeated'}
        {status === 'draw' && 'Draw'}
        {status === 'disconnected' && 'Disconnected'}
      </div>
    </motion.div>
  );
}
