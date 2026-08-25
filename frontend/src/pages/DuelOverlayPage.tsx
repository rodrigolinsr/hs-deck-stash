import { useEffect, useMemo, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Swords, Trophy } from "lucide-react";
import { useLocation, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { apiGet } from "@/lib/api";
import type { AppLocale } from "@/lib/i18n";
import type { DuelPhase, DuelWidgetView } from "@/lib/types";

const phaseTone: Record<DuelPhase, string> = {
  lineup_submission: "bg-sky-400/15 text-sky-200 ring-sky-300/25",
  banning: "bg-rose-400/15 text-rose-200 ring-rose-300/25",
  active: "bg-emerald-400/15 text-emerald-200 ring-emerald-300/25",
  completed: "bg-amber-400/15 text-amber-100 ring-amber-300/25",
};

export default function DuelOverlayPage() {
  const { duelId = "" } = useParams();
  const { search } = useLocation();
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();
  const locale = useMemo(() => new URLSearchParams(search).get("lang"), [search]);
  const validLocale = locale === "en" || locale === "pt-BR" ? locale as AppLocale : null;

  useEffect(() => {
    document.body.classList.add("duel-widget-page");
    return () => document.body.classList.remove("duel-widget-page");
  }, []);

  useEffect(() => {
    if (!validLocale) return;
    const previousLocale = i18n.language;
    void i18n.changeLanguage(validLocale);
    return () => { void i18n.changeLanguage(previousLocale); };
  }, [i18n, validLocale]);

  const widgetQuery = useQuery({
    queryKey: ["duel-widget", duelId],
    queryFn: async () => {
      const current = queryClient.getQueryData<DuelWidgetView>(["duel-widget", duelId]);
      const suffix = current ? `?after_version=${current.version}` : "";
      return (await apiGet<DuelWidgetView | undefined>(`/duels/${duelId}/widget${suffix}`)) ?? current ?? null;
    },
    refetchInterval: (query) => query.state.data?.phase === "completed" ? 10_000 : 2_000,
  });
  const duel = widgetQuery.data;

  if (widgetQuery.isLoading) return <OverlayFrame><p className="text-center text-sm font-medium text-white/65">{t("common.loading")}</p></OverlayFrame>;
  if (!duel || widgetQuery.isError) return <OverlayFrame><p className="text-center text-sm font-medium text-white/65">{t("errors.duelNotFound")}</p></OverlayFrame>;

  const status = {
    lineup_submission: t("duel.preparingLineups"),
    banning: t("duel.banningDecks"),
    active: t("duel.live"),
    completed: t("duel.completed"),
  }[duel.phase];
  const format = duel.format === "STANDARD" ? t("duel.standard") : t("duel.wild");
  const winningRole = duel.phase === "completed"
    ? duel.score.challenger > duel.score.challenged ? "challenger" : "challenged"
    : null;

  return (
    <OverlayFrame>
      <div className="flex min-w-0 items-center gap-3 px-5 py-3 sm:gap-5 sm:px-6">
        <Player name={duel.challenger_name} score={duel.score.challenger} align="right" winner={winningRole === "challenger"} />
        <div className="flex shrink-0 flex-col items-center gap-1.5">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] ring-1 ${phaseTone[duel.phase]}`}>
            {duel.phase !== "completed" ? <Swords className="size-3" /> : null}{status}
          </span>
          <span className="font-mono text-[10px] font-medium tracking-wide text-white/50">{t("duel.bestOf", { count: duel.best_of })} · {format}</span>
        </div>
        <Player name={duel.challenged_name} score={duel.score.challenged} winner={winningRole === "challenged"} />
      </div>
    </OverlayFrame>
  );
}

function OverlayFrame({ children }: { children: ReactNode }) {
  return <main className="mx-auto flex min-h-[180px] w-full max-w-[960px] items-center px-3 py-4 font-sans"><section className="w-full overflow-hidden rounded-2xl border border-white/15 bg-[#10131d]/95 shadow-[0_14px_45px_rgba(0,0,0,0.45)] backdrop-blur-sm">{children}</section></main>;
}

function Player({ name, score, align = "left", winner = false }: { name: string; score: number; align?: "left" | "right"; winner?: boolean }) {
  return <div className={`relative flex min-w-0 flex-1 items-center gap-3 ${align === "right" ? "flex-row-reverse text-right" : "text-left"}`}>
    <span className={`relative flex size-11 shrink-0 items-center justify-center rounded-xl border font-heading text-3xl font-bold tabular-nums shadow-inner ${winner ? "border-amber-200/70 bg-amber-300 text-amber-950 shadow-[0_0_25px_rgba(251,191,36,0.7)]" : "border-amber-300/20 bg-amber-400/10 text-amber-200"}`}>
      {score}
      {winner ? <Trophy aria-hidden className="absolute -right-1.5 -top-1.5 size-4 rounded-full bg-amber-950 p-0.5 text-amber-200 shadow-sm" /> : null}
    </span>
    <p className={`truncate font-heading text-lg font-semibold sm:text-xl ${winner ? "text-amber-100" : "text-white"}`}>{name}</p>
  </div>;
}
