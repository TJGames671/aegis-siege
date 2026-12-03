import React from 'react';
import { Download, Smartphone, X } from 'lucide-react';

interface AndroidExportModalProps {
  open: boolean;
  onClose: () => void;
}

export const AndroidExportModal: React.FC<AndroidExportModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[#111720] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 text-amber-400 shrink-0" />
            <div>
              <h2 className="font-display text-2xl font-bold text-slate-100">
                Android App Project (.apk Ready)
              </h2>
              <p className="text-xs text-slate-400">
                Native Android Gradle/Java project in <span className="font-mono text-slate-300">/android</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3 text-xs text-slate-300 leading-relaxed bg-[#0B1017] border border-slate-800 rounded-lg p-4">
          <p>
            This app includes native Android source code (<span className="font-mono text-slate-200">MainActivity.java</span>,{' '}
            <span className="font-mono text-slate-200">AndroidManifest.xml</span>, Gradle scripts, and bundled game assets) ready to compile into an{' '}
            <strong className="text-amber-400">.apk</strong> or <strong className="text-amber-400">.aab</strong> file for your website.
          </p>
          <ol className="list-decimal list-inside space-y-1.5 text-slate-300">
            <li>Download the Android project bundle below and unzip it.</li>
            <li>
              Open the <span className="font-mono text-slate-200">android/</span> folder in Android Studio and click{' '}
              <strong>Build &gt; Build APK(s)</strong> (or run{' '}
              <span className="font-mono text-slate-200">./gradlew assembleDebug</span>), or push to GitHub to run the included{' '}
              <strong>Build Android APK</strong> workflow.
            </li>
            <li>Upload the resulting <span className="font-mono text-slate-200">.apk</span> file to your website so any Android user can download and install it.</li>
          </ol>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
          >
            Close
          </button>
          <a
            href="/api/download-android-project"
            download="aegis-siege-android.zip"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>Download Android Project (.zip)</span>
          </a>
        </div>
      </div>
    </div>
  );
};
