import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-[background-color,border-color,color,box-shadow,transform,filter] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground border border-primary-border shadow-xs hover:brightness-[1.06] active:translate-y-[0.5px]',
        destructive:
          'bg-destructive text-destructive-foreground border border-destructive-border shadow-xs hover:brightness-[1.06] active:translate-y-[0.5px]',
        terracotta:
          'bg-terracotta text-terracotta-foreground border border-terracotta shadow-xs hover:brightness-[1.06] active:translate-y-[0.5px]',
        outline:
          'border border-border bg-card text-foreground shadow-xs hover:bg-muted/75 hover:border-input active:shadow-none',
        secondary:
          'border border-secondary-border bg-secondary text-secondary-foreground shadow-xs hover:bg-teal/15',
        ghost:
          'border border-transparent hover:bg-muted/80 hover:text-foreground',
      },
      size: {
        default: 'min-h-9 px-4 py-2',
        sm: 'min-h-8 rounded-md px-3 text-xs',
        lg: 'min-h-10 rounded-md px-8',
        icon: 'h-9 w-9',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return <Comp ref={ref} className={cn(buttonVariants({ variant, size, className }))} {...props} />;
  },
);
Button.displayName = 'Button';
