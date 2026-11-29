import { useCallback, useEffect, useRef, useState } from "react";

const NEAR_BOTTOM_PX = 48;

type Options = {
  /** Content signature that changes when transcript updates. */
  contentKey: string | number;
  enabled?: boolean;
};

/**
 * Intelligent follow-live scrolling for a dedicated transcript container.
 * Suspends when the user scrolls up; restores near bottom or via jumpToLive().
 */
export function useFollowLiveScroll({ contentKey, enabled = true }: Options) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const [followLive, setFollowLive] = useState(true);
  const [unreadFinals, setUnreadFinals] = useState(0);
  const followRef = useRef(true);
  const rafRef = useRef<number | null>(null);
  const lastKeyRef = useRef(contentKey);

  const isNearBottom = useCallback((el: HTMLElement) => {
    return el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX;
  }, []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const el = containerRef.current;
    if (!el) return;
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      el.scrollTo({ top: el.scrollHeight, behavior });
      rafRef.current = null;
    });
  }, []);

  const jumpToLive = useCallback(() => {
    followRef.current = true;
    setFollowLive(true);
    setUnreadFinals(0);
    scrollToBottom("smooth");
  }, [scrollToBottom]);

  useEffect(() => {
    followRef.current = followLive;
  }, [followLive]);

  useEffect(() => {
    if (!enabled) return;
    const el = containerRef.current;
    if (!el) return;

    const onScroll = () => {
      if (isNearBottom(el)) {
        if (!followRef.current) {
          followRef.current = true;
          setFollowLive(true);
          setUnreadFinals(0);
        }
      } else if (followRef.current) {
        followRef.current = false;
        setFollowLive(false);
      }
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [enabled, isNearBottom]);

  useEffect(() => {
    if (!enabled) return;
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (followRef.current) scrollToBottom("auto");
    });
    ro.observe(el);
    const inner = el.firstElementChild;
    if (inner) ro.observe(inner);
    return () => ro.disconnect();
  }, [enabled, scrollToBottom]);

  useEffect(() => {
    if (!enabled) return;
    if (contentKey === lastKeyRef.current) return;
    const grew = contentKey !== lastKeyRef.current;
    lastKeyRef.current = contentKey;
    if (!grew) return;
    if (followRef.current) {
      scrollToBottom("auto");
    } else {
      setUnreadFinals((n) => n + 1);
    }
  }, [contentKey, enabled, scrollToBottom]);

  useEffect(() => {
    if (!enabled) return;
    scrollToBottom("auto");
  }, [enabled, scrollToBottom]);

  return {
    containerRef,
    sentinelRef,
    followLive,
    unreadFinals,
    jumpToLive,
  };
}
