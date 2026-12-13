import React from 'react';
import {WifiOff} from 'lucide-react';
import {useOnlineStatus} from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-4 right-4 z-40 mx-auto flex max-w-md items-center gap-2.5 rounded-xl border border-amber-400 bg-amber-100 px-3.5 py-2.5 text-xs font-semibold text-amber-950 shadow-lg lg:bottom-5 lg:left-auto lg:right-5"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-amber-800" aria-hidden="true" />
      <span>Offline mode — your saved media in Offline Vault remains ready to play.</span>
    </div>
  );
};
