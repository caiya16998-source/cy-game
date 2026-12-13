import { DialogueSequence } from './types';

/**
 * Central Story & Event-Node Dialogue Registry.
 *
 * Supported trigger types:
 *  - { type: 'mode_enter', mode: 'free' }
 *  - { type: 'sector_enter', sector: 'earth' | 'asteroids' | 'blackhole' | 'spacetime' | 'deep_cosmos' | 'mothership' }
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

// =============================================================================
// 剧情任务：遭遇 Dravok 级·黑曜石驱逐舰 — 全部固定对白节点
// =============================================================================

/** 一、蓝色空间气泡驻停触发对白 */
export const ENCOUNTER_DOCK_SEQUENCE: DialogueSequence = {
  id: 'encounter_dock_trigger',
  title: '先遣队集结指令',
  trigger: { type: 'custom', eventId: 'encounter_dock_trigger' },
  once: true,
  priority: 95,
  autoAdvance: true,
  lines: [
    {
      id: 'enc-dock-1',
      speaker: 'nianzhou',
      text: '暂时没空带你参观母舰，远处发现不明文明飞行物，请你跟随先遣队一同前去了解对方意图。',
      durationMs: 6200,
      emotion: 'alert',
    },
    {
      id: 'enc-dock-2',
      speaker: 'lumo',
      text: '......好吧',
      durationMs: 3200,
      emotion: 'solemn',
    },
  ],
};

/** 三、首次通讯：方舟文明尝试联系不明文明 */
export const ENCOUNTER_COMMS_1_SEQUENCE: DialogueSequence = {
  id: 'encounter_comms_1',
  title: '首次深空通讯',
  trigger: { type: 'custom', eventId: 'encounter_comms_1' },
  once: true,
  priority: 96,
  autoAdvance: true,
  lines: [
    {
      id: 'enc-comms-1a',
      speaker: 'nianzhou',
      text: '我方是方舟文明，你方请回复，明确意图。',
      durationMs: 4800,
      emotion: 'calm',
    },
    {
      id: 'enc-comms-1b',
      speaker: 'unknown_civ',
      text: '......',
      durationMs: 3200,
      emotion: 'solemn',
    },
  ],
};

/** 三、二次通讯：话音刚落敌方立即开火 */
export const ENCOUNTER_COMMS_2_SEQUENCE: DialogueSequence = {
  id: 'encounter_comms_2',
  title: '二次深空通讯',
  trigger: { type: 'custom', eventId: 'encounter_comms_2' },
  once: true,
  priority: 97,
  autoAdvance: true,
  lines: [
    {
      id: 'enc-comms-2a',
      speaker: 'nianzhou',
      text: '我方是方舟文明，再次请求确认你方意图。',
      durationMs: 4600,
      emotion: 'alert',
    },
  ],
};

/** 七、战斗节点一：剩余15艘方舟子舰（包含陆墨） */
export const ENCOUNTER_COMBAT_15_SEQUENCE: DialogueSequence = {
  id: 'encounter_combat_15',
  title: '战损过半提醒',
  trigger: { type: 'custom', eventId: 'encounter_combat_15' },
  once: true,
  priority: 85,
  autoAdvance: true,
  lines: [
    {
      id: 'enc-c15-1',
      speaker: 'nianzhou',
      text: '敌人很强，请坚持住...',
      durationMs: 4500,
      emotion: 'alert',
    },
  ],
};

/** 七、战斗节点二：剩余2艘方舟子舰（包含陆墨） */
export const ENCOUNTER_COMBAT_2_SEQUENCE: DialogueSequence = {
  id: 'encounter_combat_2',
  title: '撤离警告',
  trigger: { type: 'custom', eventId: 'encounter_combat_2' },
  once: true,
  priority: 90,
  autoAdvance: true,
  lines: [
    {
      id: 'enc-c2-1',
      speaker: 'nianzhou',
      text: '敌人太难缠了，请你注意安全，实在不行赶紧撤离战斗。',
      durationMs: 5400,
      emotion: 'alert',
    },
  ],
};

/** 七、战斗结局对白：敌方彻底毁灭后触发 */
export const ENCOUNTER_ENDING_SEQUENCE: DialogueSequence = {
  id: 'encounter_ending',
  title: '战后余波',
  trigger: { type: 'custom', eventId: 'encounter_ending' },
  once: true,
  priority: 99,
  autoAdvance: true,
  lines: [
    {
      id: 'enc-end-1',
      speaker: 'nianzhou',
      text: '总算...',
      durationMs: 3600,
      emotion: 'solemn',
    },
    {
      id: 'enc-end-2',
      speaker: 'lumo',
      text: '这是什么鬼，这么强悍',
      durationMs: 4800,
      emotion: 'solemn',
    },
  ],
};

/** 八、黑曜石驱逐舰陨落处黄色气泡驻停后，面向虫洞触发对白，话音刚落外星帝国舰队自虫洞缓缓驶出 */
export const ENCOUNTER_WORMHOLE_ARMADA_SEQUENCE: DialogueSequence = {
  id: 'encounter_wormhole_armada',
  title: '深空虫洞异变',
  trigger: { type: 'custom', eventId: 'encounter_wormhole_armada' },
  once: true,
  priority: 100,
  autoAdvance: true,
  lines: [
    {
      id: 'enc-armada-1',
      speaker: 'nianzhou',
      text: '对方实力太强了，还不清楚对方目的就损失了20多艘舰船......',
      durationMs: 5600,
      emotion: 'solemn',
    },
    {
      id: 'enc-armada-2',
      speaker: 'lumo',
      text: '...我刚来到深空，就这么方式欢迎我么......',
      durationMs: 4800,
      emotion: 'solemn',
    },
  ],
};

/** 九、外星帝国34艘主力舰队列阵完毕后触发撤退指令，话音结束后解除飞船锁定 */
export const ENCOUNTER_RETREAT_ORDER_SEQUENCE: DialogueSequence = {
  id: 'encounter_retreat_order',
  title: '紧急撤离指令',
  trigger: { type: 'custom', eventId: 'encounter_retreat_order' },
  once: true,
  priority: 100,
  autoAdvance: true,
  lines: [
    {
      id: 'enc-retreat-1',
      speaker: 'nianzhou',
      text: '......你还在等什么，赶紧撤。',
      durationMs: 4200,
      emotion: 'alert',
    },
    {
      id: 'enc-retreat-2',
      speaker: 'lumo',
      text: '......',
      durationMs: 2600,
      emotion: 'solemn',
    },
  ],
};


