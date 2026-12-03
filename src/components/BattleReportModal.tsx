import React from 'react';
import { BattleResultSummary } from '../types/game';

interface BattleReportModalProps {
  result: BattleResultSummary;
  onWatchReplay: () => void;
  onReturnToBase: () => void;
}

function formatDuration(sec: number): string {
  const total = Math.max(0, Math.round(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const BattleReportModal: React.FC<BattleReportModalProps> = ({
  result,
  onWatchReplay,
  onReturnToBase,
}) => {
  const playerWon = result.winner === result.playerRole;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[#111720] border border-slate-800 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="space-y-1">
          <p className="text-xs font-mono text-slate-400">
            {result.mode === 'bot'
              ? 'Bot Siege Operation'
              : result.mode === 'pvp_private'
                ? 'Private Lobby Duel'
                : 'Online PvP Battle'}{' '}
            · {result.attackerName} vs {result.defenderName}
          </p>
          <h2
            className={`font-display text-4xl font-bold tracking-tight ${
              playerWon ? 'text-amber-400' : 'text-rose-400'
            }`}
          >
            {playerWon ? 'Victory Secured' : 'Operation Failed'}
          </h2>
          <p className="text-sm text-slate-300">
            {result.isMutualAttack
              ? result.timeElapsedSec >= 599
                ? '10-minute siege timer expired — side with more remaining Citadel integrity wins.'
                : result.winner === 'attacker'
                  ? 'Red Citadel destroyed — Blue Team wins the siege.'
                  : 'Blue Citadel destroyed — Red Team wins the siege.'
              : result.winner === 'attacker'
                ? 'Command Citadel destroyed before the 10-minute siege deadline.'
                : 'Command Citadel held until the 10-minute siege timer expired.'}
          </p>
        </div>

        {/* Core Battle Report Metrics */}
        <div className="grid grid-cols-3 gap-3">
          <div className="bg-[#0B1017] border border-slate-800/80 rounded-lg p-3.5">
            <div className="text-xs text-slate-400">Total Kills</div>
            <div className="mt-1 text-2xl font-mono font-semibold text-slate-100 tabular-nums">
              {result.kills}
            </div>
          </div>
          <div className="bg-[#0B1017] border border-slate-800/80 rounded-lg p-3.5">
            <div className="text-xs text-slate-400">Units Lost</div>
            <div className="mt-1 text-2xl font-mono font-semibold text-slate-100 tabular-nums">
              {result.unitsLost}
            </div>
          </div>
          <div className="bg-[#0B1017] border border-slate-800/80 rounded-lg p-3.5">
            <div className="text-xs text-slate-400">Time Elapsed</div>
            <div className="mt-1 text-2xl font-mono font-semibold text-slate-100 tabular-nums">
              {formatDuration(result.timeElapsedSec)}
            </div>
          </div>
        </div>

        {/* Rewards */}
        <div className="flex items-center justify-between bg-[#0B1017] border border-slate-800/80 rounded-lg px-4 py-3 text-sm">
          <span className="text-slate-300">Battle Rewards</span>
          <div className="flex items-center gap-4 font-mono tabular-nums">
            <span className="text-amber-400 font-semibold">+{result.goldEarned} Gold</span>
            <span className="text-sky-400 font-semibold">+{result.resourcesEarned} Resources</span>
          </div>
        </div>

        <div className="flex items-center gap-3 pt-1">
          <button
            onClick={onWatchReplay}
            className="flex-1 px-4 py-2.5 rounded-lg border border-slate-700 hover:border-slate-500 text-slate-200 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            Watch Replay
          </button>
          <button
            onClick={onReturnToBase}
            className="flex-1 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            Exit Battle
          </button>
        </div>
      </div>
    </div>
  );
};
