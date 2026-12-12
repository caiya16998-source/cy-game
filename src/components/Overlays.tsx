import React from 'react';
import { X } from 'lucide-react';
import { GameMode, QualityLevel } from '../types/game';

interface PauseModalProps {
  mode: GameMode;
  audioEnabled: boolean;
  quality: QualityLevel;
  onResume: () => void;
  onSwitchMode: (mode: 'cruise' | 'free') => void;
  onResetShip: () => void;
  onToggleAudio: () => void;
  onChangeQuality: (q: QualityLevel) => void;
  onOpenControls: () => void;
  onReturnMenu: () => void;
}

const QUALITY_TEXT: Record<QualityLevel, string> = {
  low: '低画质',
  medium: '中画质',
  high: '高画质',
};

export const PauseModal: React.FC<PauseModalProps> = ({
  mode,
  audioEnabled,
  quality,
  onResume,
  onSwitchMode,
  onResetShip,
  onToggleAudio,
  onChangeQuality,
  onOpenControls,
  onReturnMenu,
}) => {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#04060b]/80 p-4">
      <div className="w-full max-w-sm border border-slate-200/20 bg-[#080c15]/95 p-6 sm:p-8 text-slate-100">
        <div className="flex items-center justify-between border-b border-slate-200/15 pb-4">
          <div>
            <h2 className="text-lg font-normal tracking-[0.2em]">航行暂停</h2>
            <p className="mt-0.5 font-display-en text-xs tracking-[0.26em] text-slate-400">FLIGHT PAUSED</p>
          </div>
          <button
            type="button"
            onClick={onResume}
            aria-label="继续航行"
            className="p-1.5 text-slate-400 hover:text-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-2.5 text-sm tracking-[0.2em] bg-slate-100 text-[#05080f] font-medium hover:bg-white transition-colors cursor-pointer"
          >
            继续航行
          </button>

          <button
            type="button"
            onClick={() => {
              onSwitchMode(mode === 'cruise' ? 'free' : 'cruise');
              onResume();
            }}
            className="w-full py-2.5 text-sm tracking-[0.16em] border border-slate-200/25 bg-[#0d1322] hover:border-slate-200/55 transition-colors cursor-pointer"
          >
            {mode === 'cruise' ? '切换为自由飞行' : '切换为电影自动巡航'}
          </button>

          <button
            type="button"
            onClick={() => {
              onResetShip();
              onResume();
            }}
            className="w-full py-2.5 text-sm tracking-[0.16em] border border-slate-200/15 text-slate-200 hover:border-slate-200/40 transition-colors cursor-pointer"
          >
            重置飞船与镜头位置 (R)
          </button>

          <button
            type="button"
            onClick={onOpenControls}
            className="w-full py-2.5 text-sm tracking-[0.16em] border border-slate-200/15 text-slate-200 hover:border-slate-200/40 transition-colors cursor-pointer"
          >
            操作说明
          </button>
        </div>

        {/* Quality & Sound Settings */}
        <div className="mt-6 pt-5 border-t border-slate-200/15 space-y-3.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">渲染画质</span>
            <div className="flex border border-slate-200/20">
              {(['low', 'medium', 'high'] as QualityLevel[]).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => onChangeQuality(q)}
                  className={`px-2.5 py-1 transition-colors cursor-pointer ${
                    quality === q ? 'bg-slate-200/20 text-slate-50' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {QUALITY_TEXT[q]}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-slate-400">环境音与音乐</span>
            <button
              type="button"
              onClick={onToggleAudio}
              className="px-3 py-1 border border-slate-200/20 text-slate-200 hover:border-slate-200/50 transition-colors cursor-pointer"
            >
              {audioEnabled ? '已开启' : '已关闭'}
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={onReturnMenu}
          className="mt-6 w-full py-2 text-xs tracking-[0.18em] text-slate-400 hover:text-slate-100 border-t border-slate-200/10 pt-4 transition-colors cursor-pointer"
        >
          返回主菜单
        </button>
      </div>
    </div>
  );
};

interface ControlsModalProps {
  onClose: () => void;
}

const KEY_BINDINGS: Array<[string, string]> = [
  ['W / S', '巡航加速 / 减速'],
  ['A / D', '向左 / 向右偏航转向'],
  ['↑ / ↓', '机头上仰 / 俯冲'],
  ['Q / E', '向左 / 向右横滚'],
  ['Shift', '短时推进加速'],
  ['Space', '平稳减速制动'],
  ['R', '重置飞船与镜头位置'],
  ['Esc', '暂停 / 恢复航行'],
];

export const ControlsModal: React.FC<ControlsModalProps> = ({ onClose }) => {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#04060b]/85 p-4">
      <div className="w-full max-w-md border border-slate-200/20 bg-[#080c15]/95 p-6 sm:p-8 text-slate-100">
        <div className="flex items-center justify-between border-b border-slate-200/15 pb-4">
          <div>
            <h2 className="text-lg font-normal tracking-[0.2em]">操作说明</h2>
            <p className="mt-0.5 font-display-en text-xs tracking-[0.24em] text-slate-400">FLIGHT CONTROLS</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭操作说明"
            className="p-1.5 text-slate-400 hover:text-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-5">
          <h3 className="text-xs tracking-[0.18em] text-slate-400 mb-3">桌面端键盘驾驶</h3>
          <div className="divide-y divide-slate-200/10 border-y border-slate-200/10 text-sm">
            {KEY_BINDINGS.map(([keyLabel, desc]) => (
              <div key={keyLabel} className="flex items-center justify-between py-2">
                <span className="font-telemetry text-xs text-slate-200">{keyLabel}</span>
                <span className="text-slate-300 text-xs sm:text-sm">{desc}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-5">
          <h3 className="text-xs tracking-[0.18em] text-slate-400 mb-2">移动端触控</h3>
          <p className="text-xs leading-relaxed text-slate-300/85">
            进入自由飞行模式后，左下角虚拟摇杆控制飞行方向（偏航与俯仰），右下角提供加速、减速与暂停按钮。推荐横屏体验，竖屏亦可正常操作。
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-6 w-full py-2.5 text-sm tracking-[0.2em] bg-slate-100 text-[#05080f] font-medium hover:bg-white transition-colors cursor-pointer"
        >
          我知道了
        </button>
      </div>
    </div>
  );
};

interface WebGLFallbackProps {
  reason: string;
}

export const WebGLFallback: React.FC<WebGLFallbackProps> = ({ reason }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060b] p-6 text-center">
    <div className="max-w-md border border-slate-200/20 bg-[#080c15] p-8">
      <h1 className="text-xl tracking-[0.18em] text-slate-100">末日方舟：深空巡航</h1>
      <p className="mt-2 font-display-en text-xs tracking-[0.28em] text-slate-400">
        THE ARK: DEEP SPACE CRUISE
      </p>
      <p className="mt-6 text-sm text-slate-300 leading-relaxed">{reason}</p>
      <p className="mt-4 text-xs text-slate-400">
        建议使用最新版本的 Chrome、Edge、Safari 或 Firefox 浏览器，并在系统设置中开启硬件加速。
      </p>
    </div>
  </div>
);
