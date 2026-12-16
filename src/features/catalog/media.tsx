import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const observerCallbacks = new WeakMap<Element, () => void>();
let sharedObserver: IntersectionObserver | null = null;

function observeVisible(element: Element, onVisible: () => void) {
  if (typeof IntersectionObserver === "undefined") {
    onVisible();
    return () => {};
  }
  if (!sharedObserver) {
    sharedObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const callback = observerCallbacks.get(entry.target);
          sharedObserver?.unobserve(entry.target);
          observerCallbacks.delete(entry.target);
          callback?.();
        }
      },
      { rootMargin: "300px 0px" },
    );
  }
  observerCallbacks.set(element, onVisible);
  sharedObserver.observe(element);
  return () => {
    sharedObserver?.unobserve(element);
    observerCallbacks.delete(element);
  };
}

export function useMediaUrl(id?: string, enabled = true) {
  return useQuery({
    queryKey: ["media", id],
    enabled: !!id && enabled,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("media-url", {
        body: { id },
      });
      if (error) throw error;
      return data.url as string;
    },
    staleTime: 240_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
  });
}

export function Media({
  src,
  alt,
  className,
  priority = false,
}: {
  src: string;
  alt: string;
  className?: string;
  priority?: boolean;
}) {
  const id = /^\/api\/media\/([0-9a-f-]{36})$/.exec(src)?.[1];
  const containerRef = useRef<HTMLSpanElement>(null);
  const [inView, setInView] = useState(priority || !id);
  const retriedIdRef = useRef<string | undefined>(undefined);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (inView || !id) return;
    const node = containerRef.current;
    if (!node) return;
    return observeVisible(node, () => setInView(true));
  }, [id, inView]);

  const signed = useMediaUrl(id, inView);
  const resolved = id ? signed.data : src;
  const [failedSource, setFailedSource] = useState<string>();
  const [loadedSource, setLoadedSource] = useState<string>();
  const imageSource =
    resolved && (failedSource === resolved ? "/brand/app-icon.svg" : resolved);
  const loaded = !!imageSource && loadedSource === imageSource;
  return (
    <span ref={containerRef} className={cn("relative block", className)}>
      {!loaded && <Skeleton aria-hidden="true" className="absolute inset-0" />}
      {resolved && (
        <img
          key={imageSource}
          src={imageSource}
          ref={(element) => {
            if (element?.complete && element.naturalWidth > 0) {
              setLoadedSource(imageSource);
            }
          }}
          alt={alt}
          className={className}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          fetchPriority={priority ? "high" : undefined}
          onLoad={() => setLoadedSource(imageSource)}
          onError={() => {
            if (id && retriedIdRef.current !== id) {
              retriedIdRef.current = id;
              void queryClient.invalidateQueries({ queryKey: ["media", id] });
              return;
            }
            if (failedSource !== resolved) setFailedSource(resolved);
            else setLoadedSource(imageSource);
          }}
        />
      )}
    </span>
  );
}

export function VideoMedia({ id, title }: { id: string; title: string }) {
  const signed = useMediaUrl(id);
  if (signed.error)
    return <p role="status">This video is temporarily unavailable.</p>;
  return (
    <video
      src={signed.data}
      aria-label={title}
      controls
      playsInline
      preload="metadata"
      className="aspect-video w-full rounded-lg bg-muted"
    />
  );
}
