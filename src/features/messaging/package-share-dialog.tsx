import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check, MapPin, MessageCircle, Package, Search, Send } from "lucide-react";
import { rpc } from "@/lib/supabase";
import { catalogQuery } from "@/lib/queries";
import { searchSchema } from "@/lib/validation";
import { buddyPackagesQuery } from "@/features/packages/queries";
import { useMoney } from "@/features/currency/currency-provider";
import { Media } from "@/features/catalog/media";
import type { Experience } from "@/features/catalog/types";
import type { Conversation } from "./types";
import { sendChatMessage } from "./attachments";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Loading, NoResults, Problem } from "@/components/custom-ui/feedback";
import { cn } from "@/lib/utils";

export type PickedPackage = {
  id: string;
  title: string;
  destination?: string;
};

export function PackagePickerDialog({
  open,
  onOpenChange,
  buddy,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  buddy: boolean;
  onSelect: (pkg: PickedPackage) => void;
}) {
  const money = useMoney();
  const [tab, setTab] = useState<"mine" | "all">(buddy ? "mine" : "all");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [query]);

  const ownPackages = useQuery({
    ...buddyPackagesQuery(),
    enabled: open && buddy && tab === "mine",
  });
  const catalog = useQuery({
    ...catalogQuery(searchSchema.parse({ q: debounced, page: 1 })),
    enabled: open && (!buddy || tab === "all"),
  });

  const publishedOwn =
    ownPackages.data?.filter(
      (pkg) =>
        pkg.input.published &&
        (!debounced ||
          `${pkg.input.title} ${pkg.input.destination}`
            .toLocaleLowerCase()
            .includes(debounced.toLocaleLowerCase())),
    ) ?? [];
  const catalogItems = catalog.data?.items ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Share an experience</DialogTitle>
          <DialogDescription>
            Choose a published experience to send as a rich card in this chat.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          {buddy && (
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={tab === "mine" ? "default" : "outline"}
                onClick={() => setTab("mine")}
              >
                My packages
              </Button>
              <Button
                type="button"
                size="sm"
                variant={tab === "all" ? "default" : "outline"}
                onClick={() => setTab("all")}
              >
                All experiences
              </Button>
            </div>
          )}
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search by title or destination"
              aria-label="Search experiences"
              className="pl-9"
              maxLength={120}
            />
          </div>
          <div className="flex max-h-80 flex-col gap-2 overflow-y-auto pr-1">
            {buddy && tab === "mine" ? (
              ownPackages.isPending ? (
                <Loading />
              ) : ownPackages.error ? (
                <Problem error={ownPackages.error} />
              ) : !publishedOwn.length ? (
                <NoResults
                  title="No matching published packages"
                  description="Try searching all experiences or publish a package first."
                />
              ) : (
                publishedOwn.map((pkg) => (
                  <button
                    key={pkg.id}
                    type="button"
                    onClick={() => {
                      onSelect({
                        id: pkg.id,
                        title: pkg.input.title,
                        destination: pkg.input.destination,
                      });
                      onOpenChange(false);
                    }}
                    className="flex items-center gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-muted"
                  >
                    <Package
                      className="size-5 shrink-0 text-primary"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate text-sm">
                        {pkg.input.title}
                      </strong>
                      <span className="block truncate text-xs text-muted-foreground">
                        {pkg.input.destination}
                      </span>
                    </span>
                    <span className="text-xs font-semibold">
                      {money(pkg.input.options[0]?.price ?? 0, "LKR")}
                    </span>
                  </button>
                ))
              )
            ) : catalog.isPending ? (
              <Loading />
            ) : catalog.error ? (
              <Problem error={catalog.error} />
            ) : !catalogItems.length ? (
              <NoResults
                title="No experiences found"
                description="Try another keyword or destination."
              />
            ) : (
              catalogItems.map((exp) => (
                <button
                  key={exp.id}
                  type="button"
                  onClick={() => {
                    onSelect({
                      id: exp.id,
                      title: exp.title,
                      destination: exp.destination,
                    });
                    onOpenChange(false);
                  }}
                  className="flex items-center gap-3 rounded-lg border p-2.5 text-left transition-colors hover:bg-muted"
                >
                  <Media
                    src={exp.image}
                    alt={exp.title}
                    className="size-12 shrink-0 rounded-md object-cover"
                  />
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-sm">
                      {exp.title}
                    </strong>
                    <span className="inline-flex items-center gap-1 truncate text-xs text-muted-foreground">
                      <MapPin className="size-3" aria-hidden="true" />
                      {exp.destination} · {exp.duration}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs font-semibold">
                    {money(exp.price, exp.currency ?? "LKR")}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ShareExperienceInChatDialog({
  open,
  onOpenChange,
  experience,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  experience: Experience;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [filter, setFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string>();
  const [note, setNote] = useState("");
  const [sentConversationId, setSentConversationId] = useState<string>();

  const threads = useQuery({
    queryKey: ["conversations"],
    enabled: open,
    queryFn: async () =>
      (await rpc("conversations", {})) as unknown as Conversation[],
  });

  const share = useMutation({
    mutationFn: async () => {
      if (!selectedId) throw new Error("Choose a conversation first.");
      await sendChatMessage(selectedId, note, [], experience.id);
      return selectedId;
    },
    onSuccess: (conversationId) => {
      setSentConversationId(conversationId);
      setNote("");
      void client.invalidateQueries({ queryKey: ["messages", conversationId] });
      void client.invalidateQueries({ queryKey: ["conversations"] });
    },
  });

  const searchTerm = filter.trim().toLocaleLowerCase();
  const matchingThreads =
    threads.data?.filter((thread) =>
      [thread.name, thread.packageTitle, thread.preview].some((value) =>
        value?.toLocaleLowerCase().includes(searchTerm),
      ),
    ) ?? [];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setSentConversationId(undefined);
          share.reset();
        }
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Share in chat</DialogTitle>
          <DialogDescription>
            Send "{experience.title}" directly to an existing conversation.
          </DialogDescription>
        </DialogHeader>
        {sentConversationId ? (
          <div className="flex flex-col gap-4 py-2">
            <p className="inline-flex items-center gap-2 text-sm font-medium text-emerald-700 dark:text-emerald-400">
              <Check className="size-4" aria-hidden="true" />
              Shared in conversation.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  void navigate({
                    to: "/inbox",
                    search: { conversation: sentConversationId },
                  });
                }}
              >
                <MessageCircle className="size-4" aria-hidden="true" />
                Open chat
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                Done
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                placeholder="Filter conversations"
                aria-label="Filter conversations"
                className="pl-9"
                maxLength={120}
              />
            </div>
            <div className="flex max-h-56 flex-col gap-2 overflow-y-auto pr-1">
              {threads.isPending ? (
                <Loading />
              ) : threads.error ? (
                <Problem error={threads.error} />
              ) : !threads.data?.length ? (
                <NoResults
                  title="No conversations yet"
                  description="Start a chat with a host first to share experiences here."
                />
              ) : !matchingThreads.length ? (
                <p className="py-4 text-center text-sm text-muted-foreground">
                  No conversations match that search.
                </p>
              ) : (
                matchingThreads.map((thread) => (
                  <button
                    key={thread.id}
                    type="button"
                    aria-pressed={selectedId === thread.id}
                    onClick={() => {
                      setSelectedId(thread.id);
                      share.reset();
                    }}
                    className={cn(
                      "flex flex-col gap-0.5 rounded-lg border p-3 text-left transition-colors hover:bg-muted",
                      selectedId === thread.id && "border-primary bg-secondary/40",
                    )}
                  >
                    <strong className="text-sm">{thread.name}</strong>
                    <span className="truncate text-xs text-muted-foreground">
                      {thread.packageTitle ?? "Private conversation"}
                    </span>
                  </button>
                ))
              )}
            </div>
            <Textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Add an optional note…"
              aria-label="Optional message note"
              maxLength={1000}
              rows={2}
              disabled={share.isPending}
            />
            {share.error && <Problem error={share.error} />}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={share.isPending}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={!selectedId || share.isPending}
                onClick={() => share.mutate()}
              >
                <Send className="size-4" aria-hidden="true" />
                {share.isPending ? "Sharing…" : "Send in chat"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
