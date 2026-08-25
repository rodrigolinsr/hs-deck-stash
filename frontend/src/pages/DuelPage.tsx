import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useParams } from "react-router-dom";
import { Ban, Check, CheckCircle2, Clipboard, Crown, Eye, LoaderCircle, LockKeyhole, MonitorPlay, RotateCcw, Send, ShieldCheck, Swords, Trophy, UserRound } from "lucide-react";
import { toast } from "sonner";
import AppShell from "@/components/AppShell";
import DuelDeckPanel from "@/components/duel/DuelDeckPanel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { ApiError } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import { parseDeckClipboard } from "@/lib/deckClipboard";
import { classTheme } from "@/lib/hsclasses";
import { useLocale } from "@/lib/locale";
import { duelClaim, duelDelete, duelGet, duelPost } from "@/lib/duelApi";
import type { DuelClaimed, DuelDeck, DuelInvite, DuelPlayer, DuelRole, DuelView } from "@/lib/types";

const phases = ["lineup_submission", "banning", "active"] as const;
const phaseNames = ["Lineups", "Bans", "Duel"];

function message(error: unknown) {
  if (error instanceof ApiError && typeof error.body === "object" && error.body && "detail" in error.body) return String((error.body as { detail: unknown }).detail);
  return "Something went wrong. Try again.";
}

export default function DuelPage() {
  const { duelId = "" } = useParams();
  const { user } = useCurrentUser();
  const { locale } = useLocale();
  const { t } = useTranslation();
  const location = useLocation();
  const queryClient = useQueryClient();
  const params = new URLSearchParams(location.hash.slice(1));
  const [token, setToken] = useState(params.get("token"));
  const invite = params.get("invite");
  const initialInvite = (location.state as { inviteToken?: string } | null)?.inviteToken ?? null;
  const [inviteToken, setInviteToken] = useState(initialInvite);
  const claimStarted = useRef(false);
  const [deckCode, setDeckCode] = useState("");
  const [selectedBans, setSelectedBans] = useState<string[]>([]);
  const [challengerDeck, setChallengerDeck] = useState("");
  const [challengedDeck, setChallengedDeck] = useState("");
  const [winner, setWinner] = useState<DuelRole | "">("");

  const duelQuery = useQuery({
    queryKey: ["duel", duelId, token],
    queryFn: async () => {
      const current = queryClient.getQueryData<DuelView>(["duel", duelId, token]);
      const suffix = current ? `?after_version=${current.version}` : "";
      return (await duelGet<DuelView>(`/${duelId}${suffix}`, token)) ?? current ?? null;
    },
    enabled: !invite || Boolean(token),
    refetchInterval: (query) => query.state.data?.phase === "completed" ? 10_000 : 2_000,
  });
  const duel = duelQuery.data;

  useEffect(() => {
    if (!invite || token || claimStarted.current) return;
    claimStarted.current = true;
    duelClaim<DuelClaimed>(`/${duelId}/claim`, invite).then((result) => {
      if (!result) return;
      setToken(result.token);
      window.history.replaceState({}, "", `${location.pathname}#token=${encodeURIComponent(result.token)}`);
      queryClient.setQueryData(["duel", duelId, result.token], result.duel);
      toast.success("Opponent link claimed. This is now your private player link.");
    }).catch((error) => toast.error(message(error)));
  }, [duelId, invite, location.pathname, queryClient, token]);

  const update = useMutation({
    mutationFn: async ({ path, body, method = "post" }: { path: string; body?: unknown; method?: "post" | "delete" }) =>
      method === "delete" ? duelDelete<DuelView>(path, token) : duelPost<DuelView>(path, body, token),
    onSuccess: (result) => { if (result) queryClient.setQueryData(["duel", duelId, token], result); },
    onError: (error) => { toast.error(message(error)); if (error instanceof ApiError && error.status === 409) duelQuery.refetch(); },
  });
  const rotateInvite = useMutation({
    mutationFn: () => duelPost<DuelInvite>(`/${duelId}/invite/rotate`, { expected_version: duel?.version }, token),
    onSuccess: (result) => { if (result) { setInviteToken(result.invite_token); duelQuery.refetch(); toast.success("A fresh opponent invite is ready."); } },
    onError: (error) => toast.error(message(error)),
  });

  const myRole: DuelRole | null = !duel || duel.viewer_role === "spectator" ? null : duel.viewer_role;
  const me = myRole && duel ? duel[myRole] : null;
  const phaseIndex = duel?.phase === "completed" ? 2 : Math.max(0, phases.indexOf(duel?.phase ?? "lineup_submission"));

  useEffect(() => {
    if (!duel) return;
    const eligible = (role: DuelRole) => (duel[role].decks ?? []).filter((deck) => {
      const bannedBy = duel[role === "challenger" ? "challenged" : "challenger"].banned_deck_ids ?? [];
      return !bannedBy.includes(deck.id) && !duel.winning_deck_ids[role].includes(deck.id);
    });
    if (!eligible("challenger").some((d) => d.id === challengerDeck)) setChallengerDeck(eligible("challenger")[0]?.id ?? "");
    if (!eligible("challenged").some((d) => d.id === challengedDeck)) setChallengedDeck(eligible("challenged")[0]?.id ?? "");
  }, [challengedDeck, challengerDeck, duel]);

  const inviteUrl = inviteToken ? `${window.location.origin}/duels/${duelId}#invite=${encodeURIComponent(inviteToken)}` : null;
  const spectatorUrl = `${window.location.origin}/duels/${duelId}`;
  const overlayUrl = `${window.location.origin}/duels/${duelId}/overlay?lang=${encodeURIComponent(locale)}`;
  const submit = (path: string, body: object = {}) => duel && update.mutate({ path: `/${duel.id}${path}`, body: { expected_version: duel.version, ...body } });
  const toggleBan = (id: string) => duel && setSelectedBans((current) => current.includes(id) ? current.filter((item) => item !== id) : current.length < duel.bans_per_player ? [...current, id] : current);

  if (!duel && (duelQuery.isLoading || invite)) return <AppShell user={user}><div className="flex min-h-[50vh] items-center justify-center gap-2 text-muted-foreground"><LoaderCircle className="size-5 animate-spin"/>Opening the duel…</div></AppShell>;
  if (!duel) return <AppShell user={user}><div className="rounded-3xl border bg-card p-10 text-center"><Swords className="mx-auto size-9 text-muted-foreground"/><h1 className="mt-3 font-heading text-2xl font-semibold">Duel unavailable</h1><p className="mt-2 text-muted-foreground">This link may be invalid or the duel could not be loaded.</p><Button render={<Link to="/duels" />} className="mt-5">Browse duels</Button></div></AppShell>;

  const playerPanels = (["challenger", "challenged"] as DuelRole[]).map((role) => {
    const player = duel[role];
    const banOwner = duel[role === "challenger" ? "challenged" : "challenger"];
    return <PlayerLineup key={role} role={role} player={player} duel={duel} me={myRole} selectedBans={selectedBans} toggleBan={toggleBan} remove={(deckId) => update.mutate({ path: `/${duel.id}/decks/${deckId}?expected_version=${duel.version}`, method: "delete" })} bannedIds={banOwner.banned_deck_ids ?? []} pending={update.isPending} onReady={() => submit("/ready")} onReopenLineup={() => submit("/lineup/reopen")} onSubmitBans={() => submit("/bans", { deck_ids: selectedBans })} onReopenBans={() => submit("/bans/reopen")} />;
  });

  return <AppShell user={user}>
    <header className="rounded-3xl border bg-card p-5 shadow-sm sm:p-7">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-800 dark:text-amber-300">BO{duel.best_of} Conquest</span><span className="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">{duel.format}</span><span className="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">{duel.bans_per_player} {duel.bans_per_player === 1 ? "ban" : "bans"}</span>{myRole ? <span className="flex items-center gap-1 rounded-full bg-blue-500/15 px-2.5 py-1 text-xs text-blue-700 dark:text-blue-300"><ShieldCheck className="size-3"/>Playing as {duel[myRole].name}</span> : <span className="flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground"><Eye className="size-3"/>Spectating</span>}</div><h1 className="mt-4 font-heading text-3xl font-semibold"><span>{duel.challenger.name}</span><span className="mx-3 text-muted-foreground">vs</span><span>{duel.challenged.name}</span></h1></div>
        <div className="flex items-center justify-center gap-5 rounded-2xl bg-muted px-7 py-4"><div className="text-center"><p className="text-xs text-muted-foreground">{duel.challenger.name}</p><p className="font-heading text-4xl font-bold">{duel.score.challenger}</p></div><Swords className="size-6 text-amber-600"/><div className="text-center"><p className="text-xs text-muted-foreground">{duel.challenged.name}</p><p className="font-heading text-4xl font-bold">{duel.score.challenged}</p></div></div>
      </div>
      <div className="mt-6 grid grid-cols-3 gap-2" aria-label="Duel progress">{phaseNames.map((name, index) => <div key={name} className={`rounded-xl border p-3 text-center text-sm font-medium ${index <= phaseIndex ? "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300" : "text-muted-foreground"}`}>{index < phaseIndex ? <Check className="mr-1 inline size-4"/> : null}{name}</div>)}</div>
      <div className="mt-4 flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={() => { copyText(spectatorUrl); toast.success("Spectator link copied"); }}><Clipboard className="mr-1.5 size-4"/>Copy spectator link</Button><Button variant="outline" size="sm" title="Add this URL as an OBS Browser Source at 960 × 180" onClick={() => { copyText(overlayUrl); toast.success(t("overlay.urlCopied")); }}><MonitorPlay className="mr-1.5 size-4"/>{t("overlay.copyUrl")}</Button>{myRole === "challenger" && !duel.challenged.claimed ? <>{inviteUrl ? <Button variant="outline" size="sm" onClick={() => { copyText(inviteUrl); toast.success("Opponent invite copied"); }}><Send className="mr-1.5 size-4"/>Copy opponent invite</Button> : null}<Button variant="ghost" size="sm" disabled={rotateInvite.isPending} onClick={() => rotateInvite.mutate()}><RotateCcw className="mr-1.5 size-4"/>{inviteUrl ? "Replace invite" : "Generate opponent invite"}</Button></> : null}</div>
      <p className="mt-2 text-xs text-muted-foreground">{t("overlay.setupHint")}</p>
    </header>

    <div className="sr-only" aria-live="polite">Duel phase: {phaseNames[phaseIndex]}</div>
    {duel.phase === "lineup_submission" ? <section className="mt-6 rounded-2xl border border-blue-500/20 bg-blue-500/10 p-4 text-sm"><div className="flex gap-3"><LockKeyhole className="mt-0.5 size-5 shrink-0 text-blue-600"/><div><p className="font-medium">Lineups stay hidden until both players are ready.</p><p className="mt-1 text-muted-foreground">Each player needs exactly {duel.required_decks} unique-class decks. Ready players can still unlock their lineup until the other player is ready.</p></div></div></section> : null}
    {duel.phase === "banning" ? <section className="mt-6 rounded-2xl border border-red-500/20 bg-red-500/10 p-4 text-sm"><div className="flex gap-3"><Ban className="mt-0.5 size-5 shrink-0 text-red-600"/><div><p className="font-medium">Choose {duel.bans_per_player} opponent {duel.bans_per_player === 1 ? "deck" : "decks"}.</p><p className="mt-1 text-muted-foreground">Your selection remains secret until both players submit.</p></div></div></section> : null}
    {duel.phase === "completed" ? <section className="duel-winner-banner relative mt-6 overflow-hidden rounded-2xl border border-amber-500/35 bg-gradient-to-br from-amber-500/15 via-card to-emerald-500/10 p-6 text-center"><Trophy className="relative mx-auto size-9 text-amber-600"/><h2 className="relative mt-2 font-heading text-2xl font-semibold">{duel.score.challenger > duel.score.challenged ? duel.challenger.name : duel.challenged.name} wins the duel!</h2></section> : null}

    {(duel.phase === "active" || duel.phase === "completed") ? myRole ? <section className="mt-6 grid gap-6 xl:grid-cols-2"><MatchControl duel={duel} challengerDeck={challengerDeck} challengedDeck={challengedDeck} winner={winner} setChallengerDeck={setChallengerDeck} setChallengedDeck={setChallengedDeck} setWinner={setWinner} submit={submit} pending={update.isPending}/><MatchResults duel={duel}/></section> : <div className="mx-auto mt-6 w-full max-w-3xl"><MatchResults duel={duel}/></div> : null}

    {myRole && me && duel.phase === "lineup_submission" ? <section className="mt-6 rounded-2xl border bg-card p-5"><div><h2 className="font-heading text-xl font-semibold">Build your lineup</h2><p className="mt-1 text-sm text-muted-foreground">{me.deck_count} of {duel.required_decks} decks added. Lock your lineup directly below your deck.</p></div>{!me.ready ? <form className="mt-4 flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); const parsed = parseDeckClipboard(deckCode); const code = parsed?.code ?? deckCode.trim(); if (!code) return; submit("/decks", { code }); setDeckCode(""); }}><Input value={deckCode} onChange={(e) => setDeckCode(e.target.value)} onPaste={(event) => { const parsed = parseDeckClipboard(event.clipboardData.getData("text")); if (!parsed) return; event.preventDefault(); setDeckCode(parsed.code); toast.success(parsed.name ? `Extracted ${parsed.name}` : "Deck code extracted"); }} placeholder="Paste a deck code or full Hearthstone/HSReplay export" aria-label="Hearthstone deck code"/><Button type="submit" disabled={update.isPending || me.deck_count >= duel.required_decks}>Add deck</Button></form> : <p className="mt-4 rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">Your lineup is ready. You can still make changes below until the other player locks theirs.</p>}</section> : null}

    <section className="mt-6 grid gap-6 xl:grid-cols-2">{playerPanels}</section>
  </AppShell>;
}

function PlayerLineup({ role, player, duel, me, selectedBans, toggleBan, remove, bannedIds, pending, onReady, onReopenLineup, onSubmitBans, onReopenBans }: { role: DuelRole; player: DuelPlayer; duel: DuelView; me: DuelRole | null; selectedBans: string[]; toggleBan: (id: string) => void; remove: (id: string) => void; bannedIds: string[]; pending: boolean; onReady: () => void; onReopenLineup: () => void; onSubmitBans: () => void; onReopenBans: () => void }) {
  const isMine = me === role;
  const canSelect = duel.phase === "banning" && me !== null && !isMine && !duel[me].ban_submitted;
  return <div><div className="mb-3 flex items-center justify-between gap-2"><div className="flex items-center gap-2"><UserRound className="size-5 text-muted-foreground"/><h2 className="font-heading text-xl font-semibold">{player.name}</h2>{isMine ? <span className="text-xs text-muted-foreground">You</span> : null}</div><span className={`rounded-full px-2.5 py-1 text-xs ${player.ready ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground"}`}>{player.ready ? "Ready" : `${player.deck_count}/${duel.required_decks} decks`}</span></div>
    {player.decks ? <LineupDeckTabs role={role} decks={player.decks} duel={duel} isMine={isMine} selectedBans={selectedBans} bannedIds={bannedIds} canSelect={canSelect} showBanActions={duel.phase === "banning" && me !== null && !isMine} banSubmitted={me ? duel[me].ban_submitted : false} remove={remove} toggleBan={toggleBan} pending={pending} onSubmitBans={onSubmitBans} onReopenBans={onReopenBans} /> : <div className="flex min-h-40 items-center justify-center rounded-2xl border border-dashed bg-card p-6 text-center text-sm text-muted-foreground"><div><LockKeyhole className="mx-auto mb-2 size-6"/>{player.ready ? "Lineup locked and ready" : `${player.name} is building a hidden lineup`}</div></div>}
    {isMine && duel.phase === "lineup_submission" ? <div className={`mt-3 rounded-2xl border p-4 ${player.ready ? "border-emerald-500/25 bg-emerald-500/10" : "border-amber-500/30 bg-amber-500/10"}`}><p className="font-medium">{player.ready ? "Your lineup is locked" : player.deck_count === duel.required_decks ? "Your lineup is complete" : `Add ${duel.required_decks - player.deck_count} more ${duel.required_decks - player.deck_count === 1 ? "deck" : "decks"} to continue`}</p><p className="mt-1 text-sm text-muted-foreground">{player.ready ? "Waiting for the other player. You can still make changes until they are ready too." : player.deck_count === duel.required_decks ? "Lock it in when you are happy with the classes and lists." : "Each deck must use a different class."}</p>{player.ready ? <Button variant="outline" className="mt-3 w-full" onClick={onReopenLineup} disabled={pending}>Change decks</Button> : <Button className="mt-3 w-full bg-amber-600 text-white hover:bg-amber-500 dark:text-black" size="lg" onClick={onReady} disabled={player.deck_count !== duel.required_decks || pending}><CheckCircle2 className="mr-2 size-4"/>I'm ready</Button>}</div> : null}
  </div>;
}

function LineupDeckTabs({ role, decks, duel, isMine, selectedBans, bannedIds, canSelect, showBanActions, banSubmitted, remove, toggleBan, pending, onSubmitBans, onReopenBans }: { role: DuelRole; decks: DuelDeck[]; duel: DuelView; isMine: boolean; selectedBans: string[]; bannedIds: string[]; canSelect: boolean; showBanActions: boolean; banSubmitted: boolean; remove: (deckId: string) => void; toggleBan: (deckId: string) => void; pending: boolean; onSubmitBans: () => void; onReopenBans: () => void }) {
  const [activeDeckId, setActiveDeckId] = useState(decks[0]?.id ?? "");
  const previousDeckIds = useRef(decks.map((deck) => deck.id));
  useEffect(() => {
    const addedDeck = decks.find((deck) => !previousDeckIds.current.includes(deck.id));
    if (addedDeck) setActiveDeckId(addedDeck.id);
    else if (!decks.some((deck) => deck.id === activeDeckId)) setActiveDeckId(decks[0]?.id ?? "");
    previousDeckIds.current = decks.map((deck) => deck.id);
  }, [activeDeckId, decks]);

  if (!decks.length) return null;
  const activeDeck = decks.find((deck) => deck.id === activeDeckId) ?? decks[0];
  const activeSelectedForBan = selectedBans.includes(activeDeck.id);
  const canToggleActiveBan = activeSelectedForBan || selectedBans.length < duel.bans_per_player;
  const panelId = `${role}-deck-${activeDeck.id}`;

  return <div className="space-y-3">
    <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={`${role === "challenger" ? "Challenger" : "Challenged"} decks`}>
      {decks.map((deck, index) => {
        const active = deck.id === activeDeck.id;
        const theme = classTheme(deck.hero_class);
        const banned = bannedIds.includes(deck.id);
        const retired = duel.winning_deck_ids[role].includes(deck.id);
        const selected = selectedBans.includes(deck.id);
        return <button key={deck.id} id={`${role}-tab-${deck.id}`} type="button" role="tab" aria-selected={active} aria-controls={`${role}-deck-${deck.id}`} aria-label={`${deck.hero_class_name}${banned ? ", banned" : retired ? ", won and retired" : selected ? ", selected to ban" : ""}`} onClick={() => setActiveDeckId(deck.id)} className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${active ? "text-foreground shadow-sm" : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"} ${banned ? "opacity-45" : ""} ${selected ? "border-red-500 bg-red-500/10 text-red-700 dark:text-red-300" : ""}`} style={active ? { borderColor: selected ? undefined : `${theme.color}88`, background: selected ? undefined : theme.bg, color: "white" } : undefined}>
          {theme.icon ? <img src={theme.icon} alt="" className="size-4" /> : null}<span className={banned ? "line-through" : ""}>{deck.hero_class_name}</span>{banned ? <Ban className="size-3 text-red-500" /> : retired ? <Crown className="size-3 text-amber-500" /> : null}<span className="text-[10px] opacity-70">{index + 1}</span>
        </button>;
      })}
    </div>
    <div id={panelId} role="tabpanel" aria-labelledby={`${role}-tab-${activeDeck.id}`}>
      <DuelDeckPanel deck={activeDeck} banned={bannedIds.includes(activeDeck.id)} retired={duel.winning_deck_ids[role].includes(activeDeck.id)} removable={isMine && duel.phase === "lineup_submission" && !duel[role].ready} selected={activeSelectedForBan} onRemove={() => remove(activeDeck.id)} publicUrl={duel.phase !== "lineup_submission" ? `/duels/${duel.id}/decks/${activeDeck.id}` : undefined} />
    </div>
    {showBanActions ? <div className="rounded-2xl border border-red-500/25 bg-card p-4 shadow-sm"><div className="flex items-start gap-3"><span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-red-500/12 text-red-600 dark:text-red-400"><Ban className="size-4"/></span><div className="min-w-0 flex-1"><p className="font-medium">{banSubmitted ? "Your bans are submitted" : `Ban ${activeDeck.hero_class_name}`}</p><p className="mt-1 text-sm text-muted-foreground">{banSubmitted ? "Waiting for the other player. Your choices remain hidden until both submit." : `${selectedBans.length} of ${duel.bans_per_player} selected. Choose opponent decks, then confirm them.`}</p>{banSubmitted ? <Button variant="outline" className="mt-3 w-full" onClick={onReopenBans} disabled={pending}>Change bans</Button> : <><Button variant={activeSelectedForBan ? "outline" : "destructive"} className="mt-3 w-full" onClick={() => toggleBan(activeDeck.id)} disabled={!canSelect || pending || !canToggleActiveBan}>{activeSelectedForBan ? <><Check className="mr-2 size-4"/>Selected to ban — remove</> : canToggleActiveBan ? <><Ban className="mr-2 size-4"/>Ban {activeDeck.hero_class_name}</> : <>Ban limit reached</>}</Button><Button className="mt-2 w-full" disabled={selectedBans.length !== duel.bans_per_player || pending} onClick={onSubmitBans}>Confirm bans ({selectedBans.length}/{duel.bans_per_player})</Button></>}</div></div></div> : null}
  </div>;
}

function MatchControl({ duel, challengerDeck, challengedDeck, winner, setChallengerDeck, setChallengedDeck, setWinner, submit, pending }: { duel: DuelView; challengerDeck: string; challengedDeck: string; winner: DuelRole | ""; setChallengerDeck: (v: string) => void; setChallengedDeck: (v: string) => void; setWinner: (v: DuelRole | "") => void; submit: (path: string, body?: object) => void; pending: boolean }) {
  const options = (role: DuelRole) => (duel[role].decks ?? []).filter((deck) => {
    const banned = duel[role === "challenger" ? "challenged" : "challenger"].banned_deck_ids ?? [];
    return !banned.includes(deck.id) && !duel.winning_deck_ids[role].includes(deck.id);
  });
  return <section>
    <div className="rounded-2xl border bg-card p-5"><h2 className="font-heading text-xl font-semibold">Record a game</h2><p className="mt-1 text-sm text-muted-foreground">Either player can record the result. Winning decks retire.</p><div className="mt-4 grid gap-3"><label className="grid gap-1 text-sm font-medium">{duel.challenger.name}'s deck<select disabled={duel.phase === "completed"} value={challengerDeck} onChange={(e) => setChallengerDeck(e.target.value)} className="h-9 rounded-md border bg-background px-2"><option value="">Choose deck</option>{options("challenger").map((d) => <option key={d.id} value={d.id}>{d.hero_class_name}</option>)}</select></label><label className="grid gap-1 text-sm font-medium">{duel.challenged.name}'s deck<select disabled={duel.phase === "completed"} value={challengedDeck} onChange={(e) => setChallengedDeck(e.target.value)} className="h-9 rounded-md border bg-background px-2"><option value="">Choose deck</option>{options("challenged").map((d) => <option key={d.id} value={d.id}>{d.hero_class_name}</option>)}</select></label><label className="grid gap-1 text-sm font-medium">Winner<select disabled={duel.phase === "completed"} value={winner} onChange={(e) => setWinner(e.target.value as DuelRole | "")} className="h-9 rounded-md border bg-background px-2"><option value="">Choose winner</option><option value="challenger">{duel.challenger.name}</option><option value="challenged">{duel.challenged.name}</option></select></label></div><Button className="mt-4 w-full" disabled={duel.phase === "completed" || !challengerDeck || !challengedDeck || !winner || pending} onClick={() => submit("/games", { winner_role: winner, challenger_deck_id: challengerDeck, challenged_deck_id: challengedDeck })}><Trophy className="mr-2 size-4"/>Record result</Button>{duel.games.length ? <Button variant="ghost" className="mt-2 w-full" disabled={pending} onClick={() => submit("/games/undo")}><RotateCcw className="mr-2 size-4"/>Undo latest result</Button> : null}</div>
  </section>;
}

function MatchResults({ duel }: { duel: DuelView }) {
  return <section className="rounded-2xl border bg-card p-4 sm:p-5">
    <div className="flex items-center justify-between gap-4"><div><h2 className="font-heading text-lg font-semibold">Match results</h2><p className="mt-0.5 text-sm text-muted-foreground">Game-by-game recap</p></div><div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 rounded-xl bg-muted px-3 py-2 text-center text-sm"><span className="truncate font-medium">{duel.challenger.name}</span><span className="font-heading text-lg font-bold tabular-nums">{duel.score.challenger}–{duel.score.challenged}</span><span className="truncate font-medium">{duel.challenged.name}</span></div></div>
    {duel.games.length ? <ol className="mt-4 divide-y rounded-xl border bg-muted/35">{duel.games.map((game, index) => {
      const winner = duel[game.winner_role];
      return <li key={game.id} className="grid gap-3 p-3 sm:grid-cols-[3.5rem_minmax(0,1fr)_auto] sm:items-center"><span className="font-mono text-xs font-bold text-muted-foreground">GAME {index + 1}</span><div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2"><ResultPlayer duel={duel} role="challenger" deckId={game.challenger_deck_id} winner={game.winner_role === "challenger"}/><span className="text-xs font-bold text-muted-foreground">VS</span><ResultPlayer duel={duel} role="challenged" deckId={game.challenged_deck_id} winner={game.winner_role === "challenged"} align="right"/></div><span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300"><Crown className="size-3.5"/>{winner.name}</span></li>;
    })}</ol> : <div className="mt-4 rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">No games recorded yet.</div>}
  </section>;
}

function ResultPlayer({ duel, role, deckId, winner, align = "left" }: { duel: DuelView; role: DuelRole; deckId: string; winner: boolean; align?: "left" | "right" }) {
  const deck = duel[role].decks?.find((item) => item.id === deckId);
  const theme = classTheme(deck?.hero_class ?? "");
  const textAlign = align === "right" ? "text-right" : "text-left";
  return <div className={`min-w-0 ${textAlign}`}><div className={`inline-flex max-w-full items-center gap-1.5 text-xs font-semibold ${winner ? "" : "opacity-70"}`} style={{ color: theme.color }}><span className="flex size-5 shrink-0 items-center justify-center rounded-md" style={{ background: theme.bg }}>{theme.icon ? <img src={theme.icon} alt="" className="size-3.5" /> : null}</span><span className="truncate">{deck?.hero_class_name ?? "Unknown deck"}</span></div><p className={`truncate text-sm ${winner ? "font-semibold" : "text-muted-foreground"}`}>{duel[role].name}</p></div>;
}
