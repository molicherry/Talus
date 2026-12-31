import { Languages, Monitor, Moon, Sun } from "lucide-react";

import { useTheme, type Theme } from "../../hooks/use-theme";
import { useTranslation } from "../../i18n";
import { Button } from "../ui/button";

const themeIcons = { light: Sun, dark: Moon, system: Monitor };
const themeNext: Record<Theme, Theme> = { light: "dark", dark: "system", system: "light" };

export function AppearanceControls() {
  const { t, i18n } = useTranslation();
  const { theme, setTheme } = useTheme();
  const ThemeIcon = themeIcons[theme];

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="text-muted-foreground hover:text-foreground"
        onClick={() => setTheme(themeNext[theme])}
        title={t(`theme.${theme}`)}
        aria-label={t(`theme.${theme}`)}
      >
        <ThemeIcon className="size-[18px]" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-9 gap-1.5 px-2 text-muted-foreground hover:text-foreground"
        onClick={() => i18n.changeLanguage(i18n.language === "zh-CN" ? "en" : "zh-CN")}
      >
        <Languages className="hidden size-4 sm:block" />
        {t("language.switch")}
      </Button>
    </>
  );
}
