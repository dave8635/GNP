'use client';

import * as React from 'react';
import { motion } from 'framer-motion';
import { cn } from '../ui/Button';

interface DigitInputGroupProps {
  value: string; // 4-char string
  onChange: (val: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
}

export function DigitInputGroup({ value, onChange, disabled, autoFocus }: DigitInputGroupProps) {
  const inputRefs = React.useRef<(HTMLInputElement | null)[]>([]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, index: number) => {
    if (e.key === 'Backspace') {
      if (!value[index] && index > 0) {
        // Move back
        inputRefs.current[index - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 3) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>, index: number) => {
    const char = e.target.value.slice(-1);
    
    // Only allow numbers
    if (char && !/^\d$/.test(char)) return;

    // Build new value
    const chars = value.split('');
    chars[index] = char || '';
    
    // Convert array back to string, handling gaps
    // Keep spaces in middle if any, but trailing spaces can go, wait actually better to just construct it properly.
    
    // A better approach for state:
    const newValueArr = value.padEnd(4, ' ').split('');
    newValueArr[index] = char || ' ';
    const cleanValue = newValueArr.join('').replace(/\s+$/, '');
    
    onChange(cleanValue);

    // Auto-advance if a character was entered and not at the end
    if (char && index < 3) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 4);
    if (pasted) {
      onChange(pasted);
      const nextIndex = Math.min(pasted.length, 3);
      inputRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div className="flex gap-4 justify-center items-center">
      {[0, 1, 2, 3].map((index) => (
        <motion.div
          key={index}
          whileFocus={{ scale: 1.05 }}
          className="relative"
        >
          <input
            ref={(el) => { inputRefs.current[index] = el; }}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={2} // Allow 2 so we can grab the last char easily
            value={value[index] && value[index] !== ' ' ? value[index] : ''}
            onChange={(e) => handleChange(e, index)}
            onKeyDown={(e) => handleKeyDown(e, index)}
            onPaste={handlePaste}
            disabled={disabled}
            autoFocus={autoFocus && index === 0}
            className={cn(
              "w-16 h-20 sm:w-20 sm:h-24 text-4xl sm:text-5xl text-center bg-slate-900 border-2 rounded-xl transition-colors font-mono",
              disabled ? "border-slate-800 text-slate-500 opacity-50 cursor-not-allowed" : "border-slate-700 text-white focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/20 focus:outline-none shadow-inner"
            )}
          />
        </motion.div>
      ))}
    </div>
  );
}
