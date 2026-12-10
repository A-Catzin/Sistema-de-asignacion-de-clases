import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const variantStyles: Record<ButtonVariant, string> = {
  primary:
    "border-transparent bg-primary text-primary-foreground shadow-subtle hover:bg-brandDeep",
  secondary:
    "border-slate-200 bg-white text-brand shadow-subtle hover:border-[#d1dbeb] hover:bg-brandSoft dark:border-line dark:bg-secondary dark:text-secondary-foreground",
  ghost:
    "border-transparent bg-transparent text-ink hover:bg-brandSoft/70 dark:hover:bg-panel",
  danger:
    "border-transparent bg-destructive text-destructive-foreground shadow-subtle hover:bg-red-600"
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
}

export function Button({ className, variant = "primary", type = "button", ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "focus-ring inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        variantStyles[variant],
        className
      )}
      {...props}
    />
  );
}
