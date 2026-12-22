import guides from './guides.json'
export type Guide = typeof guides[number]
export const missing = '查不到适用的指南，请向当地社保卡服务机构核实。'

// 只接受已知问法，未知地区和额外诉求均不回退到默认地区。
export function search(question: string, rows: Guide[]) {
  const q = question.replace(/[\s，。？?,！!]/g, '').replace('社会保障卡','社保卡')
  const regions = [...q.matchAll(/(北京|上海)市?/g)]
  if (regions.length > 1 || !q.includes('社保卡')) return []
  const region = regions[0]?.[1] ?? '北京'
  const intent = q.replace(/怎么办$/, "").replace(/北京市?|上海市?|社保卡|请问|我的|我在|我|的|怎么|如何|办理|需要|申请|了|想|要|呢|能|吗/g,'')
  if (!intent) return []
  return rows.filter(row => {
    if (row.region !== region) return false
    // 同一条指南的关键词须覆盖整个剩余诉求，避免混合事项误答。
    const words = row.keywords.split('|').sort((a,b) => b.length-a.length)
    return words.reduce((rest,word) => rest.replaceAll(word,''),intent) === ''
  })
}
export function grounded(id: string, hits: Guide[]) {
  const guide = hits.find(row => row.id === id)
  if (!guide) return {answer: missing, sources: []}
  const {region,title,source,body} = guide
  return {answer: `【${region} · 模拟指南】${body}`, sources: [{id,region,title,source}]}
}

