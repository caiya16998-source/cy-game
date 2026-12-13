import React from 'react';
import { Crosshair, Flame } from 'lucide-react';
import { EncounterStatus, GameMode } from '../types/game';

interface CombatHudProps {
  mode: GameMode;
  encounter: EncounterStatus;
  flightLocked: boolean;
  isTouchDevice?: boolean;
  onFireRedLaser: () => void;
  onFireMissile: () => void;
}

const SEGMENTS = Array.from({ length: 30 }, (_, idx) => idx);

export const CombatHud: React.FC<CombatHudProps> = React.memo(({
  mode,
  encounter,
  flightLocked,
  isTouchDevice = false,
  onFireRedLaser,
  onFireMissile,
}) => {
  if (mode === 'menu' || encounter.demoCompleted) return null;

  const showBossBar = encounter.phase === 'combat' || encounter.phase === 'enemy_dying';
  const showWeapons = encounter.phase === 'combat';
  const showDockPrompt = encounter.phase === 'idle' && encounter.dockInsideBubble && !flightLocked;
  const showYellowBubblePrompt = encounter.phase === 'yellow_bubble_wait' && !flightLocked;
  const showRetreatBubblePrompt = encounter.phase === 'retreat_bubble_wait' && !flightLocked;
  const showArmadaBanner = encounter.phase === 'armada_emergence';
  const showAutopilotBanner = encounter.autopilotActive && !showArmadaBanner;

  if (
    !showBossBar &&
    !showWeapons &&
    !showDockPrompt &&
    !showYellowBubblePrompt &&
    !showRetreatBubblePrompt &&
    !showArmadaBanner &&
    !showAutopilotBanner
  ) {
    return null;
  }

  const autopilotText =
    encounter.phase === 'formation_align'
      ? '先遣编队自动驾驶 · 正在校准阵位'
      : encounter.phase === 'formation_march'
        ? '先遣编队集体航行中 · 30 艘方舟子舰正向不明文明战舰推进'
        : encounter.phase === 'wormhole_align'
          ? '航向自动校准中 · 正在转向遥远幽暗星云方向'
          : encounter.phase === 'wormhole_dialogue'
            ? '姿态已锁定幽暗星云方向 · 正在接收舰队通讯'
            : encounter.phase === 'retreat_dialogue'
              ? '敌方主力舰队已列阵完毕 · 接收撤离指令'
              : '先遣编队已集体驻停 · 正在尝试建立深空通讯';

  const enemyDistKm = (encounter.enemyDistance / 100).toFixed(1);
  const yellowDistKm = (encounter.yellowBubbleDistance / 100).toFixed(1);
  const retreatDistKm = (encounter.retreatBubbleDistance / 100).toFixed(1);
  const laserReady = encounter.enemyAimed && encounter.redLaserCooldownRatio <= 0.01;
  const missileReady = encounter.enemyLockable && encounter.missileCooldownRatio <= 0.01;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none">
      {/* Top-Center: Autopilot Formation March / Dark Nebula Alignment Banner */}
      {showAutopilotBanner && (
        <div className="fixed top-4 sm:top-6 inset-x-0 flex justify-center px-4">
          <div className="border border-cyan-300/35 bg-[#060c18]/86 px-4 py-2 text-center">
            <div className="text-xs sm:text-sm tracking-[0.14em] text-cyan-100">
              {autopilotText}
            </div>
          </div>
        </div>
      )}

      {/* Top-Center: 68-Ship Alien Imperial Armada Emergence Warning (Ship Locked Facing Dark Nebula) */}
      {showArmadaBanner && (
        <div className="fixed top-4 sm:top-6 inset-x-0 flex justify-center px-4">
          <div className="w-full max-w-lg border border-violet-400/45 bg-[#0b0718]/88 px-4 py-2.5 text-center">
            <div className="text-xs sm:text-sm tracking-[0.16em] text-violet-100">
              幽暗星云深处异常 · 外星帝国主力舰队正在缓缓驶出（{encounter.armadaShipCount} 艘）
            </div>
            <div className="mt-1.5 h-[2px] w-full bg-violet-950/90 overflow-hidden">
              <div
                className="h-full bg-violet-400 origin-left transition-transform duration-150"
                style={{ transform: `scaleX(${Math.max(0.03, encounter.armadaEmergenceProgress)})` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Bottom-Center: Yellow Spatial Bubble #1 Guidance & Hold Progress (Dravok Fall Site) */}
      {showYellowBubblePrompt && (
        <div className="fixed bottom-16 sm:bottom-[4.5rem] inset-x-0 flex justify-center px-4">
          <div className="w-80 sm:w-96 border border-amber-400/50 bg-[#1a1306]/88 px-3.5 py-2.5 text-center">
            <div className="text-[11px] sm:text-xs tracking-[0.12em] text-amber-100">
              {encounter.yellowInsideBubble
                ? encounter.yellowHolding
                  ? `黄色空间气泡驻停校准中 · ${Math.round(encounter.yellowHoldProgress * 100)}%`
                  : '已进入黄色空间气泡 · 请减速驻停以扫描战场残留坐标'
                : `黑曜石驱逐舰陨落处出现黄色空间气泡 · 距离 ${yellowDistKm} km`}
            </div>
            {encounter.yellowInsideBubble && (
              <div className="mt-1.5 h-[2px] w-full bg-amber-950/90 overflow-hidden">
                <div
                  className="h-full bg-amber-400 origin-left transition-transform duration-75"
                  style={{ transform: `scaleX(${Math.max(0.03, encounter.yellowHoldProgress)})` }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bottom-Center: Retreat Yellow Spatial Bubble #2 Guidance & Hold Progress (Near Ark Mothership) */}
      {showRetreatBubblePrompt && (
        <div className="fixed bottom-16 sm:bottom-[4.5rem] inset-x-0 flex justify-center px-4">
          <div className="w-80 sm:w-96 border border-amber-400/55 bg-[#1c1306]/90 px-3.5 py-2.5 text-center">
            <div className="text-[11px] sm:text-xs tracking-[0.12em] text-amber-100">
              {encounter.retreatInsideBubble
                ? encounter.retreatHolding
                  ? `方舟母舰撤离气泡驻停中 · ${Math.round(encounter.retreatHoldProgress * 100)}%`
                  : '已抵达方舟母舰撤离黄色气泡 · 请减速驻停'
                : `紧急撤离 · 返回方舟母舰附近黄色气泡 · 距离 ${retreatDistKm} km`}
            </div>
            {encounter.retreatInsideBubble && (
              <div className="mt-1.5 h-[2px] w-full bg-amber-950/90 overflow-hidden">
                <div
                  className="h-full bg-amber-400 origin-left transition-transform duration-75"
                  style={{ transform: `scaleX(${Math.max(0.03, encounter.retreatHoldProgress)})` }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Top-Center: Dravok 30-Segment Health Bar & Fleet Survival Readout */}
      {showBossBar && (
        <div className="fixed top-4 sm:top-6 inset-x-0 flex justify-center px-4">
          <div className="w-full max-w-md border border-purple-400/35 bg-[#090714]/88 px-3.5 py-2.5">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-xs sm:text-sm font-medium tracking-[0.14em] text-purple-100 truncate">
                Dravok 级·黑曜石驱逐舰
              </span>
              <span className="font-telemetry text-xs text-purple-200 whitespace-nowrap shrink-0">
                {encounter.enemyHp}/{encounter.enemyMaxHp}
              </span>
            </div>

            {/* Strictly 30 discrete HP segments synchronized 1-to-1 with Ark friendly losses */}
            <div
              className="mt-2 grid gap-[2px]"
              style={{ gridTemplateColumns: 'repeat(30, minmax(0, 1fr))' }}
              role="progressbar"
              aria-label="敌方黑曜石驱逐舰生命值"
              aria-valuemin={0}
              aria-valuemax={encounter.enemyMaxHp}
              aria-valuenow={encounter.enemyHp}
            >
              {SEGMENTS.map((idx) => {
                const filled = idx < encounter.enemyHp;
                return (
                  <div
                    key={idx}
                    className={`h-2 transition-colors duration-150 ${
                      filled ? 'bg-fuchsia-500' : 'bg-slate-800/80'
                    }`}
                  />
                );
              })}
            </div>

            <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-300">
              <span className="font-telemetry">
                方舟编队存活 <span className="text-cyan-200">{encounter.arkAliveCount}/30</span>
              </span>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span className="font-telemetry text-slate-300">
                {encounter.phase === 'enemy_dying'
                  ? '敌舰核心破裂 · 正在坠毁'
                  : `敌舰距离 ${enemyDistKm} km`}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Bottom-Center: Blue Spatial Bubble Docking Hold Progress */}
      {showDockPrompt && (
        <div className="fixed bottom-16 sm:bottom-[4.5rem] inset-x-0 flex justify-center px-4">
          <div className="w-72 sm:w-80 border border-sky-400/45 bg-[#061124]/86 px-3.5 py-2 text-center">
            <div className="text-[11px] sm:text-xs tracking-[0.12em] text-sky-100">
              {encounter.dockHolding
                ? `蓝色空间气泡驻停校准中 · ${Math.round(encounter.dockHoldProgress * 100)}%`
                : '已进入蓝色空间气泡 · 减速驻停以汇入先遣编队'}
            </div>
            <div className="mt-1.5 h-[2px] w-full bg-sky-950/90 overflow-hidden">
              <div
                className="h-full bg-sky-400 origin-left transition-transform duration-75"
                style={{ transform: `scaleX(${Math.max(0.03, encounter.dockHoldProgress)})` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Bottom-Right: Dual Player Weapon Controls (Red Laser + Auto-Homing Missile) */}
      {showWeapons && (
        <div
          className={`fixed z-20 pointer-events-auto flex flex-col gap-2 ${
            isTouchDevice
              ? 'bottom-5 right-44 sm:bottom-6 sm:right-48'
              : 'bottom-20 right-4 sm:bottom-20 sm:right-6'
          }`}
        >
          {/* Weapon 1: Red Laser Button (distinct red styling, requires aiming at Dravok) */}
          <button
            type="button"
            onClick={onFireRedLaser}
            aria-label="发射红色激光 (J)"
            className={`relative overflow-hidden w-36 sm:w-40 px-3 py-2.5 border text-left transition-colors select-none cursor-pointer ${
              laserReady
                ? 'border-red-500/85 bg-[#310a10]/92 text-red-50 hover:bg-[#460f18]/95'
                : 'border-red-500/35 bg-[#19080c]/82 text-red-200/75 hover:border-red-400/55'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium tracking-[0.12em]">
                <Crosshair className="w-3.5 h-3.5 text-red-400" />
                <span>红色激光</span>
              </span>
              <span className="font-telemetry text-[10px] text-red-300/90">[J]</span>
            </div>
            <div className="mt-1 text-[10px] tracking-wider text-red-200/80">
              {encounter.enemyAimed ? '已瞄准敌舰 · 可开火' : '请将准星瞄准敌舰'}
            </div>
            {encounter.redLaserCooldownRatio > 0.01 && (
              <div
                className="absolute inset-x-0 bottom-0 h-[2px] bg-red-400/85 origin-left"
                style={{ transform: `scaleX(${1 - encounter.redLaserCooldownRatio})` }}
              />
            )}
          </button>

          {/* Weapon 2: Auto-Homing Missile Button (auto-locks Dravok anywhere in combat) */}
          <button
            type="button"
            onClick={onFireMissile}
            aria-label="发射自动追踪导弹 (K)"
            className={`relative overflow-hidden w-36 sm:w-40 px-3 py-2.5 border text-left transition-colors select-none cursor-pointer ${
              missileReady
                ? 'border-amber-400/80 bg-[#241508]/92 text-amber-50 hover:bg-[#38210d]/95'
                : 'border-amber-400/35 bg-[#160e07]/82 text-amber-200/75'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium tracking-[0.12em]">
                <Flame className="w-3.5 h-3.5 text-amber-400" />
                <span>追踪导弹</span>
              </span>
              <span className="font-telemetry text-[10px] text-amber-300/90">[K]</span>
            </div>
            <div className="mt-1 text-[10px] tracking-wider text-amber-200/80">
              {missileReady ? '自动锁定敌舰 · 就绪' : '导弹装填中...'}
            </div>
            {encounter.missileCooldownRatio > 0.01 && (
              <div
                className="absolute inset-x-0 bottom-0 h-[2px] bg-amber-400/85 origin-left"
                style={{ transform: `scaleX(${1 - encounter.missileCooldownRatio})` }}
              />
            )}
          </button>
        </div>
      )}
    </div>
  );
});

CombatHud.displayName = 'CombatHud';
