import React from 'react';
import { MessageSquare, Pause, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { FlightTelemetry, GameMode, QualityLevel } from '../types/game';

interface FlightHudProps {
  mode: GameMode;
  telemetry: FlightTelemetry;
  flightLocked: boolean;
  audioEnabled: boolean;
  dialogueActive: boolean;
  quality: QualityLevel;
  isTouchDevice: boolean;
  onTogglePause: () => void;
  onToggleAudio: () => void;
  onToggleComms: () => void;
  onResetShip: () => void;
  onChangeQuality: (q: QualityLevel) => void;
}

const QUALITY_SHORT: Record<QualityLevel, string> = {
  high: '高',
  medium: '中',
  low: '低',
};

function getBearingCue(bearingDeltaDeg: number, pitchDeltaDeg: number): string {
  if (Math.abs(bearingDeltaDeg) > 105) return '↺ 返航转向';
  if (bearingDeltaDeg > 22) return '→ 右偏航道';
  if (bearingDeltaDeg < -22) return '← 左偏航道';
  if (pitchDeltaDeg > 18) return '↑ 拉升航道';
  if (pitchDeltaDeg < -18) return '↓ 俯冲航道';
  return '↑ 航向正前';
}

const REALM_LABEL: Record<FlightTelemetry['navigation']['realm'], string> = {
  origin: '黑洞前域',
  transit: '时空跃迁',
  destination: '黑洞彼岸',
};

export const FlightHud: React.FC<FlightHudProps> = ({
  mode,
  telemetry,
  flightLocked,
  audioEnabled,
  dialogueActive,
  quality,
  isTouchDevice,
  onTogglePause,
  onToggleAudio,
  onToggleComms,
  onResetShip,
  onChangeQuality,
}) => {
  const modeLabel = flightLocked ? '驻停待命' : '控制飞行';
  const headingStr = String(telemetry.headingDeg).padStart(3, '0');
  const pitchSign = telemetry.pitchDeg >= 0 ? '+' : '-';
  const pitchStr = `${pitchSign}${String(Math.abs(telemetry.pitchDeg)).padStart(2, '0')}`;
  const speedStr = telemetry.speed.toFixed(1).padStart(5, ' ');
  const distKm = (telemetry.distanceToMothership / 100).toFixed(1);

  const nav = telemetry.navigation;
  const wpDistKm = (nav.distanceToWaypoint / 100).toFixed(1);
  const bearingCue = getBearingCue(nav.bearingDeltaDeg, nav.pitchDeltaDeg);
  const red = telemetry.redAnomaly;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 sm:p-6">
      {/* Top Row: Sector, Main Route Progress (Left) + Quiet Minimalist Actions (Right) */}
      <div className="flex items-start justify-between gap-4">
        {/* Sector & Main Voyage Waypoint */}
        <div className="border-t border-slate-200/30 bg-[#060912]/58 px-3 pt-2 pb-2.5">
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
            <span className="text-slate-300/90">{REALM_LABEL[nav.realm]}</span>
            <span aria-hidden="true">·</span>
            <span className="font-telemetry text-slate-300">母舰距离 {distKm} km</span>
          </div>

          {!flightLocked && (
            <div className="mt-1.5 flex items-center gap-2 text-[11px] tracking-wider text-slate-300/90">
              <span className="font-telemetry text-slate-400">
                航路 {Math.min(nav.waypointIndex + 1, nav.totalWaypoints)}/{nav.totalWaypoints}
              </span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span className={nav.routeCompleted ? 'text-cyan-200' : 'text-slate-200'}>
                {nav.routeCompleted ? '已抵达方舟母舰集结区' : nav.waypointNameZh}
              </span>
              {!nav.routeCompleted && (
                <>
                  <span className="font-telemetry text-slate-400">{wpDistKm} km</span>
                  <span
                    className={`hidden sm:inline font-telemetry ${
                      nav.offCourse ? 'text-amber-200/90' : 'text-slate-400'
                    }`}
                  >
                    {bearingCue}
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Top-Right Compact Controls */}
        <div className="flex items-center gap-2 pointer-events-auto">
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
            onClick={onToggleComms}
            aria-label={dialogueActive ? '关闭角色通讯' : '预览角色通讯'}
            title={dialogueActive ? '关闭通讯' : '角色通讯预览'}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs tracking-wider border bg-[#070b14]/75 transition-colors whitespace-nowrap cursor-pointer ${
              dialogueActive
                ? 'border-cyan-300/45 text-cyan-100'
                : 'border-slate-200/20 text-slate-200 hover:border-slate-200/50'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">通讯</span>
          </button>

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

      {/* Subtle Minimalist Center Hairline Reticle (Unlocked Free Flight only) */}
      {mode === 'free' && !flightLocked && (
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

      {/* Bottom Slim Telemetry Strip + Subtle Contextual Anomaly / Docked Note */}
      <div className={`flex flex-col items-center gap-2 ${isTouchDevice && mode === 'free' ? 'mb-1' : 'mb-1 sm:mb-2'}`}>
        {red.inside && !red.triggered && !flightLocked && (
          <div className="w-64 sm:w-72 border border-red-400/35 bg-[#12070b]/82 px-3.5 py-2 text-center">
            <div className="text-[11px] tracking-[0.14em] text-red-200/95">
              {red.holding
                ? `未知红色空间共振中 · 保持驻停 ${Math.round(red.holdProgress * 100)}%`
                : '已进入未知红色空间 · 减速至驻停以触发'}
            </div>
            <div className="mt-1.5 h-[2px] w-full bg-red-950/80 overflow-hidden">
              <div
                className="h-full bg-red-400/85 origin-left transition-transform duration-75"
                style={{ transform: `scaleX(${Math.max(0.03, red.holdProgress)})` }}
              />
            </div>
          </div>
        )}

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
        </div>
      </div>
    </div>
  );
};
