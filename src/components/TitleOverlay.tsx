import React from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { QualityLevel } from '../types/game';

interface TitleOverlayProps {
  audioEnabled: boolean;
  quality: QualityLevel;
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

export const TitleOverlay: React.FC<TitleOverlayProps> = React.memo(({
  audioEnabled,
  quality,
  onStartFreeFlight,
  onOpenControls,
  onToggleAudio,
  onChangeQuality,
}) => {
  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between px-5 py-4 sm:p-8 md:p-14 pointer-events-none overflow-y-auto">
      {/* Subtle left-edge contrast scrim so typography stays crisp against nebula without dulling the 3D center */}
      <div
        className="fixed inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(4, 6, 11, 0.72) 0%, rgba(4, 6, 11, 0.28) 42%, rgba(4, 6, 11, 0.0) 72%)',
        }}
      />

      {/* Top quiet utility bar */}
      <div className="relative z-10 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 text-xs tracking-[0.22em] text-slate-400">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="text-slate-300 shrink-0">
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

      {/* Main Title Lockup & Actions */}
      <div className="relative z-10 max-w-lg my-auto py-2 pointer-events-auto">
        <div className="w-12 h-px bg-slate-300/45 mb-3 sm:mb-5" />

        <h1 className="text-2xl sm:text-4xl md:text-5xl font-light tracking-[0.14em] text-slate-50 leading-tight [text-wrap:balance]">
          末日方舟：序章
        </h1>

        <p className="mt-2 sm:mt-3 font-display-en text-xs sm:text-base tracking-[0.34em] text-slate-300/85 font-medium">
          THE ARK: PROLOGUE
        </p>

        <p className="mt-3 sm:mt-5 text-xs sm:text-sm text-slate-300/75 leading-relaxed max-w-md font-light">
          驾驶哑光黑灰色的方舟子舰从蔚蓝地球启航，穿越广袤陨石带与黑洞时空通道，抵达深空彼岸的方舟母舰集结区。
        </p>

        <div className="mt-5 sm:mt-8 flex flex-row items-center gap-3">
          <button
            type="button"
            onClick={onStartFreeFlight}
            className="px-6 py-2.5 sm:px-7 sm:py-3 text-sm tracking-[0.2em] font-medium bg-slate-100 text-[#05080f] hover:bg-white transition-colors whitespace-nowrap cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-200"
          >
            开始游戏
          </button>

          <button
            type="button"
            onClick={onOpenControls}
            className="px-5 py-2.5 sm:py-3 text-sm tracking-[0.18em] font-normal border border-slate-200/25 bg-[#080c16]/75 text-slate-200 hover:text-slate-50 hover:border-slate-200/55 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-200"
          >
            操作说明
          </button>
        </div>
      </div>

      {/* Bottom single-line control hint */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 text-[11px] sm:text-xs text-slate-400/85 shrink-0">
        <span className="tracking-wider">
          W/S 加减速 · A/D 偏航 · ↑/↓ 俯仰 · Q/E 横滚 · Shift 推进 · Esc 暂停
        </span>
        <span className="text-slate-500 whitespace-nowrap">支持桌面键盘与移动端横屏触控</span>
      </div>
    </div>
  );
});

TitleOverlay.displayName = 'TitleOverlay';
