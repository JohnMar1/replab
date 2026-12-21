import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl border font-semibold transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
  {
    variants: {
      variant: {
        primary: "border-transparent bg-accent text-accent-ink shadow-sm hover:brightness-105 hover:shadow-md active:brightness-95",
        secondary: "border-line bg-surface text-ink shadow-sm hover:border-line-strong hover:bg-surface-2",
        outline: "border-line-strong bg-transparent text-ink hover:border-accent hover:bg-accent-soft hover:text-accent",
        ghost: "border-transparent bg-transparent text-muted hover:bg-surface-2 hover:text-ink",
        danger: "border-danger/40 bg-danger/5 text-danger hover:border-danger/60 hover:bg-danger/10",
      },
      size: {
        sm: "min-h-10 px-3.5 py-2 text-sm",
        md: "min-h-11 px-4.5 py-2.5 text-sm",
        lg: "min-h-12 px-5 py-3 text-base",
        icon: "size-11 p-0",
      },
    },
    defaultVariants: {
      variant: "secondary",
      size: "md",
    },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
