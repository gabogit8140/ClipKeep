import {useCallback, useEffect, useRef, useState} from 'react';
import {ASHELL_BRIDGE_BASE} from '../utils/api';

const STORAGE_KEY = 'clipkeep_ashell_setup_v1';

export interface AShellSetupRecord {
  verified: true;
  verifiedAt: number;
  ytdlpVersion: string;
  ffmpegAvailable: boolean;
  runtime: string;
}

export type BridgeConnectionState = 'checking' | 'connected' | 'offline';

export interface AShellBridgeStatus {
  setupRecord: AShellSetupRecord | null;
  bridgeState: BridgeConnectionState;
  waitingForBridge: boolean;
  checkNow: () => Promise<boolean>;
  startWaitingForBridge: () => void;
  resetSetup: () => void;
}

function readStoredSetup(): AShellSetupRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AShellSetupRecord>;
    if (parsed && parsed.verified === true && typeof parsed.verifiedAt === 'number') {
      return {
        verified: true,
        verifiedAt: parsed.verifiedAt,
        ytdlpVersion: typeof parsed.ytdlpVersion === 'string' ? parsed.ytdlpVersion : 'ready',
        ffmpegAvailable: Boolean(parsed.ffmpegAvailable),
        runtime: typeof parsed.runtime === 'string' ? parsed.runtime : 'a-Shell mini',
      };
    }
  } catch {
    // ignore storage read errors
  }
  return null;
}

function writeStoredSetup(record: AShellSetupRecord | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (record) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // ignore storage write errors
  }
}

export function useAShellBridge(): AShellBridgeStatus {
  const [setupRecord, setSetupRecord] = useState<AShellSetupRecord | null>(() => readStoredSetup());
  const [bridgeState, setBridgeState] = useState<BridgeConnectionState>('checking');
  const [waitingForBridge, setWaitingForBridge] = useState(false);

  const pollTimerRef = useRef<number | null>(null);
  const pollStopRef = useRef<number | null>(null);
  const inFlightRef = useRef(false);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (pollStopRef.current !== null) {
      window.clearTimeout(pollStopRef.current);
      pollStopRef.current = null;
    }
    setWaitingForBridge(false);
  }, []);

  const checkNow = useCallback(async (): Promise<boolean> => {
    if (inFlightRef.current) return false;
    inFlightRef.current = true;
    setBridgeState((prev) => (prev === 'connected' ? 'connected' : 'checking'));

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 2200);

    try {
      const res = await fetch(`${ASHELL_BRIDGE_BASE}/api/health`, {
        signal: controller.signal,
        cache: 'no-store',
      });
      if (!res.ok) {
        throw new Error('Bridge health check returned non-OK status.');
      }
      const data = (await res.json()) as {
        ok?: boolean;
        ytdlpVersion?: string;
        ffmpegAvailable?: boolean;
        runtime?: string;
      };
      if (data.ok === false) {
        throw new Error('Bridge reported not ok.');
      }

      const nextRecord: AShellSetupRecord = {
        verified: true,
        verifiedAt: Date.now(),
        ytdlpVersion: data.ytdlpVersion || 'ready',
        ffmpegAvailable: Boolean(data.ffmpegAvailable),
        runtime: data.runtime || 'a-Shell mini',
      };
      setSetupRecord(nextRecord);
      writeStoredSetup(nextRecord);
      setBridgeState('connected');
      stopPolling();
      return true;
    } catch {
      setBridgeState('offline');
      return false;
    } finally {
      window.clearTimeout(timeoutId);
      inFlightRef.current = false;
    }
  }, [stopPolling]);

  const startWaitingForBridge = useCallback(() => {
    stopPolling();
    setWaitingForBridge(true);
    pollTimerRef.current = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkNow();
      }
    }, 2500);
    pollStopRef.current = window.setTimeout(() => {
      stopPolling();
    }, 120000);
  }, [checkNow, stopPolling]);

  const resetSetup = useCallback(() => {
    stopPolling();
    writeStoredSetup(null);
    setSetupRecord(null);
    setBridgeState('offline');
  }, [stopPolling]);

  useEffect(() => {
    void checkNow();

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        void checkNow();
      }
    };

    window.addEventListener('focus', handleResume);
    document.addEventListener('visibilitychange', handleResume);

    return () => {
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
      stopPolling();
    };
  }, [checkNow, stopPolling]);

  return {
    setupRecord,
    bridgeState,
    waitingForBridge,
    checkNow,
    startWaitingForBridge,
    resetSetup,
  };
}
