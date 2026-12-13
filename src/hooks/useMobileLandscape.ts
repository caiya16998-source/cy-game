import { useCallback, useEffect, useState } from 'react';

interface ViewportSize {
  width: number;
  height: number;
}

interface MobileLandscapeState {
  isMobileOrTablet: boolean;
  isForcedLandscape: boolean;
  viewportWidth: number;
  viewportHeight: number;
  requestLandscapeExperience: () => void;
}

function detectMobileOrTablet(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const uaMatch =
    /Android|iPhone|iPad|iPod|Mobile|Tablet|HarmonyOS|Silk|Kindle|PlayBook|MiPad|HUAWEI/i.test(ua);
  // iPadOS 13+ reports Macintosh UA while supporting multi-touch
  const iPadDesktopMode =
    navigator.platform === 'MacIntel' && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1;
  const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return uaMatch || iPadDesktopMode || coarsePointer;
}

function readViewportSize(): ViewportSize {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 720 };
  }
  const vv = window.visualViewport;
  const width = Math.round(vv?.width || window.innerWidth || document.documentElement.clientWidth);
  const height = Math.round(vv?.height || window.innerHeight || document.documentElement.clientHeight);
  return {
    width: Math.max(1, width),
    height: Math.max(1, height),
  };
}

async function lockHardwareLandscape(): Promise<boolean> {
  try {
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    if (orientation && typeof orientation.lock === 'function') {
      await orientation.lock('landscape');
      return true;
    }
  } catch {
    // Fallback to CSS landscape rotation when hardware lock is unsupported or blocked
  }
  return false;
}

/**
 * Automatically adapts the game viewport to widescreen landscape on phones and tablets:
 * 1. Attempts native Screen Orientation API lock ('landscape') on load & on first user gesture
 *    (with optional fullscreen upgrade on Android/tablet browsers that require fullscreen for lock).
 * 2. Immediately rotates the root game stage 90deg clockwise via CSS whenever a mobile/tablet
 *    browser opens in portrait (e.g. iOS Safari or locked-portrait devices), and cleanly restores
 *    native 0deg rendering the instant the device rotates physically to landscape.
 */
export function useMobileLandscape(): MobileLandscapeState {
  const [isMobileOrTablet, setIsMobileOrTablet] = useState<boolean>(() => detectMobileOrTablet());
  const [viewport, setViewport] = useState<ViewportSize>(() => readViewportSize());

  useEffect(() => {
    const sync = () => {
      setIsMobileOrTablet(detectMobileOrTablet());
      setViewport(readViewportSize());
    };

    let rafId = 0;
    const scheduleSync = () => {
      sync();
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        sync();
      });
    };

    // Attempt direct hardware orientation lock immediately on mobile/tablet mount
    if (detectMobileOrTablet()) {
      void lockHardwareLandscape();
    }

    const vv = window.visualViewport;
    window.addEventListener('resize', scheduleSync, { passive: true });
    window.addEventListener('orientationchange', scheduleSync, { passive: true });
    vv?.addEventListener('resize', scheduleSync, { passive: true });

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('orientationchange', scheduleSync);
      vv?.removeEventListener('resize', scheduleSync);
    };
  }, []);

  const requestLandscapeExperience = useCallback(() => {
    if (!detectMobileOrTablet()) return;

    void (async () => {
      const lockedDirectly = await lockHardwareLandscape();
      if (lockedDirectly) return;

      // Many Android Chrome / tablet browsers require fullscreen before allowing screen.orientation.lock
      const docEl = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      if (!document.fullscreenElement) {
        try {
          if (typeof docEl.requestFullscreen === 'function') {
            await docEl.requestFullscreen();
          } else if (typeof docEl.webkitRequestFullscreen === 'function') {
            await docEl.webkitRequestFullscreen();
          }
        } catch {
          // Silently ignore when fullscreen is disallowed (e.g. iOS Safari / iframe restriction)
        }
      }
      await lockHardwareLandscape();
    })();
  }, []);

  const isForcedLandscape = isMobileOrTablet && viewport.height > viewport.width;

  return {
    isMobileOrTablet,
    isForcedLandscape,
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
    requestLandscapeExperience,
  };
}
