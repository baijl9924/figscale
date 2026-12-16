/** 生成短随机 id（仅本地使用，无任何网络交互） */
export function uid(prefix = 'id'): string {
  const a = Math.random().toString(36).slice(2, 9)
  const b = Date.now().toString(36).slice(-4)
  return `${prefix}_${a}${b}`
}

/** 面板标号：0 -> a, 25 -> z, 26 -> aa, 27 -> ab ... */
export function panelLabel(index: number): string {
  let n = index
  let out = ''
  do {
    out = String.fromCharCode(97 + (n % 26)) + out
    n = Math.floor(n / 26) - 1
  } while (n >= 0)
  return out
}

/** 让浏览器有机会重绘（用于长任务之间刷新 loading 状态） */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}
