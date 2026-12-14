/* 深浅主题的切换按钮：登录页和分享页用，登录后的入口在账号菜单里。 */

import { Moon, Sun } from "lucide-react";
import { setTheme, useTheme } from "@/lib/theme";
import { Button } from "@/components/ui/button";

export function ThemeToggle({ className }: { className?: string }) {
  const theme = useTheme();
  const light = theme === "light";
  const label = light ? "切换到深色主题" : "切换到浅色主题";
  return (
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} onClick={() => setTheme(light ? "dark" : "light")} className={className}>
      {light ? <Moon className="size-4" aria-hidden="true" /> : <Sun className="size-4" aria-hidden="true" />}
    </Button>
  );
}
