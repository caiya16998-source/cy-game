import { DialogueSequence } from './types';

/**
 * Central Story & Event-Node Dialogue Registry.
 *
 * Supported trigger types:
 *  - { type: 'mode_enter', mode: 'free' }
 *  - { type: 'sector_enter', sector: 'earth' | 'asteroids' | 'blackhole' | 'spacetime' | 'azure_planet' | 'mothership' }
 *  - { type: 'mothership_distance', maxDistance: 1200 }
 *  - { type: 'flight_elapsed', seconds: 8 }
 *  - { type: 'speed_threshold', minSpeed: 95 }
 *  - { type: 'custom', eventId: 'red_anomaly_story' }
 */
export const DIALOGUE_SEQUENCES: DialogueSequence[] = [];

/**
 * Opening Guided Dialogue played while the Ark Sub-Ship is stationed at rest beside Earth.
 * Flight controls unlock immediately after these 4 lines finish (or are skipped).
 */
export const INTRO_DEPARTURE_SEQUENCE: DialogueSequence = {
  id: 'intro_departure',
  title: '启航指令',
  trigger: { type: 'mode_enter', mode: 'free' },
  once: true,
  priority: 100,
  autoAdvance: true,
  lines: [
    {
      id: 'intro-1',
      speaker: 'nianzhou',
      text: '现在你已进入了驾驶模式，请你赶到母舰区域，我们在等你。',
      durationMs: 5200,
      emotion: 'calm',
    },
    {
      id: 'intro-2',
      speaker: 'lumo',
      text: '等我，等我干什么',
      durationMs: 4000,
      emotion: 'solemn',
    },
    {
      id: 'intro-3',
      speaker: 'nianzhou',
      text: '来吧，来了你就知道了...',
      durationMs: 4200,
      emotion: 'calm',
    },
    {
      id: 'intro-4',
      speaker: 'lumo',
      text: '再见了，地球...',
      durationMs: 4200,
      emotion: 'calm',
    },
  ],
};

/**
 * Sustained Wrong-Way / Off-Course Navigation Reminder by 念舟.
 * Uses autoAdvance = false so it stays visible while off-course and auto-dismisses
 * the moment the player returns to the correct direction.
 */
export const WRONG_DIRECTION_SEQUENCE: DialogueSequence = {
  id: '__wrong_direction__',
  title: '航向偏离提醒',
  trigger: { type: 'custom', eventId: 'wrong_direction' },
  once: false,
  priority: 5,
  autoAdvance: false,
  lines: [
    {
      id: 'wrong-dir-1',
      speaker: 'nianzhou',
      text: '别磨蹭了，赶紧',
      emotion: 'alert',
    },
  ],
};

/**
 * Extensible Red Spherical Anomaly Story Hook (triggered once when decelerating & hovering
 * inside the mysterious dark-red sphere). Replace or expand lines/events here for future
 * cutscenes, branching missions, or video playback.
 */
export const RED_ANOMALY_STORY_SEQUENCE: DialogueSequence = {
  id: 'red_anomaly_story',
  title: '未知红色空间异常信号',
  trigger: { type: 'custom', eventId: 'red_anomaly_story' },
  once: true,
  priority: 40,
  autoAdvance: true,
  lines: [
    {
      id: 'red-anomaly-1',
      speaker: 'nianzhou',
      text: '检测到高密度暗红空间残响……你竟然停在这里了。先记录下这组频段，后续再深入解析。',
      durationMs: 6200,
      emotion: 'alert',
    },
    {
      id: 'red-anomaly-2',
      speaker: 'lumo',
      text: '这片红色力场不像是自然天体。坐标已锁定，先继续赶往方舟母舰。',
      durationMs: 5600,
      emotion: 'solemn',
    },
  ],
};

/**
 * On-demand comms preview sequence triggered only via the HUD "通讯" button.
 */
export const COMMS_PREVIEW_SEQUENCE: DialogueSequence = {
  id: '__comms_preview__',
  title: '舰内通讯链路自检',
  trigger: { type: 'custom', eventId: 'comms_preview' },
  once: false,
  autoAdvance: true,
  lines: [
    {
      id: 'preview-1',
      speaker: 'nianzhou',
      text: '方舟全息通讯链路运行正常。陆墨，前方航路已标定，沿深空航道直抵方舟母舰即可。',
      durationMs: 6000,
      emotion: 'calm',
    },
    {
      id: 'preview-2',
      speaker: 'lumo',
      text: '收到，念舟。推进系统与导航姿态稳定，继续航行。',
      durationMs: 5200,
      emotion: 'calm',
    },
  ],
};
