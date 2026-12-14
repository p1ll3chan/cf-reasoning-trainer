import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

// DESIGN.md badges: mono, uppercase, 2px ink border, square. Role colours are reserved for roles.
const badgeVariants = cva(
  "inline-flex items-center rounded-none border-2 border-foreground px-2 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wide text-foreground",
  {
    variants: {
      variant: {
        default: "bg-primary",
        secondary: "bg-highlight",
        destructive: "bg-destructive",
        success: "bg-success",
        outline: "bg-card",
        owner: "bg-role-owner",
        mentor: "bg-role-mentor",
        student: "bg-role-student",
      },
    },
    defaultVariants: { variant: "outline" },
  }
)

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}

export { Badge, badgeVariants }
