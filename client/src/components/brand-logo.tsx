import { cn } from "@/lib/utils";

interface BrandLogoProps {
  className?: string;
  onDark?: boolean;
}

export default function BrandLogo({ className, onDark = false }: BrandLogoProps) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center",
        onDark && "rounded-md bg-[#FBF7F0] px-2.5 py-1.5",
        className
      )}
    >
      <img
        src="/brand/leapup-logo.png"
        alt="LeapUp"
        className="block h-auto w-full"
      />
    </span>
  );
}
