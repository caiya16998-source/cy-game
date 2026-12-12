import React from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { QualityLevel } from '../types/game';

interface TitleOverlayProps {
  audioEnabled: boolean;
  quality: QualityLevel;
  onStartCruise: () => void;
  onStartFreeFlight: () => void;
  onOpenControls: () => void;
  onToggleAudio: () => void;
  onChangeQuality: (q: QualityLevel) => void;
}

const QUALITY_LABELS: Record<QualityLevel, string> = {
  high: '高画质',
  medium: '中画质',
  low: '低画质',
};

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  audioEnabled,
  quality,
  onStartCruise,
  onStartFreeFlight,
  onOpenControls,
  onToggleAudio,
  onChangeQuality,
}) => {
  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-6 sm:p-10 md:p-14 pointer-events-none">
      {/* Subtle left-edge contrast scrim so typography stays crisp against nebula without dulling the 3D center */}
      <div
        className="fixed inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(4, 6, 11, 0.72) 0%, rgba(4, 6, 11, 0.28) 42%, rgba(4, 6, 11, 0.0) 72%)',
        }}
      />

      {/* Top quiet utility bar */}
      <div className="relative z-10 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 text-xs tracking-[0.22em] text-slate-400">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="text-slate-300">
            <path d="M12 2V22M5 12H19" stroke="currentColor" strokeWidth="1.25" />
            <rect x="9.5" y="9.5" width="5" height="5" stroke="currentColor" strokeWidth="1.1" />
          </svg>
          <span className="font-display-en whitespace-nowrap">ARK DEEP SPACE ARCHIVE</span>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 pointer-events-auto">
          <div
            className="flex items-center border border-slate-200/15 bg-[#070a12]/80"
            role="group"
            aria-label="画质设置"
          >
            {(['low', 'medium', 'high'] as QualityLevel[]).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onChangeQuality(q)}
                className={`px-2.5 py-1.5 text-xs transition-colors whitespace-nowrap cursor-pointer ${
                  quality === q
                    ? 'bg-slate-200/15 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {QUALITY_LABELS[q]}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleAudio}
            aria-label={audioEnabled ? '关闭声音' : '开启声音'}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-slate-200/15 bg-[#070a12]/80 text-slate-200 hover:border-slate-200/40 transition-colors whitespace-nowrap cursor-pointer"
          >
            {audioEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5 text-slate-400" />}
            <span>{audioEnabled ? '声音已开' : '声音已关'}</span>
          </button>
        </div>
      </div>

      {/* Main Title Lockup & Three Actions */}
      <div className="relative z-10 max-w-lg my-auto pointer-events-auto">
        <div className="w-12 h-px bg-slate-300/45 mb-6" />

        <h1 className="text-3xl sm:text-5xl font-light tracking-[0.14em] text-slate-50 leading-tight [text-wrap:balance]">
          末日方舟：深空巡航
        </h1>

        <p className="mt-3 font-display-en text-sm sm:text-base tracking-[0.34em] text-slate-300/85 font-medium">
          THE ARK: DEEP SPACE CRUISE
        </p>

        <p className="mt-5 text-sm text-slate-300/75 leading-relaxed max-w-md font-light">
          驾驶哑光黑灰色的方舟子舰，穿越幽蓝星云、巨环行星与陨石带，在寂静深空的尽头抵近庞大而神秘的方舟母舰。
        </p>

        <div className="mt-9 flex flex-col sm:flex-row sm:items-center gap-3">
          <button
            type="button"
            onClick={onStartFreeFlight}
            className="px-7 py-3 text-sm tracking-[0.2em] font-medium bg-slate-100 text-[#05080f] hover:bg-white transition-colors whitespace-nowrap cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-200"
          >
            控制飞行
          </button>

          <button
            type="button"
            onClick={onStartCruise}
            className="px-6 py-3 text-sm tracking-[0.2em] font-normal border border-slate-200/35 bg-[#080c16]/75 text-slate-100 hover:border-slate-100/75 hover:bg-[#0e1524]/85 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-200"
          >
            自动巡航
          </button>

          <button
            type="button"
            onClick={onOpenControls}
            className="px-5 py-3 text-sm tracking-[0.18em] font-normal border border-slate-200/15 bg-[#070a12]/65 text-slate-300 hover:text-slate-100 hover:border-slate-200/40 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-200"
          >
            操作说明
          </button>
        </div>
      </div>

      {/* Bottom single-line control hint */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400/85">
        <span className="tracking-wider">
          W/S 加减速 · A/D 偏航 · ↑/↓ 俯仰 · Q/E 横滚 · Shift 推进 · Esc 暂停
        </span>
        <span className="text-slate-500 whitespace-nowrap">支持桌面键盘与移动端触控</span>
      </div>
    </div>
  );
};
