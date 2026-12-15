import { Check, CircleAlert, Info, LoaderCircle, TriangleAlert, X } from "lucide-react";
import { Toaster as SonnerToaster, type ToasterProps } from "sonner";
import { useTheme } from "@/lib/theme";

function Toaster(props: ToasterProps) {
  const theme = useTheme();
  return (
    <SonnerToaster
      theme={theme}
      position="top-center"
      icons={{
        success: <Check className="size-4 text-copper-text-dim" />,
        error: <CircleAlert className="size-4 text-danger" />,
        warning: <TriangleAlert className="size-4 text-copper-text-dim" />,
        info: <Info className="size-4 text-info" />,
        loading: <LoaderCircle className="size-4 animate-spin text-copper-text-dim" />,
        close: <X className="size-4" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            "bg-popover text-foreground border border-border shadow-pop rounded-lg font-sans text-[13px]",
          description: "text-fg-3",
          actionButton:
            "bg-primary text-primary-foreground font-medium rounded-md px-3 py-1 text-xs transition-colors hover:bg-primary-hover",
          cancelButton:
            "bg-secondary text-secondary-foreground rounded-md px-3 py-1 text-xs transition-colors hover:bg-secondary-hover",
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
export type { ToasterProps };
