import type { InputHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export type InputProps = InputHTMLAttributes<HTMLInputElement>;

export function Input({ className, ...props }: InputProps) {
  return (
    <input
      className={cn(
        "focus-ring flex min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-foreground placeholder:text-muted-foreground shadow-subtle transition-colors disabled:cursor-not-allowed disabled:opacity-50 dark:border-input dark:bg-card",
        className
      )}
      {...props}
    />
  );
}
