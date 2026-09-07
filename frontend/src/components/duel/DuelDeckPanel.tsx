import { Ban, Check, Copy, Crown, ExternalLink, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { copyText } from "@/lib/clipboard";
import { formatDeckClipboard } from "@/lib/deckClipboard";
import { classTheme, RARITY_COLORS } from "@/lib/hsclasses";
import type { DeckCard, DuelDeck } from "@/lib/types";
import { useTranslation } from "react-i18next";

interface Props {
  deck: DuelDeck;
  banned?: boolean;
  retired?: boolean;
  removable?: boolean;
  selectable?: boolean;
  selected?: boolean;
  onRemove?: () => void;
  onSelect?: () => void;
  publicUrl?: string;
}

function DuelCardRow({ card }: { card: DeckCard }) {
  const rarityColor = RARITY_COLORS[card.rarity] ?? RARITY_COLORS.FREE;

  return (
    <Popover>
      <PopoverTrigger
        className="relative flex min-w-0 items-center bg-card text-left text-sm transition-colors hover:bg-muted/50"
        openOnHover
        delay={100}
        closeDelay={0}
        onClick={(event) => event.preventDefault()}
      >
        <span className="flex size-8 shrink-0 items-center justify-center font-mono text-xs font-bold text-white shadow-inner" style={{ backgroundColor: rarityColor }} title={card.rarity}>{card.cost}</span>
        <span className="min-w-0 flex-1 truncate px-2 font-medium">{card.name}</span>
        <span className="pr-3 font-mono text-xs font-semibold text-muted-foreground">{card.rarity === "LEGENDARY" ? "★" : `${card.count}×`}</span>
      </PopoverTrigger>
      <PopoverContent className="w-[320px] border-border bg-popover p-3 shadow-xl" side="right">
        {card.render_url ? <img src={card.render_url} alt={card.name} className="mx-auto w-full max-w-[280px]" /> : <p className="text-sm text-muted-foreground">No art available for this card.</p>}
        <p className="mt-2 text-center font-mono text-xs text-muted-foreground">{card.rarity} · {card.type}</p>
      </PopoverContent>
    </Popover>
  );
}

export default function DuelDeckPanel({ deck, banned, retired, removable, selectable, selected, onRemove, onSelect, publicUrl }: Props) {
  const theme = classTheme(deck.hero_class);
  const { t } = useTranslation();
  return <article className={`overflow-hidden rounded-2xl border bg-card shadow-sm ${selected ? "border-red-500 ring-2 ring-red-500/20" : ""} ${banned ? "opacity-65" : ""}`} style={selected ? undefined : { borderColor: `${theme.color}55` }}>
    <div className="relative flex h-14 items-center gap-3 overflow-hidden border-b px-3" style={{ borderColor: `${theme.color}55`, background: theme.bg }}>
      {theme.image ? <img src={theme.image} alt="" className="absolute inset-0 size-full object-cover object-[center_45%] opacity-55" /> : null}
      <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/55 to-black/70" />
      <div className="absolute inset-x-0 bottom-0 h-1" style={{ background: theme.color }} />
      <div className="relative flex size-10 shrink-0 items-center justify-center rounded-xl bg-black/25">
        {theme.icon ? <img src={theme.icon} alt="" className="size-8" /> : <span className="font-heading text-lg font-semibold text-white">{deck.hero_class_name.slice(0, 1)}</span>}
      </div>
      <div className="relative min-w-0 flex-1 text-white"><h3 className="truncate font-heading text-lg font-semibold leading-tight">{deck.hero_class_name}</h3><p className="font-mono text-xs text-white/70">{t("deck.cards", { count: deck.card_count })} · {deck.format}</p></div>
      <div className="relative flex items-center gap-1.5">
        {banned ? <span className="flex items-center gap-1 rounded-full bg-red-950/70 px-2 py-1 text-xs font-medium text-red-100"><Ban className="size-3"/>{t("deck.banned")}</span> : null}
        {retired ? <span className="flex items-center gap-1 rounded-full bg-emerald-950/70 px-2 py-1 text-xs font-medium text-emerald-100"><Crown className="size-3"/>{t("deck.won")}</span> : null}
        {publicUrl ? <a href={publicUrl} target="_blank" rel="noreferrer" className="inline-flex size-7 items-center justify-center rounded-md text-white/80 transition-colors hover:bg-white/10 hover:text-white" aria-label={t("deck.openDeckPage")}><ExternalLink className="size-4"/></a> : null}
        {removable ? <Button variant="ghost" size="icon-sm" aria-label={`Remove ${deck.hero_class_name} deck`} onClick={onRemove} className="text-white/80 hover:bg-white/10 hover:text-white"><Trash2 className="size-4"/></Button> : null}
        {selectable ? <Button type="button" variant={selected ? "destructive" : "outline"} size="sm" aria-pressed={selected} onClick={onSelect} className="border-white/25 bg-black/15 text-white hover:bg-black/30 hover:text-white">{selected ? <><Check className="mr-1 size-4"/>Selected</> : <><Ban className="mr-1 size-4"/>Ban</>}</Button> : null}
      </div>
    </div>
    <details className="group" open>
      <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground">{t("deck.fullDeckList")} <span className="group-open:hidden">({t("deck.cards", { count: deck.cards.length })})</span></summary>
      <div className="grid gap-px border-t bg-border sm:grid-cols-2">
        {deck.cards.map((card) => <DuelCardRow key={card.dbf_id} card={card} />)}
      </div>
    </details>
    <footer className="flex flex-col gap-2 border-t p-2.5 sm:flex-row">
      <Button variant="outline" size="sm" className="flex-1" onClick={async () => { const copied = await copyText(formatDeckClipboard({ name: `${deck.hero_class_name} deck`, code: deck.code, heroClassName: deck.hero_class_name, format: deck.format, cards: deck.cards })); toast[copied ? "success" : "error"](copied ? t("deck.codeCopied") : t("deck.copyFailed")); }}><Copy className="mr-1.5 size-3.5"/>{t("deck.copyCode")}</Button>
      {publicUrl ? <Button variant="outline" size="sm" className="flex-1" render={<a href={publicUrl} target="_blank" rel="noreferrer"/>}><ExternalLink className="mr-1.5 size-3.5"/>{t("deck.openDeckPage")}</Button> : null}
    </footer>
  </article>;
}
