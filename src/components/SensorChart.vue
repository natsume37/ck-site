<script setup lang="ts">
import { CategoryScale, Chart, Filler, Legend, LineController, LineElement, LinearScale, PointElement, Title, Tooltip } from "chart.js";
import { onBeforeUnmount, ref, watch } from "vue";
import type { SensorReading } from "../types/api";

Chart.register(LineController, LineElement, PointElement, LinearScale, CategoryScale, Filler, Title, Tooltip, Legend);

const props = defineProps<{
  readings: SensorReading[];
}>();

const canvas = ref<HTMLCanvasElement | null>(null);
let chart: Chart | null = null;

function shortTime(value: string) {
  return new Date(value).toLocaleTimeString("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hour12: false });
}

function renderChart() {
  if (!canvas.value) {
    return;
  }
  chart?.destroy();
  chart = new Chart(canvas.value, {
    type: "line",
    data: {
      labels: props.readings.map((item) => shortTime(item.recorded_at)),
      datasets: [
        {
          label: "温度 C",
          data: props.readings.map((item) => item.temperature),
          borderColor: "#0f766e",
          backgroundColor: "rgba(15,118,110,0.12)",
          fill: true,
          tension: 0.32,
          pointRadius: 0,
          yAxisID: "y",
        },
        {
          label: "湿度 %",
          data: props.readings.map((item) => item.humidity),
          borderColor: "#2563eb",
          backgroundColor: "rgba(37,99,235,0.1)",
          fill: false,
          tension: 0.32,
          pointRadius: 0,
          yAxisID: "y",
        },
        {
          label: "MQ-2",
          data: props.readings.map((item) => item.mq2),
          borderColor: "#d97706",
          backgroundColor: "rgba(217,119,6,0.08)",
          fill: false,
          tension: 0.28,
          pointRadius: 0,
          yAxisID: "gas",
        },
        {
          label: "MQ-135",
          data: props.readings.map((item) => item.mq135),
          borderColor: "#be123c",
          backgroundColor: "rgba(190,18,60,0.08)",
          fill: false,
          tension: 0.28,
          pointRadius: 0,
          yAxisID: "gas",
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { intersect: false, mode: "index" },
      plugins: {
        legend: { position: "bottom", labels: { boxWidth: 10, usePointStyle: true } },
        tooltip: { displayColors: true },
      },
      scales: {
        x: { grid: { display: false } },
        y: { min: 0, max: 100, ticks: { stepSize: 20 } },
        gas: { position: "right", min: 0, grid: { drawOnChartArea: false } },
      },
    },
  });
}

watch(() => props.readings, renderChart, { deep: true, immediate: true });

onBeforeUnmount(() => {
  chart?.destroy();
});
</script>

<template>
  <div class="chart-box">
    <canvas ref="canvas" aria-label="传感器趋势图"></canvas>
  </div>
</template>
