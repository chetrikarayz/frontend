export function LogoMark({ className = "h-8 w-8 text-primary" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
      <path d="M12 2L4 7V17L12 22L20 17V7L12 2Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M12 6L8 9V15L12 18L16 15V9L12 6Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" opacity="0.6" />
      <path d="M12 10L10.5 12L12 14L13.5 12L12 10Z" fill="currentColor" opacity="0.8" />
    </svg>
  );
}

export function Wordmark({ className = "font-bold text-xl tracking-tight text-slate-900" }: { className?: string }) {
  return (
    <span className={className}>
      CHETRIKA<span className="text-primary font-extrabold ml-1">RAYZ</span>
    </span>
  );
}
