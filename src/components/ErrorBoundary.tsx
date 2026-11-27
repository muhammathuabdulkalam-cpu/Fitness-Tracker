import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID } from '../firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuotaExceeded: boolean;
  isDailyReadQuota: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      isQuotaExceeded: false,
      isDailyReadQuota: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const raw = error?.message || 'Unexpected application error.';
    let readable = raw;
    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
      if (parsed && typeof parsed.error === 'string') {
        readable = `${parsed.error}${parsed.path ? ` (${parsed.operationType ?? 'op'} on ${parsed.path})` : ''}`;
      }
    } catch {
      // Plain error message
    }
    const isQuotaExceeded = readable.toLowerCase().includes('quota exceeded');
    const isDailyReadQuota = readable.includes(
      "Free daily read units per project (free tier database)"
    );
    return {
      hasError: true,
      message: readable,
      isQuotaExceeded,
      isDailyReadQuota,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('AfzyFIt ErrorBoundary:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const upgradeUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIRESTORE_DATABASE_ID}/data?openUpgradeDialog=true`;

    return (
      <div className="min-h-screen bg-[#09090B] text-zinc-100 flex items-center justify-center p-5">
        <div className="w-full max-w-md bg-[#121216] border border-red-500/30 rounded-3xl p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-red-600/20 border border-red-500/30 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-red-500" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white">Sync Interrupted</h1>
              <p className="text-xs text-zinc-400">AfzyFIt caught a database or runtime error</p>
            </div>
          </div>

          <p className="text-xs text-red-200 bg-red-950/40 border border-red-500/20 rounded-2xl p-3.5 break-words">
            {this.state.message}
          </p>

          {this.state.isQuotaExceeded && (
            <p className="text-xs text-zinc-300 leading-relaxed">
              Your Firestore free-tier daily quota has been reached and resets tomorrow.
              {this.state.isDailyReadQuota && (
                <>
                  {' '}
                  You can view upgrade options in{' '}
                  <a
                    href={upgradeUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-red-400 underline"
                  >
                    Firebase Console
                  </a>
                  .
                </>
              )}
            </p>
          )}

          <button
            type="button"
            onClick={() => window.location.reload()}
            className="w-full min-h-[46px] px-4 py-2.5 text-sm font-semibold bg-red-600 text-white rounded-2xl hover:bg-red-500 transition-colors flex items-center justify-center gap-2"
          >
            <RotateCcw className="w-4 h-4" />
            Reload AfzyFIt
          </button>
        </div>
      </div>
    );
  }
}
