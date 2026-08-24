import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Ban, Search, Shield, Swords, Trophy } from "lucide-react";
import AppShell from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { ApiError } from "@/lib/api";
import { duelGet, duelPost } from "@/lib/duelApi";
import type { DuelCreated, DuelDirectoryPage, DuelPhase } from "@/lib/types";
import { useTranslation } from "react-i18next";

function createErrorMessage(error: unknown, fallback: string) {
  if (error instanceof ApiError && typeof error.body === "object" && error.body && "detail" in error.body) {
    return String((error.body as { detail: unknown }).detail);
  }
  return fallback;
}

export default function DuelsPage() {
  const { user } = useCurrentUser();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [challengerName, setChallengerName] = useState("");
  const [challengedName, setChallengedName] = useState("");
  const [format, setFormat] = useState<"STANDARD" | "WILD">("STANDARD");
  const [bestOf, setBestOf] = useState<3 | 5>(3);
  const [bans, setBans] = useState(1);
  const [website, setWebsite] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const wins = Math.floor(bestOf / 2) + 1;
  const requiredDecks = wins + bans;
  const directory = useQuery({
    queryKey: ["duels", status, search],
    queryFn: () => duelGet<DuelDirectoryPage>(`?status=${encodeURIComponent(status)}&search=${encodeURIComponent(search)}`),
    refetchInterval: 10_000,
  });
  const create = useMutation({
    mutationFn: () => duelPost<DuelCreated>("", { challenger_name: challengerName.trim(), challenged_name: challengedName.trim(), format, best_of: bestOf, bans_per_player: bans, website }),
    onSuccess: (result) => {
      if (!result) return;
      navigate(`/duels/${result.duel.id}#token=${encodeURIComponent(result.challenger_token)}`, { state: { inviteToken: result.invite_token } });
    },
  });
  const items = useMemo(() => directory.data?.items ?? [], [directory.data]);
  const phaseLabel: Record<DuelPhase, string> = {
    lineup_submission: t("duel.preparingLineups"), banning: t("duel.banningDecks"), active: t("duel.live"), completed: t("duel.completed"),
  };

  return <AppShell user={user}>
    <section className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(340px,.75fr)] lg:items-start">
      <div className="rounded-3xl border border-border bg-card p-6 shadow-sm sm:p-8">
        <p className="font-mono text-xs uppercase tracking-[0.22em] text-amber-700 dark:text-amber-400">{t("duel.friendlyCompetition")}</p>
        <h1 className="mt-3 font-heading text-4xl font-semibold tracking-tight sm:text-5xl">{t("duel.settleTitle")}</h1>
        <p className="mt-3 max-w-2xl text-muted-foreground">{t("duel.duelDescription")}</p>
        <div className="mt-7 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl bg-muted p-4"><Shield className="size-5 text-amber-600"/><p className="mt-2 font-medium">{t("duel.privateLinks")}</p><p className="mt-1 text-xs text-muted-foreground">{t("duel.privateLinksDescription")}</p></div>
          <div className="rounded-2xl bg-muted p-4"><Ban className="size-5 text-amber-600"/><p className="mt-2 font-medium">{t("duel.simultaneousBans")}</p><p className="mt-1 text-xs text-muted-foreground">{t("duel.simultaneousBansDescription")}</p></div>
          <div className="rounded-2xl bg-muted p-4"><Trophy className="size-5 text-amber-600"/><p className="mt-2 font-medium">{t("duel.conquestScoring")}</p><p className="mt-1 text-xs text-muted-foreground">{t("duel.conquestScoringDescription")}</p></div>
        </div>
      </div>

      <form className="rounded-3xl border border-amber-500/25 bg-card p-5 shadow-sm sm:p-6" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
        <div className="flex items-center gap-2"><Swords className="size-5 text-amber-600"/><h2 className="font-heading text-xl font-semibold">{t("duel.createDuel")}</h2></div>
        <div className="mt-5 grid gap-4">
          <div className="grid gap-2"><Label htmlFor="your-name">{t("duel.yourName")}</Label><Input id="your-name" value={challengerName} onChange={(e) => setChallengerName(e.target.value)} maxLength={60} required placeholder="Jaina" /></div>
          <div className="grid gap-2"><Label htmlFor="opponent-name">{t("duel.challengedPlayer")}</Label><Input id="opponent-name" value={challengedName} onChange={(e) => setChallengedName(e.target.value)} maxLength={60} required placeholder="Thrall" /></div>
          <div className="absolute -left-[9999px]" aria-hidden="true"><Label htmlFor="website">Website</Label><Input id="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></div>
          <div className="grid grid-cols-3 gap-3">
            <label className="grid gap-2 text-sm font-medium">{t("duel.format")}<select value={format} onChange={(e) => setFormat(e.target.value as "STANDARD" | "WILD")} className="h-9 rounded-md border bg-background px-2 text-sm"><option value="STANDARD">{t("duel.standard")}</option><option value="WILD">{t("duel.wild")}</option></select></label>
            <label className="grid gap-2 text-sm font-medium">{t("duel.matches")}<select value={bestOf} onChange={(e) => setBestOf(Number(e.target.value) as 3 | 5)} className="h-9 rounded-md border bg-background px-2 text-sm"><option value="3">{t("duel.bestOf", { count: 3 })}</option><option value="5">{t("duel.bestOf", { count: 5 })}</option></select></label>
            <label className="grid gap-2 text-sm font-medium">{t("duel.bans")}<select value={bans} onChange={(e) => setBans(Number(e.target.value))} className="h-9 rounded-md border bg-background px-2 text-sm"><option value="0">0</option><option value="1">1</option><option value="2">2</option></select></label>
          </div>
        </div>
        <div className="mt-5 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-sm"><strong>{t("duel.eachPlayerBrings", { count: requiredDecks })}</strong><span className="block text-muted-foreground">{t("duel.duelRules", { wins, bans, banLabel: bans === 1 ? t("duel.ban") : t("duel.bansLabel") })}</span></div>
        {create.isError ? <p className="mt-3 text-sm text-destructive" role="alert">{createErrorMessage(create.error, t("duel.createFailed"))}</p> : null}
        <Button type="submit" className="mt-5 w-full" disabled={create.isPending}>{create.isPending ? t("duel.creating") : t("duel.createDuel")}<ArrowRight className="ml-2 size-4"/></Button>
      </form>
    </section>

    <section className="mt-10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><p className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">{t("duel.publicMatchRoom")}</p><h2 className="mt-1 font-heading text-2xl font-semibold">{t("duel.recentDuels")}</h2></div><div className="flex flex-col gap-2 sm:flex-row"><div className="relative"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"/><Input value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9 sm:w-56" placeholder={t("duel.searchPlayers")}/></div><select aria-label={t("duel.filterStatus")} value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 rounded-md border bg-card px-3 text-sm"><option value="">{t("duel.allStatuses")}</option><option value="lineup_submission">{t("duel.preparing")}</option><option value="banning">{t("duel.banning")}</option><option value="active">{t("duel.live")}</option><option value="completed">{t("duel.completed")}</option></select></div></div>
      {directory.isLoading ? <p className="mt-5 rounded-2xl border bg-card p-10 text-center text-muted-foreground">{t("duel.loadingDuels")}</p> : items.length ? <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{items.map((duel) => <Link key={duel.id} to={`/duels/${duel.id}`} className="group rounded-2xl border bg-card p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-amber-500/40"><div className="flex items-center justify-between gap-3"><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${duel.phase === "active" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground"}`}>{phaseLabel[duel.phase]}</span><span className="font-mono text-xs text-muted-foreground">BO{duel.best_of} · {duel.format}</span></div><div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-center gap-2"><p className="truncate font-semibold">{duel.challenger_name}</p><span className="font-heading text-xl font-semibold">{duel.score.challenger}–{duel.score.challenged}</span><p className="truncate text-right font-semibold">{duel.challenged_name}</p></div><div className="mt-4 flex items-center justify-between text-xs text-muted-foreground"><span>{t("duel.gamesAndBans", { games: duel.game_count, bans: duel.bans_per_player })}</span><ArrowRight className="size-4 transition group-hover:translate-x-1"/></div></Link>)}</div> : <p className="mt-5 rounded-2xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">{t("duel.noMatchingDuels")}</p>}
    </section>
  </AppShell>;
}
