import { Link } from "react-router-dom";

export const BrandMark = ({ className = "" }: { className?: string }) => (
  <Link to="/" className={`inline-flex items-center gap-2 ${className}`}>
    <span className="grid h-9 w-9 place-items-center rounded-full bg-gradient-primary text-primary-foreground shadow-elegant font-display text-lg leading-none">
      ★
    </span>
    <span className="leading-tight">
      <span className="block font-display text-base font-bold text-foreground">Five Star Chicken</span>
      <span className="block text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Good Home Place</span>
    </span>
  </Link>
);
