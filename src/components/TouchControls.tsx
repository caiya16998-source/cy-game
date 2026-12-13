import React, { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Pause } from 'lucide-react';
import { ControlState, GameMode } from '../types/game';

interface TouchControlsProps {
  mode: GameMode;
  rotatedLandscape?: boolean;
  onControlPatch: (patch: Partial<ControlState>) => void;
  onTogglePause: () => void;
}

/**
 * Translucent mobile/tablet virtual flight joystick (left) and thrust/brake/pause buttons (right).
 * Designed to stay completely out of the central 3D sightline in both native and auto-rotated landscape.
 */
export const TouchControls: React.FC<TouchControlsProps> = React.memo(({
  mode,
  rotatedLandscape = false,
  onControlPatch,
  onTogglePause,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  if (mode !== 'free') {
    return null;
  }

  const maxRadius = 42;

  const updateStick = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const rawDx = clientX - cx;
    const rawDy = clientY - cy;
    // When stage is CSS-rotated 90deg clockwise, local +X aligns with physical +Y and local +Y with physical -X
    let dx = rotatedLandscape ? rawDy : rawDx;
    let dy = rotatedLandscape ? -rawDx : rawDy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    setKnobOffset({ x: dx, y: dy });
    onControlPatch({
      joyX: dx / maxRadius,
      joyY: dy / maxRadius,
    });
  };

  const resetStick = () => {
    pointerIdRef.current = null;
    setKnobOffset({ x: 0, y: 0 });
    onControlPatch({ joyX: 0, joyY: 0 });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    pointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateStick(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    updateStick(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    resetStick();
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-20 pointer-events-none flex items-end justify-between px-5 pb-4 sm:px-8 sm:pb-6">
      {/* Left Virtual Direction Joystick */}
      <div
        ref={padRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="pointer-events-auto relative w-28 h-28 rounded-full border border-slate-200/25 bg-[#070b14]/55 flex items-center justify-center touch-none"
        aria-label="飞行方向虚拟摇杆"
      >
        <div className="absolute inset-3 rounded-full border border-slate-200/10" />
        <div
          className="w-11 h-11 rounded-full border border-slate-200/55 bg-slate-200/20"
          style={{
            transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
          }}
        />
      </div>

      {/* Right Thrust / Brake / Pause Controls */}
      <div className="pointer-events-auto flex flex-col items-end gap-2.5">
        <button
          type="button"
          onClick={onTogglePause}
          aria-label="暂停"
          className="w-11 h-11 rounded-full border border-slate-200/25 bg-[#070b14]/65 text-slate-200 flex items-center justify-center active:bg-slate-200/20"
        >
          <Pause className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              onControlPatch({ throttleDown: true, brake: true });
            }}
            onPointerUp={() => onControlPatch({ throttleDown: false, brake: false })}
            onPointerCancel={() => onControlPatch({ throttleDown: false, brake: false })}
            onPointerLeave={() => onControlPatch({ throttleDown: false, brake: false })}
            className="w-14 h-14 rounded-full border border-slate-200/25 bg-[#070b14]/65 text-slate-200 flex flex-col items-center justify-center gap-0.5 text-[11px] active:bg-slate-200/20 touch-none"
          >
            <ArrowDown className="w-4 h-4" />
            <span>减速</span>
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              onControlPatch({ throttleUp: true, boost: true });
            }}
            onPointerUp={() => onControlPatch({ throttleUp: false, boost: false })}
            onPointerCancel={() => onControlPatch({ throttleUp: false, boost: false })}
            onPointerLeave={() => onControlPatch({ throttleUp: false, boost: false })}
            className="w-16 h-16 rounded-full border border-slate-100/40 bg-slate-200/15 text-slate-50 flex flex-col items-center justify-center gap-0.5 text-xs active:bg-slate-200/30 touch-none"
          >
            <ArrowUp className="w-4 h-4" />
            <span>加速</span>
          </button>
        </div>
      </div>
    </div>
  );
});

TouchControls.displayName = 'TouchControls';
