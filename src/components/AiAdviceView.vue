<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { AlertTriangle, CheckCircle2, RefreshCw, Sparkles } from "lucide-vue-next";
import { api } from "../api/client";
import type { AiAdvice } from "../types/api";

const props = defineProps<{
  token: string;
}>();

const advice = ref<AiAdvice | null>(null);
const error = ref("");
const loading = ref(false);

const severityLabel = computed(() => {
  if (advice.value?.severity === "critical") {
    return "高风险";
  }
  if (advice.value?.severity === "warning") {
    return "需关注";
  }
  return "稳定";
});

async function load() {
  loading.value = true;
  try {
    advice.value = await api.advice(props.token);
    error.value = "";
  } catch (err) {
    error.value = err instanceof Error ? err.message : "建议生成失败";
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <section class="view-stack">
    <p v-if="error" class="inline-error">{{ error }}</p>

    <article class="ai-panel" :class="`severity-${advice?.severity ?? 'normal'}`">
      <div class="ai-score">
        <Sparkles :size="30" aria-hidden="true" />
        <div>
          <span>风险评分</span>
          <strong>{{ advice?.risk_score ?? "--" }}</strong>
        </div>
        <b>{{ severityLabel }}</b>
      </div>

      <p>{{ advice?.summary ?? "暂无建议" }}</p>

      <button class="secondary-button" type="button" :disabled="loading" @click="load">
        <RefreshCw :size="18" aria-hidden="true" />
        <span>{{ loading ? "生成中" : "刷新建议" }}</span>
      </button>
    </article>

    <article class="panel">
      <div class="panel-head">
        <div>
          <span class="eyebrow">Actions</span>
          <h2>处理建议</h2>
        </div>
        <AlertTriangle v-if="advice?.severity !== 'normal'" :size="22" aria-hidden="true" />
        <CheckCircle2 v-else :size="22" aria-hidden="true" />
      </div>
      <ul class="action-list large">
        <li v-for="action in advice?.actions" :key="action">{{ action }}</li>
      </ul>
    </article>
  </section>
</template>
