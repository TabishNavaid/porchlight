"use client";

/**
 * A fader.
 *
 * It is a real `<input type="range">` with a real `<label>`. Every div-based
 * slider on the web has to reimplement arrow keys, Home/End, page steps, the
 * value announcement and the focus ring, and almost none of them get all five
 * right. This one gets them for free.
 */

import { useId } from "react";

import { GlossaryTip } from "@/components/GlossaryTip";

export interface FaderProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  /** Glossary entry id, for the explain button. */
  tip?: string;
  min?: number;
  max?: number;
  step?: number;
  /** Rendered after the number, e.g. "bpm". */
  unit?: string;
  /** Overrides the numeric readout, e.g. "off". */
  format?: (value: number) => string;
  disabled?: boolean;
}

export function Fader({
  label,
  value,
  onChange,
  tip,
  min = 0,
  max = 100,
  step = 1,
  unit,
  format,
  disabled,
}: FaderProps) {
  const id = useId();
  const display = format ? format(value) : `${value}${unit ? ` ${unit}` : ""}`;

  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1">
      <label htmlFor={id} className="text-sm text-bone-dim">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <output htmlFor={id} className="font-mono text-xs tabular-nums text-bone">
          {display}
        </output>
        {tip ? <GlossaryTip id={tip} /> : null}
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
        className="col-span-2"
      />
    </div>
  );
}
