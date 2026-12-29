import { useId } from 'react';
import { DreamwardCompanion, type CompanionMode } from './companion/DreamwardCompanion';

/** A quiet horizon with a single winding trail. Mirrors with the reading direction. */
export function Trail({ mode, guiding }: { mode: CompanionMode; guiding: boolean }) {
  const id = useId();
  return (
    <div aria-hidden className="relative h-36 w-full overflow-hidden rounded-xl sm:h-48">
      <div className="dw-sky absolute inset-0 rounded-xl" />
      <svg className="absolute inset-0 h-full w-full rtl:-scale-x-100" viewBox="0 0 400 210" preserveAspectRatio="none" fill="none">
        <defs>
          <linearGradient id={id} x2="0" y2="1">
            <stop stopColor="var(--rz-fg)" stopOpacity=".11" />
            <stop offset="1" stopColor="var(--rz-fg)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 1, 2].map(i => (
          <path key={i} d={[
            'M-5 93 Q65 34 145 107 T289 99 Q349 71 408 104 V210 H-5Z',
            'M-5 126 Q72 74 186 131 Q225 151 301 119 T408 106 V210 H-5Z',
            'M-5 164 Q103 109 240 158 Q310 181 408 136 V210 H-5Z',
          ][i]} fill={`url(#${id})`} stroke="var(--rz-fg)" strokeOpacity=".13" />
        ))}
        <path d="M25 189C106 133 256 185 217 150S190 119 267 94" stroke="var(--rz-fg)" strokeOpacity=".6" strokeDasharray="2 5" strokeLinecap="round" strokeWidth="1.6" />
        {[[25,189],[110,164],[215,149],[202,120],[267,94]].map(([x,y]) =>
          <circle key={x} cx={x} cy={y} r="3" fill="var(--rz-fg)" opacity=".8" />
        )}
      </svg>
      <div className="absolute inset-y-0 start-[68%] flex h-[53%] -translate-x-1/2 items-center rtl:translate-x-1/2">
        <DreamwardCompanion mode={mode} state={guiding ? 'guiding' : 'listening'} size={88} />
      </div>
    </div>
  );
}
