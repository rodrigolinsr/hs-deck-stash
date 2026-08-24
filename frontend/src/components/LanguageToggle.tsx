import { Languages } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";

export default function LanguageToggle() {
  const { t } = useTranslation();
  const { locale, setLocale } = useLocale();
  const next = locale === "en" ? "pt-BR" : "en";
  return <Button variant="ghost" size="sm" onClick={() => setLocale(next)} aria-label={t("nav.switchLanguage")} title={t("nav.switchLanguage")} data-testid="language-toggle"><Languages className="mr-1 size-4"/><span className="font-mono text-xs">{locale === "en" ? "EN" : "PT"}</span><span className="sr-only">{locale === "en" ? t("common.english") : t("common.portugueseBrazil")}</span></Button>;
}
