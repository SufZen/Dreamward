import { useId } from 'react';
import compass from './compass.json';
import './companion.css';

export type CompanionMode = 'animated' | 'static' | 'hidden';
export type CompanionState = 'listening' | 'thinking' | 'guiding';

interface Props {
  state: CompanionState;
  mode: CompanionMode;
  size?: number;
}

/** Decorative. The caller owns the accessible action and any request status. */
export function DreamwardCompanion({ state, mode, size = 72 }: Props) {
  const id = useId();
  if (mode === 'hidden') return null;
  const { body, trail, point } = compass[state];

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className="dw-companion"
      data-mode={mode}
      data-state={state}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      strokeLinecap="round"
    >
      <defs>
        <linearGradient id={`${id}-rim`} x1="0%" y1="0%" x2="92%" y2="100%">
          <stop stopColor="currentColor" stopOpacity=".92" />
          <stop offset=".53" stopColor="currentColor" stopOpacity=".16" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".7" />
        </linearGradient>
        <radialGradient id={`${id}-light`}>
          <stop stopColor="var(--rz-accent)" stopOpacity=".52" />
          <stop offset=".55" stopColor="var(--rz-accent)" stopOpacity=".09" />
          <stop offset="1" stopColor="var(--rz-accent)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g className="dw-companion-body">
        <path d={body} fill={`url(#${id}-rim)`} fillOpacity=".26" stroke={`url(#${id}-rim)`} strokeWidth="2.6" />
        <g className="dw-companion-trail">
          <path d={trail} stroke={`url(#${id}-rim)`} strokeWidth="1.8" />
          <circle cx={point[0]} cy={point[1]} r="3.2" fill="currentColor" />
        </g>
        <g className="dw-companion-core">
          <circle cx="50" cy="50" r="30" fill={`url(#${id}-light)`} />
          <path d={compass.core} fill="var(--rz-accent-text)" />
        </g>
      </g>
    </svg>
  );
}
