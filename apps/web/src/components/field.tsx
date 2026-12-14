import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

interface FieldProps {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  error?: ReactNode | null;
  required?: boolean;
  /** 没填也行时在标签右边标「可选」 */
  optional?: boolean;
  /** 标签行右侧的附加内容 */
  trailing?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** 表单字段：标签、控件、提示或错误。 */
export function Field({ label, htmlFor, hint, error, required, optional, trailing, children, className }: FieldProps) {
  return (
    // 并排的字段高度不一样时（比如一栏多了一行提示），多出来的高度不摊进行里，两栏的标签和输入框才能对齐
    <div className={cn("grid content-start gap-1.5", className)} data-invalid={error ? "" : undefined}>
      <div className="flex min-h-4 items-center justify-between gap-3">
        <Label htmlFor={htmlFor} className={cn(error && "text-danger")}>
          {label}
          {required && (
            <span className="text-copper-text-dim" aria-hidden="true">
              *
            </span>
          )}
        </Label>
        {trailing}
        {optional && !trailing && <span className="text-xs text-fg-4">可选</span>}
      </div>
      {children}
      {error ? (
        <p className="text-xs leading-5 text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs leading-5 text-fg-3">{hint}</p>
      ) : null}
    </div>
  );
}
