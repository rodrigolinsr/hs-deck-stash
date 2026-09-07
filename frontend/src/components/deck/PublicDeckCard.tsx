import { Link } from "react-router-dom";
import { Copy, ExternalLink, Gamepad2, Layers3, Trophy, UsersRound, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { copyText } from "@/lib/clipboard";
import { formatDeckClipboard } from "@/lib/deckClipboard";
import { apiGet } from "@/lib/api";
import { classTheme } from "@/lib/hsclasses";
import type { HsReplayDeckStat, PublicDeckDetail, PublicDeckSummary } from "@/lib/types";
import { useTranslation } from "react-i18next";
import { useLocale } from "@/lib/locale";

export default function PublicDeckCard({ deck, showAuthor = true, stat, statsLoading = false }: { deck: PublicDeckSummary; showAuthor?: boolean; stat?: HsReplayDeckStat; statsLoading?: boolean }) {
  const theme = classTheme(deck.hero_class);
  const { t } = useTranslation();
  const { locale } = useLocale();

  async function copyCode() {
    try {
      const detail = await apiGet<PublicDeckDetail>(`/public/decks/${deck.id}`);
      const copied = await copyText(formatDeckClipboard({ name: detail.name, code: detail.code, heroClassName: detail.hero_class_name, format: detail.format, cards: detail.cards }));
      toast[copied ? "success" : "error"](copied ? t("deck.codeCopied") : t("deck.copyFailed"));
    } catch {
      toast.error(t("deck.copyFailed"));
    }
  }

  return (
    <article className="group overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition-all duration-200 hover:-translate-y-1 hover:shadow-lg" style={{ borderColor: `${theme.color}55` }}>
      <Link to={`/public/decks/${deck.id}`} className="relative block h-28 overflow-hidden" style={{ background: theme.bg }}>
        {theme.image ? <img src={theme.image} alt="" className="size-full object-cover opacity-75 transition-transform duration-500 group-hover:scale-105" /> : null}
        <div className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/25 to-black/55" />
        <div className="absolute inset-x-0 bottom-0 h-1" style={{ background: theme.color }} />
        <div className="absolute bottom-3 left-4 flex items-center gap-2 text-white">
          {theme.icon ? <img src={theme.icon} alt="" className="size-8" /> : null}
          <span className="font-heading text-lg font-semibold">{deck.hero_class_name}</span>
        </div>
        <span className="absolute right-3 top-3 rounded-md border border-white/25 bg-black/35 px-2 py-1 font-mono text-xs text-white">{t("deck.cards", { count: deck.card_count })}</span>
      </Link>
      <div className="p-5">
        <Link to={`/public/decks/${deck.id}`} className="block truncate font-heading text-xl font-semibold hover:text-amber-600 hover:underline hover:underline-offset-4 dark:hover:text-amber-400">{deck.name}</Link>
        <p className="mt-1 text-sm text-muted-foreground">{deck.format} · {deck.hero_name || deck.hero_class_name}</p>
        {showAuthor && deck.author_username ? <div className="mt-3 flex items-center justify-between gap-2"><Link to={`/players/${encodeURIComponent(deck.author_username)}`} className="inline-flex min-w-0 items-center gap-1.5 truncate text-sm text-muted-foreground transition-colors hover:text-foreground"><UserRound className="size-3.5 shrink-0" />{deck.author_name}</Link>{deck.community_copies > 1 ? <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground" title={t("deck.duplicateCodes", { count: deck.community_copies })}><UsersRound className="size-3.5" />{deck.community_copies}</span> : null}</div> : null}
        {deck.tags.length > 0 ? <div className="mt-3 flex flex-wrap gap-1.5">{deck.tags.slice(0, 3).map((tag) => <Badge key={tag} variant="outline" className="text-muted-foreground">{tag}</Badge>)}</div> : <div className="mt-3 h-6" />}
        {statsLoading ? <p className="mt-3 text-xs text-muted-foreground">{t("deck.statsLoading")}</p> : stat ? <a href={`https://hsreplay.net/decks/${stat.hsreplay_deck_id}/#gameType=${stat.game_type}`} target="_blank" rel="noreferrer" className="mt-3 grid grid-cols-[1fr_1fr_auto] items-end gap-3 rounded-lg border border-sky-500/25 bg-sky-500/5 px-3 py-2.5 transition-colors hover:bg-sky-500/10" aria-label={t("deck.viewOnHsReplay")}><dl><dt className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground"><Trophy className="size-3 text-sky-600 dark:text-sky-400" />{t("deck.winrate")}</dt><dd className="mt-1 font-heading text-lg font-semibold leading-none text-sky-700 dark:text-sky-300">{stat.win_rate.toFixed(0)}%</dd></dl><dl><dt className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground"><Gamepad2 className="size-3 text-sky-600 dark:text-sky-400" />{t("deck.games")}</dt><dd className="mt-1 font-heading text-lg font-semibold leading-none">{stat.total_games.toLocaleString(locale)}</dd></dl><ExternalLink className="mb-0.5 size-3.5 text-muted-foreground" aria-hidden="true" /></a> : null}
        <div className="mt-4 flex gap-2">
          <Button size="sm" onClick={copyCode} className="bg-amber-600 text-white hover:bg-amber-500 dark:text-black"><Copy className="mr-1.5 size-3.5" />{t("deck.copyCode")}</Button>
          <Link to={`/public/decks/${deck.id}`} className="inline-flex items-center rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"><Layers3 className="mr-1.5 size-3.5" />{t("common.open")}</Link>
        </div>
      </div>
    </article>
  );
}
