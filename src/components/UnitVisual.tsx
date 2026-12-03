import React, { useState } from 'react';
import { UNIT_CATALOG } from '../data/gameData';
import { DefenseStructureType, UnitTypeId } from '../types/game';

export const AegisEmblemSvg: React.FC<{ className?: string }> = ({ className = 'w-12 h-12' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <path
      d="M32 4L56 14V31C56 46.2 45.8 56.6 32 60C18.2 56.6 8 46.2 8 31V14L32 4Z"
      fill="#111822"
      stroke="#F59E0B"
      strokeWidth="2.5"
    />
    <path
      d="M32 12L47 18.5V30.5C47 41.2 40.4 48.6 32 51.4C23.6 48.6 17 41.2 17 30.5V18.5L32 12Z"
      fill="#182230"
      stroke="#38BDF8"
      strokeWidth="1.5"
    />
    <path d="M32 17L41 37H35.5L32 29L28.5 37H23L32 17Z" fill="#F59E0B" />
    <rect x="27" y="39" width="10" height="3" rx="1" fill="#E2E8F0" />
  </svg>
);

export const ValkyrieDroneSvg: React.FC<{ className?: string }> = ({ className = 'w-full h-full' }) => (
  <svg viewBox="0 0 120 120" fill="none" className={className} aria-hidden="true">
    <rect width="120" height="120" fill="#0F1722" />
    <circle cx="60" cy="60" r="44" stroke="#2DD4BF" strokeOpacity="0.18" strokeWidth="1.5" strokeDasharray="4 4" />
    <path d="M60 20L74 52L104 62L74 72L60 98L46 72L16 62L46 52L60 20Z" fill="#1E293B" stroke="#2DD4BF" strokeWidth="2.5" />
    <path d="M60 32L68 54L86 62L68 68L60 84L52 68L34 62L52 54L60 32Z" fill="#0F172A" stroke="#94A3B8" strokeWidth="1.5" />
    <circle cx="60" cy="60" r="7" fill="#2DD4BF" />
    <circle cx="24" cy="62" r="4" fill="#F59E0B" />
    <circle cx="96" cy="62" r="4" fill="#F59E0B" />
  </svg>
);

export const UnitPortrait: React.FC<{
  unitId: UnitTypeId;
  className?: string;
}> = ({ unitId, className = 'w-full h-full' }) => {
  const [imgError, setImgError] = useState(false);
  const cfg = UNIT_CATALOG[unitId];

  if (!cfg.portraitUrl || imgError) {
    if (unitId === 'valkyrie') {
      return <ValkyrieDroneSvg className={className} />;
    }
    return (
      <div
        className={`${className} bg-[#111822] flex flex-col items-center justify-center p-2 text-center`}
      >
        <div
          className="w-8 h-8 rounded-md mb-1 border"
          style={{ borderColor: cfg.accentColor, backgroundColor: `${cfg.accentColor}22` }}
        />
        <span className="text-xs font-medium text-slate-300 truncate max-w-full">{cfg.name}</span>
      </div>
    );
  }

  return (
    <img
      src={cfg.portraitUrl}
      alt={cfg.name}
      referrerPolicy="no-referrer"
      onError={() => setImgError(true)}
      className={`${className} object-cover`}
    />
  );
};

export const DefenseSchematicIcon: React.FC<{
  type: DefenseStructureType;
  className?: string;
}> = ({ type, className = 'w-8 h-8' }) => {
  if (type === 'rail_turret') {
    return (
      <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
        <rect x="6" y="10" width="28" height="20" rx="4" fill="#182230" stroke="#38BDF8" strokeWidth="2" />
        <rect x="18" y="17" width="18" height="6" rx="1.5" fill="#38BDF8" />
        <circle cx="17" cy="20" r="6" fill="#0F172A" stroke="#E2E8F0" strokeWidth="1.5" />
      </svg>
    );
  }
  if (type === 'plasma_cannon') {
    return (
      <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
        <polygon points="20,5 34,14 34,28 20,35 6,28 6,14" fill="#1E242E" stroke="#F59E0B" strokeWidth="2" />
        <circle cx="20" cy="20" r="7" fill="#F59E0B" fillOpacity="0.3" stroke="#F59E0B" strokeWidth="1.5" />
        <rect x="20" y="16" width="15" height="8" rx="2" fill="#F59E0B" />
      </svg>
    );
  }
  if (type === 'shield_bunker') {
    return (
      <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
        <rect x="7" y="8" width="26" height="24" rx="6" fill="#132220" stroke="#34D399" strokeWidth="2" />
        <path d="M20 12L28 16V22C28 26 24.5 28.5 20 30C15.5 28.5 12 26 12 22V16L20 12Z" fill="#34D399" fillOpacity="0.25" stroke="#34D399" strokeWidth="1.5" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
      <rect x="8" y="6" width="24" height="28" rx="3" fill="#1F2937" stroke="#94A3B8" strokeWidth="2" />
      <line x1="8" y1="15" x2="32" y2="15" stroke="#64748B" strokeWidth="2" />
      <line x1="8" y1="25" x2="32" y2="25" stroke="#64748B" strokeWidth="2" />
    </svg>
  );
};
