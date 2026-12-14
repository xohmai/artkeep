import * as React from "react";

import { cn } from "@/lib/utils";

type AvatarSize = "sm" | "default" | "lg";

const avatarSizes: Record<AvatarSize, string> = {
  sm: "size-6 text-[11px]",
  default: "size-8 text-xs",
  lg: "size-10 text-sm",
};

export type AvatarProps = React.ComponentPropsWithoutRef<"span"> & {
  size?: AvatarSize;
};

const Avatar = React.forwardRef<HTMLSpanElement, AvatarProps>(
  ({ className, size = "default", ...props }, ref) => (
    <span
      ref={ref}
      data-slot="avatar"
      data-size={size}
      className={cn(
        "relative flex shrink-0 overflow-hidden rounded-full bg-copper-wash",
        avatarSizes[size],
        className,
      )}
      {...props}
    />
  ),
);
Avatar.displayName = "Avatar";

export type AvatarImageProps = React.ComponentPropsWithoutRef<"span">;

const AvatarImage = React.forwardRef<HTMLSpanElement, AvatarImageProps>(
  ({ className, ...props }, ref) => (
    <span ref={ref} data-slot="avatar-image" className={cn(className)} {...props} />
  ),
);
AvatarImage.displayName = "AvatarImage";

export type AvatarFallbackProps = React.ComponentPropsWithoutRef<"span">;

const AvatarFallback = React.forwardRef<HTMLSpanElement, AvatarFallbackProps>(
  ({ className, ...props }, ref) => (
    <span
      ref={ref}
      data-slot="avatar-fallback"
      className={cn(
        "flex h-full w-full items-center justify-center rounded-full bg-copper-wash font-medium text-copper-text",
        className,
      )}
      {...props}
    />
  ),
);
AvatarFallback.displayName = "AvatarFallback";

export { Avatar, AvatarImage, AvatarFallback };
