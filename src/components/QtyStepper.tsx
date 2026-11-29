interface Props {
  qty: number;
  max: number;
  /** Item name, for screen-reader button labels. */
  name: string;
  onDec: () => void;
  onInc: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
}

/** − n + for how many copies of something are in the pile. */
export function QtyStepper({ qty, max, name, onDec, onInc, className = '' }: Props) {
  return (
    <span className={`qty-stepper ${className}`}>
      <button type="button" onClick={onDec} aria-label={qty > 1 ? `One fewer ${name}` : `Remove ${name}`}>
        −
      </button>
      <output aria-live="polite" aria-label={`${qty} of ${max}`}>
        {qty}
      </output>
      <button type="button" onClick={onInc} disabled={qty >= max} aria-label={`One more ${name}`}>
        +
      </button>
    </span>
  );
}
