import {useCallback, useState} from 'react';

const STORAGE_KEY = 'clipkeep_shortcut_verified_v1';

export interface ShortcutSetupRecord {
  verified: true;
  verifiedAt: number;
  ytdlpVersion: string;
}

export interface ShortcutSetupState {
  setupRecord: ShortcutSetupRecord | null;
  markVerified: (ytdlpVersion?: string) => void;
  resetSetup: () => void;
}

function readStoredSetup(): ShortcutSetupRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ShortcutSetupRecord>;
    if (parsed && parsed.verified === true && typeof parsed.verifiedAt === 'number') {
      return {
        verified: true,
        verifiedAt: parsed.verifiedAt,
        ytdlpVersion: typeof parsed.ytdlpVersion === 'string' && parsed.ytdlpVersion ? parsed.ytdlpVersion : 'ready',
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeStoredSetup(record: ShortcutSetupRecord | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (record) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function useShortcutSetup(): ShortcutSetupState {
  const [setupRecord, setSetupRecord] = useState<ShortcutSetupRecord | null>(() => readStoredSetup());

  const markVerified = useCallback((ytdlpVersion?: string) => {
    const cleanVersion = (ytdlpVersion || '').trim().slice(0, 48) || 'ready';
    const nextRecord: ShortcutSetupRecord = {
      verified: true,
      verifiedAt: Date.now(),
      ytdlpVersion: cleanVersion,
    };
    setSetupRecord(nextRecord);
    writeStoredSetup(nextRecord);
  }, []);

  const resetSetup = useCallback(() => {
    setSetupRecord(null);
    writeStoredSetup(null);
  }, []);

  return {
    setupRecord,
    markVerified,
    resetSetup,
  };
}
