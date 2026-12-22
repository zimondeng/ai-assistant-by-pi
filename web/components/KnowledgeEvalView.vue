<script setup lang="ts">
import { computed } from 'vue'
import type { EvalReport, Guide } from '../types'
import AppIcon from './AppIcon.vue'

const props = defineProps<{
  guides: Guide[]
  evalReport: EvalReport
  loadingGuides: boolean
  loadingEval: boolean
}>()

const emit = defineEmits<{
  replay: [question: string]
  refresh: []
}>()

const evalTimeText = computed(() => {
  if (!props.evalReport.exists || !props.evalReport.startTime) return '—'
  return new Date(props.evalReport.startTime).toLocaleString('zh-CN', { hour12: false })
})

function sampleQuestionFor(guide: Guide) {
  if (guide.id === 'bj-replace') return '社保卡丢了怎么补办？'
  if (guide.id === 'bj-unlock') return '北京社保卡怎么解除挂失？'
  if (guide.id === 'sh-replace') return '上海市社保卡怎么补办？'
  if (guide.id === 'sh-damaged') return '上海社保卡损坏怎么换卡？'
  return `${guide.region}${guide.title}怎么办理？`
}
</script>

<template>
  <div class="page-scroll">
    <div class="page-inner">
      <div class="page-head">
        <div>
          <h2>知识库与离线评测</h2>
          <p class="page-desc">实时读取本地 MySQL 样例指南与 <span class="mono">vitest-evals</span> 黄金题评测快照，点击可一键重放到咨询台。</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" @click="emit('refresh')">
          <AppIcon name="refresh" :size="14" />
          刷新数据
        </button>
      </div>

      <section class="card-block">
        <div class="block-head">
          <div class="block-title">
            <AppIcon name="database" :size="16" class="title-icon" />
            <h3>MySQL 知识库（<span class="mono">knowledge</span>）</h3>
          </div>
          <span class="badge badge-neutral tabular">{{ guides.length }} 条模拟指南</span>
        </div>

        <div v-if="loadingGuides" class="table-empty">正在读取本地知识库…</div>
        <div v-else-if="!guides.length" class="table-empty">未读取到指南数据，请确认本地 MySQL（<span class="mono">pi_demo</span>）已启动并初始化。</div>
        <div v-else class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>地区</th>
                <th>标题与正文</th>
                <th>触发关键词</th>
                <th>来源</th>
                <th class="col-action">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="g in guides" :key="g.id">
                <td class="mono id-cell">{{ g.id }}</td>
                <td><span class="region-tag">{{ g.region }}</span></td>
                <td class="body-cell">
                  <div class="row-title">{{ g.title }}</div>
                  <div class="row-body">{{ g.body }}</div>
                </td>
                <td class="kw-cell">
                  <div class="kw-list">
                    <span v-for="kw in g.keywords.split('|')" :key="kw" class="kw-pill">{{ kw }}</span>
                  </div>
                </td>
                <td class="muted-cell">{{ g.source }}</td>
                <td class="col-action">
                  <button type="button" class="btn btn-secondary btn-sm" @click="emit('replay', sampleQuestionFor(g))">
                    <AppIcon name="play" :size="12" />
                    试问
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="card-block">
        <div class="block-head">
          <div class="block-title">
            <AppIcon name="shield" :size="16" class="title-icon" />
            <h3>离线黄金评测快照（<span class="mono">reports/local/eval.json</span>）</h3>
          </div>
          <div v-if="evalReport.exists" class="eval-summary-pills">
            <span class="badge badge-neutral tabular">共 {{ evalReport.numTotalTests }} 题</span>
            <span class="badge badge-ok tabular">通过 {{ evalReport.numPassedTests }}</span>
            <span :class="['badge tabular', evalReport.numFailedTests ? 'badge-err' : 'badge-neutral']">
              失败 {{ evalReport.numFailedTests }}
            </span>
          </div>
        </div>

        <div v-if="loadingEval" class="table-empty">正在读取评测报告…</div>
        <div v-else-if="!evalReport.exists" class="table-empty">
          尚未找到 <span class="mono">reports/local/eval.json</span>，可在仓库根目录执行 <span class="mono">npm run eval</span> 生成。
        </div>
        <template v-else>
          <p class="eval-note">
            最近运行时间：<span class="mono tabular">{{ evalTimeText }}</span>。评测固定走离线 <span class="mono">fauxProvider</span> 与独立测试库 <span class="mono">pi_demo_test</span>，验证来源绑定、地区隔离与无依据拒答。
          </p>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>用例问题</th>
                  <th>评测套件</th>
                  <th>结果</th>
                  <th class="col-num">耗时</th>
                  <th class="col-action">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="c in evalReport.cases" :key="c.suite + c.title">
                  <td class="question-cell">{{ c.title }}</td>
                  <td class="muted-cell">{{ c.suite }}</td>
                  <td>
                    <span :class="['badge', c.status === 'passed' ? 'badge-ok' : 'badge-err']">
                      {{ c.status === 'passed' ? '通过' : c.status }}
                    </span>
                  </td>
                  <td class="col-num mono">{{ c.durationMs }} ms</td>
                  <td class="col-action">
                    <button type="button" class="btn btn-secondary btn-sm" @click="emit('replay', c.title)">
                      <AppIcon name="play" :size="12" />
                      重放
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </section>
    </div>
  </div>
</template>

<style scoped>
.page-scroll {
  height: 100%;
  overflow-y: auto;
  padding: 24px 28px 40px;
}

.page-inner {
  max-width: 1120px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.page-head h2 {
  margin: 0;
  font-size: 20px;
  font-weight: 650;
  letter-spacing: -0.015em;
}

.page-desc {
  margin: 4px 0 0;
  font-size: 13.5px;
  color: var(--ink-muted);
}

.card-block {
  background: var(--bg-surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  overflow: hidden;
}

.block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding: 14px 18px;
  border-bottom: 1px solid var(--line-soft);
}

.block-title {
  display: flex;
  align-items: center;
  gap: 8px;
}

.title-icon {
  color: var(--accent);
}

.block-head h3 {
  margin: 0;
  font-size: 14.5px;
  font-weight: 600;
}

.eval-summary-pills {
  display: flex;
  align-items: center;
  gap: 6px;
}

.eval-note {
  margin: 0;
  padding: 10px 18px;
  font-size: 12.5px;
  color: var(--ink-muted);
  background: var(--bg-subtle);
  border-bottom: 1px solid var(--line-soft);
}

.table-empty {
  padding: 28px 18px;
  font-size: 13px;
  color: var(--ink-muted);
  text-align: center;
}

.table-wrap {
  overflow-x: auto;
}

.data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.data-table th {
  text-align: left;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-muted);
  padding: 10px 16px;
  background: var(--bg-subtle);
  border-bottom: 1px solid var(--line-soft);
  white-space: nowrap;
}

.data-table td {
  padding: 12px 16px;
  border-bottom: 1px solid var(--line-soft);
  vertical-align: top;
}

.data-table tbody tr:last-child td {
  border-bottom: 0;
}

.data-table tbody tr:hover {
  background: #f9fbfc;
}

.id-cell {
  white-space: nowrap;
  font-size: 12.5px;
  color: var(--accent-ink);
}

.region-tag {
  display: inline-block;
  font-size: 12px;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  background: var(--accent-soft);
  color: var(--accent-ink);
  white-space: nowrap;
}

.body-cell {
  max-width: 360px;
}

.row-title {
  font-weight: 600;
  color: var(--ink);
  margin-bottom: 2px;
}

.row-body {
  font-size: 12.5px;
  color: var(--ink-secondary);
  line-height: 1.5;
}

.kw-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  max-width: 220px;
}

.kw-pill {
  font-size: 11.5px;
  padding: 1px 6px;
  border-radius: var(--radius-sm);
  background: var(--bg-subtle);
  border: 1px solid var(--line-soft);
  color: var(--ink-secondary);
}

.question-cell {
  font-weight: 500;
  color: var(--ink);
}

.muted-cell {
  color: var(--ink-muted);
  font-size: 12.5px;
}

.col-num {
  text-align: right;
  white-space: nowrap;
}

.col-action {
  text-align: right;
  white-space: nowrap;
  width: 90px;
}

@media (max-width: 720px) {
  .page-scroll {
    padding: 16px;
  }
  .page-head {
    flex-direction: column;
  }
}
</style>
