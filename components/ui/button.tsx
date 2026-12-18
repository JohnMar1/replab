import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[0.6rem] border font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
  {
    variants: {
      variant: {
        primary: "border-transparent bg-accent text-accent-ink hover:brightness-105 active:brightness-95",
        secondary: "border-line bg-surface-2 text-ink hover:border-line-strong",
        outline: "border-line bg-transparent text-ink hover:border-accent hover:text-accent",
        ghost: "border-transparent bg-transparent text-muted hover:bg-surface-2 hover:text-ink",
        danger: "border-danger/45 bg-transparent text-danger hover:bg-danger/10",
      },
      size: {
        sm: "min-h-9 px-3 py-1.5 text-sm",
        md: "min-h-11 px-4 py-2 text-sm",
        lg: "min-h-12 px-5 py-2.5 text-base",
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
