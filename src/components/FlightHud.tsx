import React from 'react';
import { Pause, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { FlightTelemetry, GameMode, QualityLevel } from '../types/game';

interface FlightHudProps {
  mode: GameMode;
  telemetry: FlightTelemetry;
  audioEnabled: boolean;
  quality: QualityLevel;
  isTouchDevice: boolean;
  onTogglePause: () => void;
  onToggleAudio: () => void;
  onSwitchMode: (mode: 'cruise' | 'free') => void;
  onResetShip: () => void;
  onChangeQuality: (q: QualityLevel) => void;
}

const QUALITY_SHORT: Record<QualityLevel, string> = {
  high: '高',
  medium: '中',
  low: '低',
};

export const FlightHud: React.FC<FlightHudProps> = ({
  mode,
  telemetry,
  audioEnabled,
  quality,
  isTouchDevice,
  onTogglePause,
  onToggleAudio,
  onSwitchMode,
  onResetShip,
  onChangeQuality,
}) => {
  const modeLabel = mode === 'cruise' ? '电影自动巡航' : '自由飞行';
  const headingStr = String(telemetry.headingDeg).padStart(3, '0');
  const pitchSign = telemetry.pitchDeg >= 0 ? '+' : '-';
  const pitchStr = `${pitchSign}${String(Math.abs(telemetry.pitchDeg)).padStart(2, '0')}`;
  const speedStr = telemetry.speed.toFixed(1).padStart(5, ' ');
  const distKm = (telemetry.distanceToMothership / 100).toFixed(1);

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 sm:p-6">
      {/* Top Row: Sector & Mode (Left) + Quiet Minimalist Actions (Right) */}
      <div className="flex items-start justify-between gap-4">
        {/* Sector & Flight Mode */}
        <div className="border-t border-slate-200/30 pt-2.5 pr-4">
          <div className="flex items-baseline gap-2.5">
            <span className="text-sm sm:text-base font-normal tracking-[0.16em] text-slate-100">
              {telemetry.sector.nameZh}
            </span>
            <span className="hidden sm:inline text-[11px] font-display-en tracking-[0.22em] text-slate-400">
              {telemetry.sector.nameEn}
            </span>
          </div>
          <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
            <span>{modeLabel}</span>
            <span aria-hidden="true">·</span>
            {mode === 'cruise' ? (
              <span className="text-slate-300">{telemetry.cruisePhaseZh}</span>
            ) : (
              <span className="font-telemetry text-slate-300">母舰距离 {distKm} km</span>
            )}
          </div>
        </div>

        {/* Top-Right Compact Controls */}
        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={() => onSwitchMode(mode === 'cruise' ? 'free' : 'cruise')}
            className="hidden sm:inline-flex items-center px-3 py-1.5 text-xs tracking-wider border border-slate-200/20 bg-[#070b14]/75 text-slate-200 hover:border-slate-200/50 transition-colors whitespace-nowrap cursor-pointer"
          >
            {mode === 'cruise' ? '接管自由飞行' : '切换自动巡航'}
          </button>

          <div
            className="hidden md:flex items-center border border-slate-200/15 bg-[#070b14]/75"
            role="group"
            aria-label="画质切换"
          >
            {(['low', 'medium', 'high'] as QualityLevel[]).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onChangeQuality(q)}
                className={`px-2 py-1.5 text-xs transition-colors cursor-pointer ${
                  quality === q ? 'bg-slate-200/15 text-slate-100' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {QUALITY_SHORT[q]}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleAudio}
            aria-label={audioEnabled ? '关闭声音' : '开启声音'}
            className="p-2 border border-slate-200/20 bg-[#070b14]/75 text-slate-200 hover:border-slate-200/50 transition-colors cursor-pointer"
          >
            {audioEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
          </button>

          <button
            type="button"
            onClick={onResetShip}
            aria-label="重置飞船位置"
            title="重置位置 (R)"
            className="hidden sm:inline-flex p-2 border border-slate-200/20 bg-[#070b14]/75 text-slate-200 hover:border-slate-200/50 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onTogglePause}
            aria-label="暂停"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs tracking-wider border border-slate-200/25 bg-[#070b14]/80 text-slate-100 hover:border-slate-100/60 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Pause className="w-3.5 h-3.5" />
            <span>暂停</span>
          </button>
        </div>
      </div>

      {/* Subtle Minimalist Center Hairline Reticle (Free Flight only) */}
      {mode === 'free' && (
        <div className="fixed inset-0 pointer-events-none flex items-center justify-center">
          <svg width="44" height="44" viewBox="0 0 44 44" fill="none" aria-hidden="true" className="opacity-35">
            <line x1="12" y1="22" x2="18" y2="22" stroke="#dce8ff" strokeWidth="1" />
            <line x1="26" y1="22" x2="32" y2="22" stroke="#dce8ff" strokeWidth="1" />
            <line x1="22" y1="14" x2="22" y2="18" stroke="#dce8ff" strokeWidth="1" />
            <line x1="22" y1="26" x2="22" y2="30" stroke="#dce8ff" strokeWidth="1" />
            <circle cx="22" cy="22" r="1.2" fill="#dce8ff" />
          </svg>
        </div>
      )}

      {/* Bottom Slim Telemetry Strip (kept compact so touch joysticks on mobile have full clearance) */}
      <div className={`flex flex-col items-center ${isTouchDevice && mode === 'free' ? 'mb-1' : 'mb-1 sm:mb-2'}`}>
        <div className="flex items-center gap-5 sm:gap-8 px-5 py-2 border-t border-slate-200/20 bg-[#060912]/65 text-xs">
          <div className="flex items-baseline gap-2">
            <span className="text-slate-400">速度</span>
            <span className="font-telemetry text-sm sm:text-base text-slate-100">{speedStr}</span>
            <span className="text-[11px] text-slate-400">m/s</span>
          </div>

          <div className="w-px h-3.5 bg-slate-200/15" />

          <div className="flex items-baseline gap-2">
            <span className="text-slate-400">航向</span>
            <span className="font-telemetry text-sm text-slate-100">{headingStr}°</span>
          </div>

          <div className="hidden sm:block w-px h-3.5 bg-slate-200/15" />

          <div className="hidden sm:flex items-baseline gap-2">
            <span className="text-slate-400">俯仰</span>
            <span className="font-telemetry text-sm text-slate-100">{pitchStr}°</span>
          </div>

          {mode === 'cruise' && (
            <>
              <div className="hidden sm:block w-px h-3.5 bg-slate-200/15" />
              <div className="hidden sm:flex items-center gap-2.5">
                <span className="text-slate-400">航程</span>
                <div className="w-24 h-[2px] bg-slate-200/15 overflow-hidden">
                  <div
                    className="h-full bg-slate-200/80 transition-transform duration-150 origin-left"
                    style={{ transform: `scaleX(${Math.max(0.02, telemetry.cruiseProgress)})` }}
                  />
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
