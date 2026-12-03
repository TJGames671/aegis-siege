import React, { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Smartphone } from 'lucide-react';
import { AndroidExportModal } from './AndroidExportModal';
import { AegisEmblemSvg } from './UnitVisual';

interface TitleScreenProps {
  onSignIn: () => Promise<void>;
  authLoading: boolean;
  authError: string | null;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  onSignIn,
  authLoading,
  authError,
}) => {
  const [bgError, setBgError] = useState(false);
  const [androidModalOpen, setAndroidModalOpen] = useState(false);
  const isNativeAndroid = Capacitor.isNativePlatform();

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#090D12] flex flex-col justify-between">
      {/* Full-viewport key art backdrop */}
      {!bgError ? (
        <img
          src="/src/assets/images/title_citadel_backdrop_1795873686060.jpg"
          alt="Fortified orbital citadel overlooking reinforced river bridges"
          referrerPolicy="no-referrer"
          onError={() => setBgError(true)}
          className="absolute inset-0 w-full h-full object-cover object-center scale-[1.02]"
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-[#0B121B] via-[#131D2A] to-[#090D12]" />
      )}

      {/* Measured contrast scrim preserving 35-40% atmospheric scene on right */}
      <div className="absolute inset-0 bg-gradient-to-r from-[#090D12]/95 via-[#090D12]/72 to-[#090D12]/25" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#090D12] via-transparent to-[#090D12]/55" />

      {/* Minimal top emblem bar */}
      <div className="relative z-10 px-8 lg:px-14 pt-8 flex items-center gap-3">
        <AegisEmblemSvg className="w-10 h-10 shrink-0" />
        <span className="font-display text-2xl font-bold tracking-wide text-slate-100 whitespace-nowrap">
          AEGIS SIEGE
        </span>
      </div>

      {/* Hero Lockup */}
      <main className="relative z-10 px-8 lg:px-14 max-w-2xl my-auto py-12">
        <h1 className="font-display text-5xl sm:text-6xl lg:text-7xl font-bold tracking-tight text-slate-50 leading-[0.98] text-balance">
          Breach the River. Shatter the Citadel.
        </h1>
        <p className="mt-5 text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl">
          Command sci-fi siege squads across fixed mountain passes, forests, and fortified bridges. Outlast the ten-minute siege clock or demolish the enemy Command Citadel.
        </p>

        <div className="mt-8 flex flex-wrap items-center gap-4">
          <button
            onClick={onSignIn}
            disabled={authLoading}
            className="inline-flex items-center gap-3 px-6 py-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-semibold text-base transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
              />
            </svg>
            <span>{authLoading ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>

          {!isNativeAndroid && (
            <button
              onClick={() => setAndroidModalOpen(true)}
              className="inline-flex items-center gap-2.5 px-5 py-3.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-slate-100 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Smartphone className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Get Android App</span>
            </button>
          )}
        </div>

        {authError && (
          <p className="mt-4 text-sm text-rose-400 bg-rose-950/50 border border-rose-800/60 rounded-lg px-4 py-2.5 max-w-md">
            {authError}
          </p>
        )}
      </main>

      {/* Single flat control-hint line */}
      <footer className="relative z-10 px-8 lg:px-14 pb-7">
        <p className="text-xs sm:text-sm font-mono text-slate-400 tracking-wide">
          Keys 1–6 Deploy Unit · Q / W / E Select Lane · Space Pause · Esc Exit Match
        </p>
      </footer>

      <AndroidExportModal
        open={androidModalOpen}
        onClose={() => setAndroidModalOpen(false)}
      />
    </div>
  );
};
