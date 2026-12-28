import { useId } from 'react';
import { Check } from 'lucide-react';
import type { ProductColorVariant } from '../types/catalogue';

interface ColorSwatchButtonProps {
  variant: ProductColorVariant;
  selected: boolean;
  onSelect: () => void;
  size?: 'sm' | 'md';
}

export function ColorSwatchButton({
  variant,
  selected,
  onSelect,
  size = 'md',
}: ColorSwatchButtonProps) {
  const clipId = useId();
  const isCompact = size === 'sm';

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={`Select colour option: ${variant.name}`}
      aria-pressed={selected}
      title={variant.name}
      className={`group/swatch relative inline-flex items-center justify-center rounded-full transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9B4D17] focus-visible:ring-offset-2 ${
        isCompact ? 'w-7 h-7 p-0.5' : 'w-10 h-10 p-1'
      } ${
        selected
          ? 'ring-2 ring-[#202735] ring-offset-1 scale-105'
          : 'ring-1 ring-[#D9CBB8] hover:ring-[#202735]/60 hover:scale-105'
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        className="w-full h-full rounded-full overflow-hidden"
        aria-hidden="true"
      >
        <defs>
          <clipPath id={clipId}>
            <circle cx="12" cy="12" r="12" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <rect x="0" y="0" width="24" height="24" fill={variant.swatchHex} />
          {variant.secondarySwatchHex && (
            <polygon points="24,0 24,24 0,24" fill={variant.secondarySwatchHex} />
          )}
        </g>
        <circle
          cx="12"
          cy="12"
          r="11.5"
          fill="none"
          stroke="rgba(32,39,53,0.16)"
          strokeWidth="1"
        />
      </svg>

      {selected && !isCompact && (
        <span className="pointer-events-none absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#202735] text-white flex items-center justify-center shadow-sm">
          <Check className="w-2.5 h-2.5 stroke-[3]" aria-hidden="true" />
        </span>
      )}
    </button>
  );
}
