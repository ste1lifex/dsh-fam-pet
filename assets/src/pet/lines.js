// dsh-fam-pet —— 台词库
//
// 真正可编辑的台词在 **assets/lines.json**（不在这个文件里）：
//   · 改完刷新页面就生效，不用重新构建 —— 客户端启动时会以 no-store 拉一次
//     /dsh-fam/assets/lines.json，拉不到才退回打包进来的这份副本；
//   · 想先看人话版对照表，打开 docs/LINES.md（由 `node tools/lines-doc.mjs` 生成）；
//   · DSH 设置页里改过的池子存在 $DSH_HOME/.dshfam.json，优先级高于这里。
//
// 这个文件只负责：内置兜底副本、池名标题、按醉度阶段挑点击台词。

import BUILTIN_LINES from '../../lines.json' with { type: 'json' }
import { DIALOGUE_KEYS, normalizeDialogues } from '../shared/protocol.js'

export const BUILTIN = normalizeDialogues(BUILTIN_LINES)

/** 池名 → 中文标题（设置页与文档用）。 */
export const POOL_LABELS = {
  idle: '闲时（清醒）',
  think: '思考中（洗酒杯）',
  happy: '大获全胜',
  sad: '失手扫兴',
  drunk: '醉话（上头/烂醉）',
  lowBalance: '余额不足',
  credited: '硬币到账',
  peakTime: '峰价时段',
  valleyTime: '谷价时段',
  turnEnd: '一轮收杯',
  turnInterrupted: '被打断',
  error: '烈酒炸杯（出错）',
  compaction: '上下文压缩（吐出旧记忆）',
  toolSuccess: '酒诡奏效（工具成功）',
  toolFail: '酒诡失手（工具失败）',
  interact: '点击（通用）',
  interactSober: '点击（清醒 · Stage A）',
  interactTipsy: '点击（微醺 · Stage A+）',
  interactDrunk: '点击（上头 · Stage B）',
  interactWasted: '点击（烂醉 · Stage C）',
  blackout: '狂醉/呕心吐魂（Stage C 满醉）',
}

/** 池名 → 触发场景的一句话说明（写进 docs/LINES.md）。 */
export const POOL_HINTS = {
  idle: '闲着没事、清醒的时候在万魔殿吧台慢慢冒出来的话',
  think: '模型开始思考/推理时（她在吧台前洗乱玻璃小酒杯等你下注）',
  happy: '一轮干得漂亮（本轮顺利收尾、酒诡连成时穿插冒出）',
  sad: '出了岔子（失手扫兴、连环翻车时的吐槽）',
  drunk: '醉度到「上头」「烂醉」时的疯癫醉话',
  lowBalance: '余额跌破阈值（只播一次，恢复后重新武装）',
  credited: '余额上涨 / 从不足恢复（充值到账）',
  peakTime: '进入峰价时段（打烊前的高价烈酒）',
  valleyTime: '进入谷价时段（万魔殿畅饮时间）',
  turnEnd: '一轮对话正常结束（举杯收局）',
  turnInterrupted: '一轮被中断（用户打断、扫兴收场）',
  error: '宿主抛出的错误事件（烈酒炸杯 / 蜡烛熄灭）',
  compaction: '激活会话触发上下文压缩（随机播 Puke_01 / Puke_02）',
  toolSuccess: '单次工具调用成功（有节流）',
  toolFail: '单次工具调用失败（有节流）',
  interact: '点击桌宠时的通用池（和当前醉度阶段池合并抽取）',
  interactSober: '点击时：清醒（Stage A 优雅病娇）',
  interactTipsy: '点击时：微醺（Stage A+ 脸红粘人）',
  interactDrunk: '点击时：上头（Stage B 亢奋打破规则）',
  interactWasted: '点击时：烂醉（Stage C 歪头失焦、疯言疯语）',
  blackout: '醉度拉满进入狂醉（Stage C 呕心吐魂、画风彻底崩坏）',
}

/** 醉度等级 0..4 → 点击用的阶段池（与 DRUNK_STAGES 一一对齐）。 */
export const INTERACT_BY_LEVEL = [
  'interactSober',   // 0 清醒
  'interactTipsy',   // 1 微醺
  'interactDrunk',   // 2 上头
  'interactWasted',  // 3 烂醉
  'blackout',        // 4 狂醉/呕心吐魂
]

export { DIALOGUE_KEYS }

/** 把「内置 / 远程 / 设置页」三份台词合成一份，后面的覆盖前面的。 */
export function mergeLines(...sources) {
  const out = {}
  for (const src of sources) {
    if (!src || typeof src !== 'object') continue
    Object.assign(out, normalizeDialogues(src))
  }
  return out
}
