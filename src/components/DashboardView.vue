<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { AlertTriangle, Droplets, ShieldCheck, Thermometer, UsersRound, Wind } from "lucide-vue-next";
import { api } from "../api/client";
import type { Overview, SensorReading } from "../types/api";
import SensorChart from "./SensorChart.vue";

const props = defineProps<{
  token: string;
}>();

const overview = ref<Overview | null>(null);
const history = ref<SensorReading[]>([]);
const error = ref("");
let timer: number | undefined;

const latest = computed(() => overview.value?.latest ?? null);
const severityClass = computed(() => `severity-${overview.value?.advice.severity ?? "normal"}`);

function fmt(value: number | undefined, digits = 1) {
  return value === undefined ? "--" : value.toFixed(digits);
}

function timeAgo(value?: string) {
  if (!value) {
    return "--";
  }
  return new Date(value).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
}

async function load() {
  try {
    const [overviewData, historyData] = await Promise.all([api.overview(props.token), api.sensorHistory(props.token)]);
    overview.value = overviewData;
    history.value = historyData;
    error.value = "";
  } catch (err) {
    error.value = err instanceof Error ? err.message : "数据加载失败";
  }
}

onMounted(() => {
  load();
  timer = window.setInterval(load, 10000);
});

onBeforeUnmount(() => {
  if (timer) {
    window.clearInterval(timer);
  }
});
</script>

<template>
  <section class="view-stack">
    <p v-if="error" class="inline-error">{{ error }}</p>

    <div class="metric-grid">
      <article class="metric-card">
        <Thermometer :size="22" aria-hidden="true" />
        <span>温度</span>
        <strong>{{ fmt(latest?.temperature) }}°C</strong>
      </article>
      <article class="metric-card">
        <Droplets :size="22" aria-hidden="true" />
        <span>湿度</span>
        <strong>{{ fmt(latest?.humidity, 0) }}%</strong>
      </article>
      <article class="metric-card">
        <Wind :size="22" aria-hidden="true" />
        <span>气体</span>
        <strong>{{ latest ? Math.max(latest.mq2, latest.mq135) : "--" }}</strong>
      </article>
      <article class="metric-card" :class="latest?.alarm ? 'danger' : ''">
        <AlertTriangle :size="22" aria-hidden="true" />
        <span>报警</span>
        <strong>{{ latest?.alarm ? "触发" : "正常" }}</strong>
      </article>
    </div>

    <section class="content-grid">
      <article class="panel wide">
        <div class="panel-head">
          <div>
            <span class="eyebrow">Sensor trend</span>
            <h2>传感器数据</h2>
          </div>
          <span class="muted">更新 {{ timeAgo(latest?.recorded_at) }}</span>
        </div>
        <SensorChart :readings="history" />
      </article>

      <article class="panel">
        <div class="panel-head">
          <div>
            <span class="eyebrow">Access</span>
            <h2>门禁状态</h2>
          </div>
          <ShieldCheck :size="22" aria-hidden="true" />
        </div>
        <div class="compact-stat">
          <UsersRound :size="20" aria-hidden="true" />
          <span>授权卡</span>
          <strong>{{ overview?.active_cards ?? "--" }}</strong>
        </div>
        <div class="compact-stat">
          <ShieldCheck :size="20" aria-hidden="true" />
          <span>今日通行</span>
          <strong>{{ overview?.today_access_count ?? "--" }}</strong>
        </div>
        <div class="compact-stat warn">
          <AlertTriangle :size="20" aria-hidden="true" />
          <span>今日拦截</span>
          <strong>{{ overview?.today_denied_count ?? "--" }}</strong>
        </div>
      </article>

      <article class="panel">
        <div class="panel-head">
          <div>
            <span class="eyebrow">Advice</span>
            <h2>AI 风险判断</h2>
          </div>
          <span class="risk-pill" :class="severityClass">{{ overview?.advice.risk_score ?? "--" }}</span>
        </div>
        <p class="advice-summary">{{ overview?.advice.summary ?? "暂无建议" }}</p>
        <ul class="action-list">
          <li v-for="action in overview?.advice.actions.slice(0, 3)" :key="action">{{ action }}</li>
        </ul>
      </article>
    </section>
  </section>
</template>
