import { GameMode, SectorInfo } from '../types/game';

export type CharacterId = 'lumo' | 'nianzhou' | 'unknown_civ';

export type DialogueEmotion = 'calm' | 'alert' | 'warm' | 'solemn';

export interface CharacterProfile {
  id: CharacterId;
  nameZh: string;
  nameEn: string;
  roleZh: string;
  gender: 'male' | 'female' | 'unknown';
  isHologram: boolean;
  isAlien?: boolean;
  avatarSrc: string;
  /** CSS object-position / transform framing tuned for headshot composition inside the portrait frame */
  avatarClassName: string;
  /** Optional fallback initials if avatar fails to load */
  fallbackInitial: string;
}

export interface DialogueLine {
  id?: string;
  speaker: CharacterId;
  text: string;
  /** Optional auto-advance duration in ms when sequence.autoAdvance is enabled */
  durationMs?: number;
  emotion?: DialogueEmotion;
}

/**
 * Supported event trigger nodes for narrative sequences.
 * Future story lines can bind to any of these triggers in `dialogueRegistry.ts`.
 */
export type DialogueTrigger =
  | { type: 'mode_enter'; mode: Exclude<GameMode, 'menu'> }
  | { type: 'sector_enter'; sector: SectorInfo['id'] }
  | { type: 'mothership_distance'; maxDistance: number }
  | { type: 'flight_elapsed'; seconds: number }
  | { type: 'speed_threshold'; minSpeed: number }
  | { type: 'custom'; eventId: string };

export interface DialogueSequence {
  id: string;
  title?: string;
  trigger: DialogueTrigger;
  /** Fire only once per flight session (defaults to true) */
  once?: boolean;
  /** Higher priority sequences cut ahead in the pending queue (defaults to 0) */
  priority?: number;
  /** Automatically advance lines after `durationMs` so players can keep flying hands-free (defaults to true) */
  autoAdvance?: boolean;
  lines: DialogueLine[];
}

export interface ActiveDialogueState {
  sequence: DialogueSequence;
  lineIndex: number;
  line: DialogueLine;
  totalLines: number;
}
