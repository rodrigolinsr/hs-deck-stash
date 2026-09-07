import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LibraryBig, Plus, Search, Sparkles } from "lucide-react";
import { toast } from "sonner";
import AppShell from "@/components/AppShell";
import ClassFilterBar from "@/components/deck/ClassFilterBar";
import DeckCard from "@/components/deck/DeckCard";
import DeckImportDialog from "@/components/deck/DeckImportDialog";
import DeleteDeckDialog from "@/components/deck/DeleteDeckDialog";
import FoldersPanel, { type FolderFilter } from "@/components/deck/FoldersPanel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiDelete, apiGet, apiPost } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import { formatDeckClipboard } from "@/lib/deckClipboard";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import type { DeckDetail, DeckSummary, DeleteResult, Folder, HsReplayStatsResponse } from "@/lib/types";
import { useTranslation } from "react-i18next";

export default function Decks() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user, isLoading: userLoading } = useCurrentUser();
  const { t } = useTranslation();
  const [importOpen, setImportOpen] = useState(false);
  const [activeClass, setActiveClass] = useState("ALL");
  const [activeFolder, setActiveFolder] = useState<FolderFilter>("all");
  const [search, setSearch] = useState("");
  const [editingDeck, setEditingDeck] = useState<DeckSummary | null>(null);
  const [deletingDeck, setDeletingDeck] = useState<DeckSummary | null>(null);

  useEffect(() => {
    if (!userLoading && !user) navigate("/login", { replace: true });
  }, [user, userLoading, navigate]);

  const decksQuery = useQuery<DeckSummary[]>({
    queryKey: ["decks"],
    queryFn: () => apiGet<DeckSummary[]>("/decks"),
    enabled: Boolean(user),
    retry: false,
  });
  const foldersQuery = useQuery<Folder[]>({
    queryKey: ["folders"],
    queryFn: () => apiGet<Folder[]>("/folders"),
    enabled: Boolean(user),
    retry: false,
  });
  const hsReplayQuery = useQuery<HsReplayStatsResponse>({
    queryKey: ["hsreplay-stats"],
    queryFn: () => apiGet<HsReplayStatsResponse>("/decks/hsreplay-stats"),
    enabled: Boolean(user && decksQuery.data),
    retry: false,
    staleTime: 10 * 60 * 1000,
  });

  const remove = useMutation({
    mutationFn: (deck: DeckSummary) => apiDelete<DeleteResult>(`/decks/${deck.id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["decks"] });
      setDeletingDeck(null);
      toast.success(t("library.deckDeleted"));
    },
    onError: () => toast.error(t("library.deleteFailed")),
  });
  const publish = useMutation({
    mutationFn: (deck: DeckSummary) => apiPost<DeckSummary>(`/decks/${deck.id}/publish`),
    onSuccess: async (saved) => {
      qc.invalidateQueries({ queryKey: ["decks"] });
      qc.invalidateQueries({ queryKey: ["deck", saved.id] });
      const ok = await copyText(`${window.location.origin}/public/decks/${saved.id}`);
      toast.success(ok ? t("library.publishedAndCopied") : t("library.published"));
    },
    onError: () => toast.error(t("library.publishFailed")),
  });

  const decks = decksQuery.data ?? [];
  const hsReplayStats = useMemo(() => new Map((hsReplayQuery.data?.stats ?? []).map((stat) => [stat.deck_id, stat])), [hsReplayQuery.data]);
  const folderNames = useMemo(() => new Map((foldersQuery.data ?? []).map((folder) => [folder.id, folder.name])), [foldersQuery.data]);
  const folderDecks = useMemo(() => decks.filter((deck) => (
    activeFolder === "all" || (activeFolder === "unfiled" ? !deck.folder_id : deck.folder_id === activeFolder)
  )), [decks, activeFolder]);
  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const deck of folderDecks) map[deck.hero_class] = (map[deck.hero_class] ?? 0) + 1;
    return map;
  }, [folderDecks]);

  const visible = folderDecks.filter((deck) => {
    const matchesClass = activeClass === "ALL" || deck.hero_class === activeClass;
    const needle = search.trim().toLowerCase();
    const matchesSearch =
      !needle ||
      deck.name.toLowerCase().includes(needle) ||
      deck.hero_class_name.toLowerCase().includes(needle) ||
      deck.tags.some((t) => t.toLowerCase().includes(needle)) ||
      deck.notes.toLowerCase().includes(needle);
    return matchesClass && matchesSearch;
  });

  function handleFolderChange(folder: FolderFilter) {
    setActiveFolder(folder);
    setActiveClass("ALL");
  }

  async function handleCopy(deck: DeckSummary) {
    try {
      const detail = await apiGet<DeckDetail>(`/decks/${deck.id}`);
      const ok = await copyText(formatDeckClipboard({
        name: detail.name, code: detail.code, heroClassName: detail.hero_class_name,
        format: detail.format, cards: detail.cards,
      }));
      if (ok) toast.success(t("library.copiedToHearthstone", { name: deck.name }));
      else toast.error(t("library.copyFailed"));
    } catch {
      toast.error(t("library.copyFailed"));
    }
  }

  return (
    <AppShell user={user}>
      <section className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-center gap-4"><span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400"><LibraryBig className="size-5" /></span><div><p className="font-heading text-2xl font-semibold">{t("library.title")}</p><p className="mt-0.5 text-sm text-muted-foreground">{t("library.summary", { count: decks.length })}</p></div></div>
        <Button onClick={() => setImportOpen(true)} className="bg-amber-600 text-white hover:bg-amber-500 dark:text-black" data-testid="import-deck-button"><Plus className="mr-1.5 size-4" />{t("library.importDeck")}</Button>
      </section>

      <div className="mt-8 grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <FoldersPanel folders={foldersQuery.data ?? []} decks={decks} activeFolder={activeFolder} onChange={handleFolderChange} />
        <div>
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <ClassFilterBar counts={counts} active={activeClass} onChange={setActiveClass} />
            <div className="relative lg:w-72">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("library.search")}
                className="pl-9"
                data-testid="deck-search-input"
              />
            </div>
          </div>

          <div className="mt-8">
            {decksQuery.isError ? (
          <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
            {t("library.unavailable")}
          </p>
        ) : visible.length === 0 ? (
          <div
            className="rounded-2xl border border-dashed border-border bg-card/70 p-14 text-center"
            data-testid="decks-empty-state"
          >
            <Sparkles className="mx-auto size-8 text-amber-500/70" />
            <p className="mt-4 font-heading text-xl">
              {decks.length === 0 ? t("library.empty") : t("library.noMatches")}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              {decks.length === 0
                ? t("library.emptyDescription")
                : t("library.noMatchesDescription")}
            </p>
          </div>
            ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3" data-testid="deck-grid">
            {visible.map((deck) => (
              <DeckCard
                key={deck.id}
                deck={deck}
                folderName={deck.folder_id ? folderNames.get(deck.folder_id) : undefined}
                stat={hsReplayStats.get(deck.id)}
                statsLoading={hsReplayQuery.isLoading}
                sharePending={publish.isPending && publish.variables?.id === deck.id}
                onCopy={handleCopy}
                onShare={(deckToShare) => {
                  if (deckToShare.is_public) {
                    copyText(`${window.location.origin}/public/decks/${deckToShare.id}`).then((ok) => toast[ok ? "success" : "error"](ok ? t("library.publicLinkCopied") : t("library.publicLinkCopyFailed")));
                  } else {
                    publish.mutate(deckToShare);
                  }
                }}
                onEdit={(d) => { setEditingDeck(d); setImportOpen(true); }}
                onDelete={setDeletingDeck}
              />
            ))}
          </div>
            )}
          </div>
        </div>
      </div>

      <DeckImportDialog open={importOpen} onOpenChange={(isOpen) => { setImportOpen(isOpen); if (!isOpen) setEditingDeck(null); }} deck={editingDeck} folders={foldersQuery.data ?? []} initialFolderId={activeFolder !== "all" && activeFolder !== "unfiled" ? activeFolder : null} />
      <DeleteDeckDialog open={Boolean(deletingDeck)} deckName={deletingDeck?.name} isDeleting={remove.isPending} onOpenChange={(isOpen) => { if (!isOpen) setDeletingDeck(null); }} onConfirm={() => { if (deletingDeck) remove.mutate(deletingDeck); }} />
    </AppShell>
  );
}
