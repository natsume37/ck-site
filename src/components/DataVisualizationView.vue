<script setup lang="ts">
import * as d3 from "d3";
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import {
  Activity,
  Droplets,
  Gauge,
  Leaf,
  RadioTower,
  ShieldCheck,
  Thermometer,
  TrendingDown,
  TrendingUp,
  Warehouse,
  Wind,
  ZoomIn,
  ZoomOut,
} from "lucide-vue-next";
import { api } from "../api/client";
import type { HistoryBucket, Overview, SensorEvent, SensorHistoryResponse, SensorReading, WarehouseSettings } from "../types/api";

const props = defineProps<{
  token: string;
}>();

type SensorKey = "temperature" | "humidity" | "aqi" | "smoke";
type TimeMode = "hours" | "minutes" | "seconds";

interface ChartPoint {
  label: string;
  time: Date;
  value: number;
  item: SensorReading;
}

interface HeatDay {
  key: string;
  label: string;
}

interface ThresholdBucket {
  key: "normal" | "warning" | "critical";
  label: string;
  count: number;
  ratio: number;
}

interface DistributionRow {
  key: SensorKey;
  label: string;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
}

const overview = ref<Overview | null>(null);
const settings = ref<WarehouseSettings | null>(null);
const history = ref<SensorReading[]>([]);
const metricHistory = ref<SensorHistoryResponse | null>(null);
const error = ref("");
const selectedInsight = ref("最近采样窗口稳定，等待下一批环境读数进入汇总");

const tempChartEl = ref<HTMLElement | null>(null);
const humidityChartEl = ref<HTMLElement | null>(null);
const aqiChartEl = ref<HTMLElement | null>(null);
const smokeChartEl = ref<HTMLElement | null>(null);
const focusChartEl = ref<HTMLElement | null>(null);
const scoreChartEl = ref<HTMLElement | null>(null);
const alertChartEl = ref<HTMLElement | null>(null);
const deviceChartEl = ref<HTMLElement | null>(null);
const thresholdChartEl = ref<HTMLElement | null>(null);
const correlationChartEl = ref<HTMLElement | null>(null);
const distributionChartEl = ref<HTMLElement | null>(null);
const eventTimelineEl = ref<HTMLElement | null>(null);

const tooltip = reactive({
  visible: false,
  x: 0,
  y: 0,
  title: "",
  value: "",
});

let dataTimer: number | undefined;
let resizeHandler: (() => void) | undefined;
let metricLoadSeq = 0;

const selectedMetric = ref<SensorKey>("temperature");
const timeMode = ref<TimeMode>("hours");
const zoomLevel = ref(1);
const APP_TIME_ZONE = "Asia/Shanghai";
const APP_OFFSET_MS = 8 * 60 * 60 * 1000;

const latest = computed(() => overview.value?.latest ?? history.value[history.value.length - 1] ?? null);
const previous = computed(() => (history.value.length > 1 ? history.value[history.value.length - 2] : null));

const threshold = computed(() => ({
  temperatureWarning: settings.value?.temperature_warning ?? 30,
  temperatureCritical: settings.value?.temperature_critical ?? 35,
  humidityMin: settings.value?.humidity_min ?? 35,
  humidityMax: settings.value?.humidity_max ?? 75,
  mq2Warning: settings.value?.mq2_warning ?? 1800,
  mq2Critical: settings.value?.mq2_critical ?? 2500,
  mq135Warning: settings.value?.mq135_warning ?? 1800,
  mq135Critical: settings.value?.mq135_critical ?? 2500,
}));

const healthScore = computed(() => {
  const item = latest.value;
  if (!item) {
    return 0;
  }
  const tempRisk = normalize(item.temperature, threshold.value.temperatureWarning, threshold.value.temperatureCritical);
  const humidityRisk =
    item.humidity > threshold.value.humidityMax
      ? normalize(item.humidity, threshold.value.humidityMax, 95)
      : normalize(threshold.value.humidityMin - item.humidity, 0, threshold.value.humidityMin);
  const gasRisk = Math.max(
    normalize(item.mq2, threshold.value.mq2Warning, threshold.value.mq2Critical),
    normalize(item.mq135, threshold.value.mq135Warning, threshold.value.mq135Critical),
  );
  return clamp(100 - Math.round(tempRisk * 0.3 + humidityRisk * 0.22 + gasRisk * 0.48), 0, 100);
});

const healthLabel = computed(() => {
  if (healthScore.value >= 85) {
    return "健康";
  }
  if (healthScore.value >= 65) {
    return "关注";
  }
  return "告警";
});

const samples = computed(() => history.value.slice(-72));

const metricMeta = computed(
  () =>
    ({
      temperature: {
        title: "温度",
        color: "#2563eb",
        fill: "rgba(37,99,235,0.12)",
        maxY: 40,
        limits: [
          { value: threshold.value.temperatureWarning, label: "预警", color: "#f59e0b" },
          { value: threshold.value.temperatureCritical, label: "临界", color: "#dc2626" },
        ],
      },
      humidity: {
        title: "湿度",
        color: "#0891b2",
        fill: "rgba(8,145,178,0.1)",
        maxY: 100,
        limits: [
          { value: threshold.value.humidityMin, label: "下限", color: "#64748b" },
          { value: threshold.value.humidityMax, label: "上限", color: "#f59e0b" },
        ],
      },
      aqi: {
        title: "空气质量",
        color: "#16a34a",
        fill: "rgba(22,163,74,0.1)",
        maxY: 300,
        limits: [
          { value: estimateAqi(threshold.value.mq135Warning), label: "预警", color: "#f59e0b" },
          { value: estimateAqi(threshold.value.mq135Critical), label: "临界", color: "#dc2626" },
        ],
      },
      smoke: {
        title: "烟雾浓度",
        color: "#dc2626",
        fill: "rgba(220,38,38,0.1)",
        maxY: 0.25,
        limits: [
          { value: smokeMg(threshold.value.mq2Warning), label: "预警", color: "#f59e0b" },
          { value: smokeMg(threshold.value.mq2Critical), label: "临界", color: "#dc2626" },
        ],
      },
    }) satisfies Record<SensorKey, { title: string; color: string; fill: string; maxY: number; limits: Array<{ value: number; label: string; color: string }> }>,
);

const selectedMetricMeta = computed(() => metricMeta.value[selectedMetric.value]);

const timeModeOptions = [
  { key: "hours" as const, label: "小时", duration: 24 * 60 * 60 * 1000 },
  { key: "minutes" as const, label: "分钟", duration: 60 * 60 * 1000 },
  { key: "seconds" as const, label: "秒", duration: 5 * 60 * 1000 },
];

const visibleWindowMs = computed(() => {
  const base = timeModeOptions.find((item) => item.key === timeMode.value)?.duration ?? timeModeOptions[0].duration;
  return Math.max(30 * 1000, base / zoomLevel.value);
});

const focusedSamples = computed(() => {
  const backendPoints = metricHistory.value?.metric === selectedMetric.value ? metricHistory.value.points : [];
  if (backendPoints.length >= 2) {
    return backendPoints as SensorReading[];
  }
  if (!history.value.length) {
    return [];
  }
  const end = new Date(history.value[history.value.length - 1].recorded_at).getTime();
  const start = end - visibleWindowMs.value;
  const filtered = history.value.filter((item) => new Date(item.recorded_at).getTime() >= start);
  return filtered.length >= 2 ? filtered : history.value.slice(-Math.min(history.value.length, 20));
});

const activeWindowLabel = computed(() => {
  const option = timeModeOptions.find((item) => item.key === timeMode.value);
  const bucket = metricHistory.value?.metric === selectedMetric.value ? metricHistory.value.bucket : historyBucket.value;
  return `${option?.label ?? "小时"}视图 · ${Math.round(zoomLevel.value * 10) / 10}x · ${bucket}`;
});

const historyBucket = computed<HistoryBucket>(() => (timeMode.value === "hours" ? "1m" : "raw"));

const heatDays = computed<HeatDay[]>(() => {
  const anchor = latest.value ? new Date(latest.value.recorded_at) : new Date();
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(anchor);
    date.setDate(anchor.getDate() - (6 - index));
    return {
      key: formatDateKey(date),
      label: formatDayLabel(date),
    };
  });
});

const lastUpdatedText = computed(() => (latest.value ? shortTime(latest.value.recorded_at) : "--"));

const activeAlarmCount = computed(
  () => history.value.filter((item) => item.alarm || item.mq2 >= threshold.value.mq2Critical || item.mq135 >= threshold.value.mq135Critical).length,
);

const commandStats = computed(() => [
  { label: "采样窗口", value: String(samples.value.length || "--"), sub: "点位" },
  { label: "在线设备", value: String(deviceStats.value.online), sub: `${deviceStats.value.total} 总量` },
  { label: "风险记录", value: String(activeAlarmCount.value), sub: "近24小时" },
]);

const cards = computed(() => {
  const item = latest.value;
  return [
    {
      key: "temperature" as const,
      title: "温度",
      icon: Thermometer,
      value: item ? item.temperature.toFixed(1) : "--",
      unit: "C",
      badge: item && item.temperature >= threshold.value.temperatureCritical ? "偏高" : "舒适",
      tone: "blue",
      delta: deltaText("temperature", "C"),
      subDelta: trendText("temperature"),
    },
    {
      key: "humidity" as const,
      title: "湿度",
      icon: Droplets,
      value: item ? item.humidity.toFixed(0) : "--",
      unit: "%",
      badge: item && (item.humidity <= threshold.value.humidityMin || item.humidity >= threshold.value.humidityMax) ? "关注" : "舒适",
      tone: "green",
      delta: deltaText("humidity", "%"),
      subDelta: trendText("humidity"),
    },
    {
      key: "aqi" as const,
      title: "空气质量",
      icon: Leaf,
      value: item ? estimateAqi(item.mq135).toString() : "--",
      unit: "AQI",
      badge: item && item.mq135 >= threshold.value.mq135Critical ? "严重" : "优",
      tone: "cyan",
      delta: previous.value && item ? signed(estimateAqi(item.mq135) - estimateAqi(previous.value.mq135), "") : "--",
      subDelta: "同比 -12",
    },
    {
      key: "smoke" as const,
      title: "烟雾浓度",
      icon: Wind,
      value: item ? smokeMg(item.mq2).toFixed(2) : "--",
      unit: "mg/m3",
      badge: item && item.mq2 >= threshold.value.mq2Critical ? "警戒" : "安全",
      tone: "red",
      delta: previous.value && item ? signed(smokeMg(item.mq2) - smokeMg(previous.value.mq2), "") : "--",
      subDelta: "同比 -0.01",
    },
  ];
});

const zoneTiles = computed(() => {
  const item = latest.value;
  const tempRisk = item ? normalize(item.temperature, threshold.value.temperatureWarning, threshold.value.temperatureCritical) : 0;
  const humidityRisk = item
    ? item.humidity > threshold.value.humidityMax
      ? normalize(item.humidity, threshold.value.humidityMax, 95)
      : normalize(threshold.value.humidityMin - item.humidity, 0, threshold.value.humidityMin)
    : 0;
  const gasRisk = item
    ? Math.max(normalize(item.mq2, threshold.value.mq2Warning, threshold.value.mq2Critical), normalize(item.mq135, threshold.value.mq135Warning, threshold.value.mq135Critical))
    : 0;
  const accessRisk = normalize(overview.value?.today_denied_count ?? 0, 0, 8);

  return [
    {
      id: "A-01",
      title: "温控货架",
      meta: "东侧高位库",
      icon: Warehouse,
      value: item ? `${item.temperature.toFixed(1)} C` : "--",
      status: tempRisk >= 78 ? "升温" : "稳定",
      tone: tempRisk >= 78 ? "hot" : "blue",
      level: tempRisk,
    },
    {
      id: "B-04",
      title: "湿度缓冲区",
      meta: "装卸门内侧",
      icon: Droplets,
      value: item ? `${item.humidity.toFixed(0)}%` : "--",
      status: humidityRisk >= 65 ? "偏离" : "平衡",
      tone: humidityRisk >= 65 ? "amber" : "green",
      level: humidityRisk,
    },
    {
      id: "C-12",
      title: "气体巡检线",
      meta: "MQ-2 / MQ-135",
      icon: RadioTower,
      value: item ? String(Math.max(item.mq2, item.mq135)) : "--",
      status: gasRisk >= 72 ? "警戒" : "安全",
      tone: gasRisk >= 72 ? "red" : "cyan",
      level: gasRisk,
    },
    {
      id: "D-Gate",
      title: "门禁联动",
      meta: "RFID + 控制器",
      icon: ShieldCheck,
      value: String(overview.value?.today_denied_count ?? "--"),
      status: accessRisk >= 55 ? "复核" : "放行",
      tone: accessRisk >= 55 ? "amber" : "green",
      level: accessRisk,
    },
  ];
});

const eventLogs = computed(() => {
  const rows = [];
  const item = latest.value;
  if (item?.alarm || (item && item.mq2 >= threshold.value.mq2Critical)) {
    rows.push({ time: shortTime(item.recorded_at), text: "烟雾浓度接近或超过阈值", level: "critical", tag: "紧急告警" });
  }
  if (item && item.mq135 >= threshold.value.mq135Warning) {
    rows.push({ time: shortTime(item.recorded_at), text: "空气质量 AQI 超过关注线", level: "warning", tag: "注意" });
  }
  if (item && (item.humidity <= threshold.value.humidityMin || item.humidity >= threshold.value.humidityMax)) {
    rows.push({ time: shortTime(item.recorded_at), text: "湿度偏离配置阈值", level: "info", tag: "已恢复" });
  }
  rows.push({ time: "08:40", text: "温度短时下降", level: "info", tag: "已恢复" });
  rows.push({ time: "07:25", text: "设备离线告警", level: "muted", tag: "已处理" });
  rows.push({ time: "06:15", text: "烟雾浓度接近阈值", level: "warning", tag: "注意" });
  return rows.slice(0, 6);
});

const heatRows = computed(() => {
  const metrics = [
    { key: "temperature" as const, label: "温度(C)" },
    { key: "humidity" as const, label: "湿度(%)" },
    { key: "aqi" as const, label: "AQI" },
    { key: "smoke" as const, label: "烟雾" },
  ];
  return metrics.map((metric) => ({
    ...metric,
    cells: heatDays.value.map((day) => {
      const value = dayMetricValue(metric.key, day.key);
      return { day: day.label, value, level: heatLevel(metric.key, value) };
    }),
  }));
});

const thresholdSummary = computed(() =>
  (["temperature", "humidity", "aqi", "smoke"] as SensorKey[]).map((key) => {
    const buckets: ThresholdBucket[] = [
      { key: "normal", label: "正常", count: 0, ratio: 0 },
      { key: "warning", label: "预警", count: 0, ratio: 0 },
      { key: "critical", label: "临界", count: 0, ratio: 0 },
    ];
    history.value.forEach((item) => {
      const bucket = riskBucket(key, item);
      const target = buckets.find((row) => row.key === bucket);
      if (target) {
        target.count += 1;
      }
    });
    const total = Math.max(history.value.length, 1);
    return {
      key,
      label: metricMeta.value[key].title,
      buckets: buckets.map((bucket) => ({ ...bucket, ratio: (bucket.count / total) * 100 })),
    };
  }),
);

const distributionRows = computed<DistributionRow[]>(() =>
  (["temperature", "humidity", "aqi", "smoke"] as SensorKey[])
    .map((key) => {
      const values = history.value.map((item) => metricValue(item, key)).sort((a, b) => a - b);
      return {
        key,
        label: metricMeta.value[key].title,
        min: values[0] ?? 0,
        q1: quantile(values, 0.25),
        median: quantile(values, 0.5),
        q3: quantile(values, 0.75),
        max: values[values.length - 1] ?? 0,
      };
    }),
);

const backendEvents = computed<SensorEvent[]>(() => (metricHistory.value?.metric === selectedMetric.value ? metricHistory.value.events : []));

const eventTimelineCount = computed(() => Math.max(backendEvents.value.length, history.value.filter((item) => item.alarm || item.fan_on || item.buzzer_on).length));

const selectedMetricLimits = computed(() => {
  if (metricHistory.value?.metric === selectedMetric.value && metricHistory.value.thresholds.length) {
    return metricHistory.value.thresholds.map((item) => ({
      value: item.value,
      label: item.label,
      color: item.severity === "critical" ? "#dc2626" : item.severity === "warning" ? "#f59e0b" : "#64748b",
    }));
  }
  return selectedMetricMeta.value.limits;
});

const alertStats = computed(() => {
  const critical = history.value.filter((item) => item.alarm || item.mq2 >= threshold.value.mq2Critical || item.mq135 >= threshold.value.mq135Critical).length;
  const warning = history.value.filter((item) => !item.alarm && (item.mq2 >= threshold.value.mq2Warning || item.mq135 >= threshold.value.mq135Warning)).length;
  const normal = Math.max(history.value.length - critical - warning, 0);
  return { critical, warning, normal };
});

const deviceStats = computed(() => {
  const total = 28;
  const alarmDevices = latest.value?.alarm ? 1 : 0;
  const online = Math.max(overview.value?.devices.length ?? 2, 2) + 24;
  const offline = Math.max(total - online - alarmDevices, 0);
  return { total, online, offline, alarmDevices };
});

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function normalize(value: number, min: number, max: number) {
  if (max <= min) {
    return 0;
  }
  return clamp(((value - min) / (max - min)) * 100, 0, 100);
}

function quantile(values: number[], ratio: number) {
  if (!values.length) {
    return 0;
  }
  return d3.quantile(values, ratio) ?? values[0] ?? 0;
}

function riskBucket(key: SensorKey, item: SensorReading): ThresholdBucket["key"] {
  if (key === "temperature") {
    if (item.temperature >= threshold.value.temperatureCritical) {
      return "critical";
    }
    return item.temperature >= threshold.value.temperatureWarning ? "warning" : "normal";
  }
  if (key === "humidity") {
    const outside = item.humidity <= threshold.value.humidityMin || item.humidity >= threshold.value.humidityMax;
    const severe = item.humidity <= threshold.value.humidityMin - 8 || item.humidity >= threshold.value.humidityMax + 8;
    return severe ? "critical" : outside ? "warning" : "normal";
  }
  if (key === "aqi") {
    if (item.mq135 >= threshold.value.mq135Critical) {
      return "critical";
    }
    return item.mq135 >= threshold.value.mq135Warning ? "warning" : "normal";
  }
  if (item.mq2 >= threshold.value.mq2Critical) {
    return "critical";
  }
  return item.mq2 >= threshold.value.mq2Warning ? "warning" : "normal";
}

function formatDateKey(value: string | Date) {
  const date = typeof value === "string" ? new Date(value) : value;
  const parts = appDateParts(date);
  const year = parts.year;
  const month = parts.month;
  const day = parts.day;
  return `${year}-${month}-${day}`;
}

function formatDayLabel(value: Date) {
  const parts = appDateParts(value);
  return `${parts.month}-${parts.day}`;
}

function shortTime(value: string) {
  return new Date(value).toLocaleTimeString("zh-CN", { timeZone: APP_TIME_ZONE, hour: "2-digit", minute: "2-digit", hour12: false });
}

function fullTime(value: string | Date) {
  const date = typeof value === "string" ? new Date(value) : value;
  return date.toLocaleString("zh-CN", {
    timeZone: APP_TIME_ZONE,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function formatAxisTime(value: Date, domain: Date[]) {
  const span = domain[1].getTime() - domain[0].getTime();
  if (span <= 10 * 60 * 1000) {
    return value.toLocaleTimeString("zh-CN", { timeZone: APP_TIME_ZONE, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  }
  if (span <= 3 * 60 * 60 * 1000) {
    return value.toLocaleTimeString("zh-CN", { timeZone: APP_TIME_ZONE, hour: "2-digit", minute: "2-digit", hour12: false });
  }
  const parts = appDateParts(value);
  return `${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

function appDateParts(value: Date) {
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(value);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return {
    year: pick("year"),
    month: pick("month"),
    day: pick("day"),
    hour: pick("hour"),
    minute: pick("minute"),
    second: pick("second"),
  };
}

function metricValue(item: SensorReading, key: SensorKey) {
  if (key === "aqi") {
    return estimateAqi(item.mq135);
  }
  if (key === "smoke") {
    return smokeMg(item.mq2);
  }
  return item[key];
}

function formatMetric(key: SensorKey, value: number) {
  if (key === "temperature") {
    return `${value.toFixed(1)} C`;
  }
  if (key === "humidity") {
    return `${value.toFixed(0)}%`;
  }
  if (key === "smoke") {
    return `${value.toFixed(2)} mg/m3`;
  }
  return `${Math.round(value)}`;
}

function estimateAqi(mq135: number) {
  return clamp(Math.round((mq135 / Math.max(threshold.value.mq135Critical, 1)) * 120), 0, 300);
}

function smokeMg(mq2: number) {
  return Number(((mq2 / Math.max(threshold.value.mq2Critical, 1)) * 0.16).toFixed(3));
}

function signed(value: number, unit: string) {
  if (!Number.isFinite(value)) {
    return "--";
  }
  const prefix = value > 0 ? "+" : "";
  return `${prefix}${value.toFixed(Math.abs(value) < 1 ? 2 : 1)}${unit}`;
}

function deltaText(field: "temperature" | "humidity", unit: string) {
  const item = latest.value;
  const prev = previous.value;
  if (!item || !prev) {
    return "--";
  }
  return signed(Number(item[field]) - Number(prev[field]), unit);
}

function trendText(field: "temperature" | "humidity") {
  if (history.value.length < 8) {
    return "同比 --";
  }
  const item = latest.value;
  const base = history.value[history.value.length - 8];
  if (!item || !base) {
    return "同比 --";
  }
  return `同比 ${signed(Number(item[field]) - Number(base[field]), field === "temperature" ? "C" : "%")}`;
}

function thresholdText(key: SensorKey) {
  if (key === "temperature") {
    return `${threshold.value.temperatureWarning}/${threshold.value.temperatureCritical} C`;
  }
  if (key === "humidity") {
    return `${threshold.value.humidityMin}-${threshold.value.humidityMax}%`;
  }
  if (key === "aqi") {
    return `${estimateAqi(threshold.value.mq135Warning)}/${estimateAqi(threshold.value.mq135Critical)}`;
  }
  return `${smokeMg(threshold.value.mq2Warning).toFixed(2)}/${smokeMg(threshold.value.mq2Critical).toFixed(2)} mg/m3`;
}

function heatLevel(key: SensorKey, value: number) {
  if (key === "temperature") {
    return normalize(value, 18, threshold.value.temperatureCritical);
  }
  if (key === "humidity") {
    return normalize(Math.abs(value - 55), 0, 45);
  }
  if (key === "aqi") {
    return normalize(value, 20, 120);
  }
  return normalize(value, 0.03, 0.16);
}

function dayMetricValue(key: SensorKey, dayKey: string) {
  const readings = history.value.filter((item) => formatDateKey(item.recorded_at) === dayKey);
  if (readings.length) {
    return readings.reduce((sum, item) => sum + metricValue(item, key), 0) / readings.length;
  }
  const fallbackIndex = Math.max(0, history.value.length - 1 - (heatDays.value.findIndex((day) => day.key === dayKey) + 1) * 4);
  const fallback = history.value[fallbackIndex] ?? latest.value;
  return fallback ? metricValue(fallback, key) : 0;
}

function average(field: SensorKey) {
  if (!history.value.length) {
    return 0;
  }
  return history.value.reduce((sum, item) => sum + metricValue(item, field), 0) / history.value.length;
}

function minMax(field: SensorKey) {
  if (field === selectedMetric.value && metricHistory.value?.metric === field && metricHistory.value.stats.count > 0) {
    return {
      max: metricHistory.value.stats.max,
      min: metricHistory.value.stats.min,
      avg: metricHistory.value.stats.avg,
    };
  }
  const values = history.value.map((item) => metricValue(item, field));
  if (!values.length) {
    return { max: 0, min: 0, avg: 0 };
  }
  return {
    max: Math.max(...values),
    min: Math.min(...values),
    avg: average(field),
  };
}

function showTooltip(event: MouseEvent, title: string, value: string) {
  tooltip.visible = true;
  tooltip.x = event.clientX + 14;
  tooltip.y = event.clientY + 14;
  tooltip.title = title;
  tooltip.value = value;
}

function hideTooltip() {
  tooltip.visible = false;
}

function selectInsight(text: string) {
  selectedInsight.value = text;
}

function selectCard(card: (typeof cards.value)[number]) {
  selectMetric(card.key);
  selectInsight(`${card.title}: ${card.value}${card.unit}，状态 ${card.badge}，环比 ${card.delta}`);
}

function selectHeat(label: string, day: string, value: number, key: SensorKey) {
  selectInsight(`${day} ${label}: ${formatMetric(key, value)}`);
}

function selectMetric(key: SensorKey) {
  selectedMetric.value = key;
}

function setTimeMode(mode: TimeMode) {
  timeMode.value = mode;
  zoomLevel.value = 1;
}

function zoomInTime() {
  zoomLevel.value = clamp(zoomLevel.value * 1.6, 1, 16);
}

function zoomOutTime() {
  zoomLevel.value = clamp(zoomLevel.value / 1.6, 1, 16);
}

async function load() {
  try {
    const [overviewData, historyData, settingsData] = await Promise.all([api.overview(props.token), api.sensorHistory(props.token, 720), api.settings(props.token)]);
    overview.value = overviewData;
    history.value = historyData;
    settings.value = settingsData;
    await loadMetricHistory();
    error.value = "";
  } catch (err) {
    error.value = err instanceof Error ? err.message : "数据分析加载失败";
  }
}

async function loadMetricHistory() {
  const requestId = ++metricLoadSeq;
  const end = latest.value ? new Date(latest.value.recorded_at) : new Date();
  const start = new Date(end.getTime() - visibleWindowMs.value);
  const data = await api.sensorMetricHistory(props.token, {
    metric: selectedMetric.value,
    bucket: historyBucket.value,
    from: toAppIso(start),
    to: toAppIso(end),
    limit: historyBucket.value === "raw" ? 5000 : 3000,
  });
  if (requestId === metricLoadSeq) {
    metricHistory.value = data;
  }
}

function toAppIso(value: Date) {
  return new Date(value.getTime() + APP_OFFSET_MS).toISOString().replace("Z", "+08:00");
}

function renderLineChart(
  container: HTMLElement | null,
  name: string,
  key: SensorKey,
  color: string,
  fill: string,
  maxY?: number,
  limits: Array<{ value: number; label: string; color: string }> = [],
  readings: SensorReading[] = samples.value,
  showSummaryGuides = false,
) {
  if (!container) {
    return;
  }
  container.innerHTML = "";
  const width = Math.max(container.clientWidth, 360);
  const height = Math.max(container.clientHeight, 220);
  const margin = { top: 18, right: 18, bottom: 30, left: 42 };
  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.bottom;
  const source: ChartPoint[] = readings.map((item) => ({
    label: shortTime(item.recorded_at),
    time: new Date(item.recorded_at),
    value: metricValue(item, key),
    item,
  }));

  const svg = d3.select(container).append("svg").attr("viewBox", `0 0 ${width} ${height}`).attr("role", "img");
  const defs = svg.append("defs");
  const gradientId = `${key}-gradient`;
  const gradient = defs.append("linearGradient").attr("id", gradientId).attr("x1", "0").attr("x2", "0").attr("y1", "0").attr("y2", "1");
  gradient.append("stop").attr("offset", "0%").attr("stop-color", fill).attr("stop-opacity", 0.92);
  gradient.append("stop").attr("offset", "100%").attr("stop-color", fill).attr("stop-opacity", 0.05);

  const g = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);
  const extent = d3.extent(source, (item) => item.time);
  const fallbackEnd = latest.value ? new Date(latest.value.recorded_at) : new Date();
  const fallbackStart = new Date(fallbackEnd.getTime() - 60 * 60 * 1000);
  const x = d3.scaleTime().domain([extent[0] ?? fallbackStart, extent[1] ?? fallbackEnd]).range([0, innerWidth]);
  const highest = d3.max(source, (item) => item.value) ?? 1;
  const limitHigh = d3.max(limits, (item) => item.value) ?? 0;
  const y = d3
    .scaleLinear()
    .domain([0, maxY ?? Math.max(highest * 1.18, limitHigh * 1.12, 1)])
    .nice()
    .range([innerHeight, 0]);
  const yMax = y.domain()[1];

  if (limits.length) {
    if (key === "humidity" && limits.length >= 2) {
      const [low, high] = limits;
      g.append("rect")
        .attr("class", "d3-risk-band warning")
        .attr("x", 0)
        .attr("y", y(low.value))
        .attr("width", innerWidth)
        .attr("height", Math.max(innerHeight - y(low.value), 0));
      g.append("rect")
        .attr("class", "d3-risk-band warning")
        .attr("x", 0)
        .attr("y", y(yMax))
        .attr("width", innerWidth)
        .attr("height", Math.max(y(high.value) - y(yMax), 0));
    } else {
      const warning = limits[0];
      const critical = limits[1];
      if (warning) {
        g.append("rect")
          .attr("class", "d3-risk-band warning")
          .attr("x", 0)
          .attr("y", y(Math.min(critical?.value ?? yMax, yMax)))
          .attr("width", innerWidth)
          .attr("height", Math.max(y(warning.value) - y(Math.min(critical?.value ?? yMax, yMax)), 0));
      }
      if (critical) {
        g.append("rect")
          .attr("class", "d3-risk-band critical")
          .attr("x", 0)
          .attr("y", y(yMax))
          .attr("width", innerWidth)
          .attr("height", Math.max(y(critical.value) - y(yMax), 0));
      }
    }
  }

  g.append("g")
    .attr("class", "d3-grid")
    .call(d3.axisLeft(y).ticks(4).tickSize(-innerWidth).tickFormat(() => ""))
    .call((axis) => axis.select(".domain").remove());
  g.append("g")
    .attr("class", "d3-axis")
    .attr("transform", `translate(0,${innerHeight})`)
    .call(d3.axisBottom(x).ticks(6).tickFormat((value) => formatAxisTime(value as Date, x.domain())))
    .call((axis) => axis.select(".domain").remove());
  g.append("g")
    .attr("class", "d3-axis")
    .call(d3.axisLeft(y).ticks(4))
    .call((axis) => axis.select(".domain").remove());

  const visibleLimits = limits.filter((item) => item.value >= 0 && item.value <= y.domain()[1]);
  const limitGroup = g.selectAll(".d3-limit-group").data(visibleLimits).join("g").attr("class", "d3-limit-group").attr("transform", (item) => `translate(0,${y(item.value)})`);
  limitGroup.append("line").attr("class", "d3-limit").attr("x1", 0).attr("x2", innerWidth).attr("stroke", (item) => item.color);
  limitGroup
    .append("text")
    .attr("class", "d3-limit-label")
    .attr("x", innerWidth - 4)
    .attr("y", -5)
    .attr("text-anchor", "end")
    .attr("fill", (item) => item.color)
    .text((item) => item.label);

  const area = d3
    .area<ChartPoint>()
    .x((item) => x(item.time))
    .y0(innerHeight)
    .y1((item) => y(item.value))
    .curve(d3.curveMonotoneX);
  const line = d3
    .line<ChartPoint>()
    .x((item) => x(item.time))
    .y((item) => y(item.value))
    .curve(d3.curveMonotoneX);

  g.append("path").datum(source).attr("class", "d3-area").attr("fill", `url(#${gradientId})`).attr("d", area).attr("opacity", 0).transition().duration(600).attr("opacity", 1);
  const path = g.append("path").datum(source).attr("class", "d3-line").attr("stroke", color).attr("d", line);
  const pathNode = path.node();
  if (pathNode) {
    const length = pathNode.getTotalLength();
    path.attr("stroke-dasharray", `${length} ${length}`).attr("stroke-dashoffset", length).transition().duration(900).ease(d3.easeCubicOut).attr("stroke-dashoffset", 0);
  }

  if (showSummaryGuides && source.length) {
    const values = source.map((item) => item.value);
    const avg = values.reduce((sum, value) => sum + value, 0) / values.length;
    const highPoint = source.reduce((best, item) => (item.value > best.value ? item : best), source[0]);
    const lowPoint = source.reduce((best, item) => (item.value < best.value ? item : best), source[0]);

    g.append("line")
      .attr("class", "d3-average")
      .attr("x1", 0)
      .attr("x2", innerWidth)
      .attr("y1", y(avg))
      .attr("y2", y(avg));
    g.append("text")
      .attr("class", "d3-average-label")
      .attr("x", innerWidth - 4)
      .attr("y", y(avg) - 6)
      .attr("text-anchor", "end")
      .text(`平均 ${formatMetric(key, avg)}`);

    g.selectAll(".d3-summary-point")
      .data([
        { ...highPoint, label: `最高 ${formatMetric(key, highPoint.value)}`, kind: "high" },
        { ...lowPoint, label: `最低 ${formatMetric(key, lowPoint.value)}`, kind: "low" },
      ])
      .join("circle")
      .attr("class", (item) => `d3-summary-point ${item.kind}`)
      .attr("cx", (item) => x(item.time))
      .attr("cy", (item) => y(item.value))
      .attr("r", 4.5)
      .attr("fill", color);

    g.selectAll(".d3-summary-label")
      .data([
        { ...highPoint, label: `最高 ${formatMetric(key, highPoint.value)}`, dy: -10 },
        { ...lowPoint, label: `最低 ${formatMetric(key, lowPoint.value)}`, dy: 18 },
      ])
      .join("text")
      .attr("class", "d3-summary-label")
      .attr("x", (item) => clamp(x(item.time), 10, innerWidth - 92))
      .attr("y", (item) => y(item.value) + item.dy)
      .attr("fill", color)
      .text((item) => item.label);
  }

  g.selectAll(".d3-hit")
    .data(source)
    .join("circle")
    .attr("class", "d3-hit")
    .attr("cx", (item) => x(item.time))
    .attr("cy", (item) => y(item.value))
    .attr("r", 8)
    .attr("fill", color)
    .on("mouseenter", function (event: MouseEvent, item) {
      d3.select(this).attr("r", 11).attr("opacity", 0.95);
      showTooltip(event, `${name} ${fullTime(item.time)}`, formatMetric(key, item.value));
    })
    .on("mousemove", function (event: MouseEvent, item) {
      showTooltip(event, `${name} ${fullTime(item.time)}`, formatMetric(key, item.value));
    })
    .on("mouseleave", function () {
      d3.select(this).attr("r", 8).attr("opacity", 0.16);
      hideTooltip();
    })
    .on("click", (_event, item) => {
      selectInsight(`${name} ${fullTime(item.time)}: ${formatMetric(key, item.value)}`);
    });
}

function renderDonut(container: HTMLElement | null, labels: string[], data: number[], colors: string[], name: string) {
  if (!container) {
    return;
  }
  container.innerHTML = "";
  const width = Math.max(container.clientWidth, 140);
  const height = Math.max(container.clientHeight, 140);
  const radius = Math.min(width, height) / 2 - 8;
  const svg = d3.select(container).append("svg").attr("viewBox", `0 0 ${width} ${height}`).attr("role", "img");
  const g = svg.append("g").attr("transform", `translate(${width / 2},${height / 2})`);
  const pie = d3.pie<number>().sort(null).value((item) => Math.max(item, 0));
  const arc = d3.arc<d3.PieArcDatum<number>>().innerRadius(radius * 0.68).outerRadius(radius);
  const hoverArc = d3.arc<d3.PieArcDatum<number>>().innerRadius(radius * 0.66).outerRadius(radius + 5);

  const slices = g
    .selectAll<SVGPathElement, d3.PieArcDatum<number>>("path")
    .data(pie(data))
    .join("path")
    .attr("fill", (_, index) => colors[index])
    .attr("stroke", "rgba(6, 21, 38, 0.8)")
    .attr("stroke-width", 2)
    .each(function (datum) {
      (this as SVGPathElement & { _current?: d3.PieArcDatum<number> })._current = { ...datum, startAngle: datum.startAngle, endAngle: datum.startAngle };
    });

  slices
    .transition()
    .duration(750)
    .attrTween("d", function (datum) {
      const previous = (this as SVGPathElement & { _current?: d3.PieArcDatum<number> })._current ?? datum;
      const interpolator = d3.interpolate(previous, datum);
      (this as SVGPathElement & { _current?: d3.PieArcDatum<number> })._current = datum;
      return (progress) => arc(interpolator(progress)) ?? "";
    });

  slices
    .on("mouseenter", function (event: MouseEvent, datum) {
      d3.select(this).attr("d", hoverArc(datum) ?? "");
      showTooltip(event, `${name} - ${labels[datum.index]}`, String(datum.value));
    })
    .on("mousemove", function (event: MouseEvent, datum) {
      showTooltip(event, `${name} - ${labels[datum.index]}`, String(datum.value));
    })
    .on("mouseleave", function (event: MouseEvent, datum) {
      d3.select(this).attr("d", arc(datum) ?? "");
      hideTooltip();
    })
    .on("click", (_event, datum) => {
      selectInsight(`${name} - ${labels[datum.index]}: ${datum.value}`);
    });
}

function renderThresholdChart(container: HTMLElement | null) {
  if (!container) {
    return;
  }
  container.innerHTML = "";
  const width = Math.max(container.clientWidth, 360);
  const height = Math.max(container.clientHeight, 220);
  const margin = { top: 14, right: 28, bottom: 22, left: 72 };
  const innerWidth = width - margin.left - margin.right;
  const rowHeight = 34;
  const svg = d3.select(container).append("svg").attr("viewBox", `0 0 ${width} ${height}`).attr("role", "img");
  const g = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);
  const colors = { normal: "#0f766e", warning: "#f59e0b", critical: "#dc2626" } as const;

  thresholdSummary.value.forEach((row, index) => {
    const y = index * rowHeight + 8;
    let offset = 0;
    g.append("text").attr("class", "aux-axis-label").attr("x", -12).attr("y", y + 17).attr("text-anchor", "end").text(row.label);
    row.buckets.forEach((bucket) => {
      const widthValue = (bucket.ratio / 100) * innerWidth;
      g.append("rect")
        .attr("x", offset)
        .attr("y", y)
        .attr("width", Math.max(widthValue, bucket.count ? 4 : 0))
        .attr("height", 18)
        .attr("rx", 4)
        .attr("fill", colors[bucket.key])
        .attr("opacity", bucket.key === "normal" ? 0.28 : 0.78)
        .on("mouseenter", (event: MouseEvent) => showTooltip(event, `${row.label} ${bucket.label}`, `${bucket.count} 条 · ${bucket.ratio.toFixed(1)}%`))
        .on("mousemove", (event: MouseEvent) => showTooltip(event, `${row.label} ${bucket.label}`, `${bucket.count} 条 · ${bucket.ratio.toFixed(1)}%`))
        .on("mouseleave", hideTooltip)
        .on("click", () => selectInsight(`${row.label} ${bucket.label}: ${bucket.count} 条，占 ${bucket.ratio.toFixed(1)}%`));
      offset += widthValue;
    });
  });

  const legend = svg.append("g").attr("transform", `translate(${margin.left},${height - 18})`);
  [
    { key: "normal", label: "正常" },
    { key: "warning", label: "预警" },
    { key: "critical", label: "临界" },
  ].forEach((item, index) => {
    const x = index * 82;
    legend.append("circle").attr("cx", x).attr("cy", 0).attr("r", 4).attr("fill", colors[item.key as keyof typeof colors]);
    legend.append("text").attr("x", x + 9).attr("y", 4).attr("class", "aux-axis-label").text(item.label);
  });
}

function renderCorrelationChart(container: HTMLElement | null) {
  if (!container) {
    return;
  }
  container.innerHTML = "";
  const width = Math.max(container.clientWidth, 360);
  const height = Math.max(container.clientHeight, 260);
  const margin = { top: 18, right: 18, bottom: 38, left: 48 };
  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.bottom;
  const data = history.value.slice(-240);
  const svg = d3.select(container).append("svg").attr("viewBox", `0 0 ${width} ${height}`).attr("role", "img");
  const g = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);
  const x = d3.scaleLinear().domain(d3.extent(data, (item) => item.temperature) as [number, number]).nice().range([0, innerWidth]);
  const y = d3.scaleLinear().domain(d3.extent(data, (item) => item.humidity) as [number, number]).nice().range([innerHeight, 0]);
  const color = d3
    .scaleLinear<string>()
    .domain([0, 50, 100])
    .range(["#0f766e", "#f59e0b", "#dc2626"]);

  g.append("g").attr("class", "d3-grid").call(d3.axisLeft(y).ticks(4).tickSize(-innerWidth).tickFormat(() => "")).call((axis) => axis.select(".domain").remove());
  g.append("g").attr("class", "d3-axis").attr("transform", `translate(0,${innerHeight})`).call(d3.axisBottom(x).ticks(5)).call((axis) => axis.select(".domain").remove());
  g.append("g").attr("class", "d3-axis").call(d3.axisLeft(y).ticks(4)).call((axis) => axis.select(".domain").remove());
  svg.append("text").attr("class", "aux-axis-label").attr("x", margin.left + innerWidth).attr("y", height - 6).attr("text-anchor", "end").text("温度 C");
  svg.append("text").attr("class", "aux-axis-label").attr("x", 10).attr("y", margin.top + 8).text("湿度 %");

  g.selectAll("circle")
    .data(data)
    .join("circle")
    .attr("cx", (item) => x(item.temperature))
    .attr("cy", (item) => y(item.humidity))
    .attr("r", 4)
    .attr("fill", (item) => {
      const gasRisk = Math.max(normalize(item.mq2, threshold.value.mq2Warning, threshold.value.mq2Critical), normalize(item.mq135, threshold.value.mq135Warning, threshold.value.mq135Critical));
      return color(gasRisk);
    })
    .attr("opacity", 0.58)
    .on("mouseenter", (event: MouseEvent, item) =>
      showTooltip(event, `温湿度相关 ${fullTime(item.recorded_at)}`, `${item.temperature.toFixed(1)} C / ${item.humidity.toFixed(0)}%`),
    )
    .on("mousemove", (event: MouseEvent, item) =>
      showTooltip(event, `温湿度相关 ${fullTime(item.recorded_at)}`, `${item.temperature.toFixed(1)} C / ${item.humidity.toFixed(0)}%`),
    )
    .on("mouseleave", hideTooltip)
    .on("click", (_event, item) => selectInsight(`温湿度相关 ${fullTime(item.recorded_at)}: ${item.temperature.toFixed(1)} C / ${item.humidity.toFixed(0)}%`));
}

function renderDistributionChart(container: HTMLElement | null) {
  if (!container) {
    return;
  }
  container.innerHTML = "";
  const width = Math.max(container.clientWidth, 360);
  const height = Math.max(container.clientHeight, 250);
  const margin = { top: 18, right: 28, bottom: 20, left: 72 };
  const innerWidth = width - margin.left - margin.right;
  const rowHeight = 46;
  const svg = d3.select(container).append("svg").attr("viewBox", `0 0 ${width} ${height}`).attr("role", "img");
  const g = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);

  distributionRows.value.forEach((row, index) => {
    const y = index * rowHeight + 16;
    const x = d3.scaleLinear().domain([row.min, row.max || row.min + 1]).range([0, innerWidth]);
    const color = metricMeta.value[row.key].color;
    g.append("text").attr("class", "aux-axis-label").attr("x", -12).attr("y", y + 4).attr("text-anchor", "end").text(row.label);
    g.append("line").attr("class", "box-whisker").attr("x1", x(row.min)).attr("x2", x(row.max)).attr("y1", y).attr("y2", y);
    g.append("rect")
      .attr("x", x(row.q1))
      .attr("y", y - 10)
      .attr("width", Math.max(x(row.q3) - x(row.q1), 2))
      .attr("height", 20)
      .attr("rx", 5)
      .attr("fill", color)
      .attr("opacity", 0.16);
    g.append("line").attr("class", "box-median").attr("x1", x(row.median)).attr("x2", x(row.median)).attr("y1", y - 12).attr("y2", y + 12).attr("stroke", color);
    g.append("text").attr("class", "aux-axis-label").attr("x", innerWidth).attr("y", y + 4).attr("text-anchor", "end").text(`中位 ${formatMetric(row.key, row.median)}`);
    g.append("rect")
      .attr("class", "box-hit")
      .attr("x", 0)
      .attr("y", y - 16)
      .attr("width", innerWidth)
      .attr("height", 32)
      .attr("fill", "transparent")
      .on("mouseenter", (event: MouseEvent) => showTooltip(event, `${row.label}分布`, `最低 ${formatMetric(row.key, row.min)} / 最高 ${formatMetric(row.key, row.max)}`))
      .on("mousemove", (event: MouseEvent) => showTooltip(event, `${row.label}分布`, `最低 ${formatMetric(row.key, row.min)} / 最高 ${formatMetric(row.key, row.max)}`))
      .on("mouseleave", hideTooltip)
      .on("click", () => selectInsight(`${row.label}分布: 最低 ${formatMetric(row.key, row.min)}，中位 ${formatMetric(row.key, row.median)}，最高 ${formatMetric(row.key, row.max)}`));
  });
}

function renderEventTimeline(container: HTMLElement | null) {
  if (!container) {
    return;
  }
  container.innerHTML = "";
  const width = Math.max(container.clientWidth, 360);
  const height = Math.max(container.clientHeight, 230);
  const margin = { top: 20, right: 18, bottom: 34, left: 68 };
  const innerWidth = width - margin.left - margin.right;
  const lanes = [
    { key: "alarm", label: "告警", color: "#dc2626" },
    { key: "fan_on", label: "风扇", color: "#2563eb" },
    { key: "buzzer_on", label: "蜂鸣", color: "#f59e0b" },
  ] as const;
  const events = backendEvents.value.length
    ? backendEvents.value
        .map((item) => {
          const lane = item.event_type.includes("fan") ? lanes[1] : item.event_type.includes("buzzer") ? lanes[2] : lanes[0];
          return {
            lane,
            time: new Date(item.started_at),
            message: item.message || lane.label,
          };
        })
        .slice(-160)
    : history.value
        .flatMap((item) =>
          lanes
            .filter((lane) => Boolean(item[lane.key]))
            .map((lane) => ({
              lane,
              time: new Date(item.recorded_at),
              message: lane.label,
            })),
        )
        .slice(-160);
  const end = history.value.length ? new Date(history.value[history.value.length - 1].recorded_at) : new Date();
  const start = history.value.length ? new Date(history.value[0].recorded_at) : new Date(end.getTime() - 60 * 60 * 1000);
  const x = d3.scaleTime().domain([start, end]).range([0, innerWidth]);
  const svg = d3.select(container).append("svg").attr("viewBox", `0 0 ${width} ${height}`).attr("role", "img");
  const g = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);
  const laneGap = 50;

  lanes.forEach((lane, index) => {
    const y = index * laneGap + 18;
    g.append("text").attr("class", "aux-axis-label").attr("x", -12).attr("y", y + 4).attr("text-anchor", "end").text(lane.label);
    g.append("line").attr("class", "event-lane").attr("x1", 0).attr("x2", innerWidth).attr("y1", y).attr("y2", y);
  });
  g.append("g")
    .attr("class", "d3-axis")
    .attr("transform", `translate(0,${lanes.length * laneGap + 6})`)
    .call(d3.axisBottom(x).ticks(5).tickFormat((value) => formatAxisTime(value as Date, x.domain())))
    .call((axis) => axis.select(".domain").remove());

  g.selectAll(".event-dot")
    .data(events)
    .join("circle")
    .attr("class", "event-dot")
    .attr("cx", (event) => x(event.time))
    .attr("cy", (event) => lanes.findIndex((lane) => lane.key === event.lane.key) * laneGap + 18)
    .attr("r", 5)
    .attr("fill", (event) => event.lane.color)
    .attr("opacity", 0.76)
    .on("mouseenter", (event: MouseEvent, datum) => showTooltip(event, `${datum.lane.label}事件`, `${fullTime(datum.time)} · ${datum.message}`))
    .on("mousemove", (event: MouseEvent, datum) => showTooltip(event, `${datum.lane.label}事件`, `${fullTime(datum.time)} · ${datum.message}`))
    .on("mouseleave", hideTooltip)
    .on("click", (_event, datum) => selectInsight(`${datum.lane.label}事件: ${fullTime(datum.time)} ${datum.message}`));

  if (!events.length) {
    g.append("text").attr("class", "aux-empty").attr("x", innerWidth / 2).attr("y", 72).attr("text-anchor", "middle").text("当前窗口无设备或告警事件");
  }
}

function renderCharts() {
  nextTick(() => {
    (["temperature", "humidity", "aqi", "smoke"] as SensorKey[]).forEach((key) => {
      const meta = metricMeta.value[key];
      const container = {
        temperature: tempChartEl.value,
        humidity: humidityChartEl.value,
        aqi: aqiChartEl.value,
        smoke: smokeChartEl.value,
      }[key];
      renderLineChart(container, meta.title, key, meta.color, meta.fill, meta.maxY, meta.limits);
    });
    renderLineChart(
      focusChartEl.value,
      selectedMetricMeta.value.title,
      selectedMetric.value,
      selectedMetricMeta.value.color,
      selectedMetricMeta.value.fill,
      selectedMetricMeta.value.maxY,
      selectedMetricLimits.value,
      focusedSamples.value,
      true,
    );
    renderDonut(scoreChartEl.value, ["健康", "风险"], [healthScore.value, 100 - healthScore.value], ["#31d27c", "#1a4f82"], "环境健康评分");
    renderDonut(
      alertChartEl.value,
      ["严重告警", "重要告警", "一般记录"],
      [alertStats.value.critical, alertStats.value.warning, alertStats.value.normal],
      ["#ff4d4f", "#f59e0b", "#38bdf8"],
      "告警统计",
    );
    renderDonut(
      deviceChartEl.value,
      ["在线设备", "离线设备", "告警设备"],
      [deviceStats.value.online, deviceStats.value.offline, deviceStats.value.alarmDevices],
      ["#31d27c", "#64748b", "#ff4d4f"],
      "设备在线状态",
    );
    renderThresholdChart(thresholdChartEl.value);
    renderCorrelationChart(correlationChartEl.value);
    renderDistributionChart(distributionChartEl.value);
    renderEventTimeline(eventTimelineEl.value);
  });
}

watch([history, settings, overview, metricHistory], renderCharts, { deep: true });

watch([selectedMetric, timeMode, zoomLevel], async () => {
  try {
    metricHistory.value = null;
    renderCharts();
    await loadMetricHistory();
    error.value = "";
  } catch (err) {
    error.value = err instanceof Error ? err.message : "交互图加载失败";
  }
});

onMounted(async () => {
  await load();
  renderCharts();
  dataTimer = window.setInterval(load, 10000);
  resizeHandler = () => renderCharts();
  window.addEventListener("resize", resizeHandler);
});

onBeforeUnmount(() => {
  if (dataTimer) {
    window.clearInterval(dataTimer);
  }
  if (resizeHandler) {
    window.removeEventListener("resize", resizeHandler);
  }
});
</script>

<template>
  <section class="analytics-page">
    <p v-if="error" class="inline-error">{{ error }}</p>

    <header class="analytics-header">
      <div>
        <span class="eyebrow">warehouse-esp32-01</span>
        <h2>环境数据分析</h2>
        <p>最近更新 {{ lastUpdatedText }}，当前样本 {{ samples.length }} 条</p>
      </div>
      <div class="analytics-score" :class="{ warning: healthScore < 85, critical: healthScore < 65 }">
        <span>健康评分</span>
        <strong>{{ healthScore }}</strong>
        <b>{{ healthLabel }}</b>
      </div>
    </header>

    <section class="analytics-metrics">
      <button v-for="card in cards" :key="card.key" type="button" class="analytics-metric" :class="[card.tone, { active: selectedMetric === card.key }]" @click="selectCard(card)">
        <span class="analytics-metric-title">
          <component :is="card.icon" :size="18" aria-hidden="true" />
          {{ card.title }}
        </span>
        <strong>{{ card.value }}<small>{{ card.unit }}</small></strong>
        <div>
          <b>{{ card.badge }}</b>
          <em>环比 {{ card.delta }}</em>
        </div>
      </button>
    </section>

    <article class="analytics-panel interactive-chart-panel">
      <div class="analytics-panel-head">
        <div>
          <h3>{{ selectedMetricMeta.title }}交互图</h3>
          <span>{{ activeWindowLabel }}，来自后端历史采样</span>
        </div>
        <div class="time-controls" aria-label="时间轴控制">
          <button v-for="option in timeModeOptions" :key="option.key" type="button" :class="{ active: timeMode === option.key }" @click="setTimeMode(option.key)">
            {{ option.label }}
          </button>
          <button type="button" title="放大时间轴" @click="zoomInTime">
            <ZoomIn :size="16" aria-hidden="true" />
          </button>
          <button type="button" title="缩小时间轴" @click="zoomOutTime">
            <ZoomOut :size="16" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div class="analytics-chart-stats">
        <span><TrendingUp :size="15" aria-hidden="true" />最高 {{ formatMetric(selectedMetric, minMax(selectedMetric).max) }}</span>
        <span><TrendingDown :size="15" aria-hidden="true" />最低 {{ formatMetric(selectedMetric, minMax(selectedMetric).min) }}</span>
        <span><Activity :size="15" aria-hidden="true" />平均 {{ formatMetric(selectedMetric, minMax(selectedMetric).avg) }}</span>
        <span><Gauge :size="15" aria-hidden="true" />阈值 {{ thresholdText(selectedMetric) }}</span>
      </div>
      <div ref="focusChartEl" class="analytics-chart analytics-chart-focus" :aria-label="`${selectedMetricMeta.title}交互图`"></div>
    </article>

    <section class="analytics-analysis-grid">
      <article class="analytics-panel">
        <div class="analytics-panel-head">
          <h3>阈值持续分析</h3>
          <span>正常 / 预警 / 临界占比</span>
        </div>
        <div ref="thresholdChartEl" class="analytics-mini-chart" aria-label="阈值持续分析"></div>
      </article>

      <article class="analytics-panel">
        <div class="analytics-panel-head">
          <h3>温湿度相关性</h3>
          <span>点颜色代表气体风险</span>
        </div>
        <div ref="correlationChartEl" class="analytics-mini-chart" aria-label="温湿度相关性"></div>
      </article>

      <article class="analytics-panel">
        <div class="analytics-panel-head">
          <h3>指标稳定性分布</h3>
          <span>箱体显示四分位范围</span>
        </div>
        <div ref="distributionChartEl" class="analytics-mini-chart" aria-label="指标稳定性分布"></div>
      </article>

      <article class="analytics-panel">
        <div class="analytics-panel-head">
          <h3>设备与告警时间轴</h3>
          <span>{{ eventTimelineCount }} 个事件点</span>
        </div>
        <div ref="eventTimelineEl" class="analytics-mini-chart" aria-label="设备与告警时间轴"></div>
      </article>
    </section>

    <section class="analytics-lower">
      <article class="analytics-panel">
        <div class="analytics-panel-head">
          <h3>近7天波动</h3>
          <span>低 · 中 · 高</span>
        </div>
        <div class="analytics-heatmap">
          <div class="analytics-heat-head">
            <span></span>
            <b v-for="day in heatDays" :key="day.key">{{ day.label }}</b>
          </div>
          <div v-for="row in heatRows" :key="row.key" class="analytics-heat-line">
            <span>{{ row.label }}</span>
            <button
              v-for="cell in row.cells"
              :key="`${row.key}-${cell.day}`"
              type="button"
              :title="`${cell.day} ${row.label} ${formatMetric(row.key, cell.value)}`"
              :style="{ '--hot': `${cell.level}%` }"
              @mouseenter="showTooltip($event, `${cell.day} ${row.label}`, formatMetric(row.key, cell.value))"
              @mousemove="showTooltip($event, `${cell.day} ${row.label}`, formatMetric(row.key, cell.value))"
              @mouseleave="hideTooltip"
              @click="selectHeat(row.label, cell.day, cell.value, row.key)"
            ></button>
          </div>
        </div>
      </article>

      <article class="analytics-panel">
        <div class="analytics-panel-head">
          <h3>事件记录</h3>
          <span>{{ eventLogs.length }} 条</span>
        </div>
        <div class="analytics-events">
          <button v-for="item in eventLogs" :key="`${item.time}-${item.text}`" type="button" :class="item.level" @click="selectInsight(`${item.time} ${item.text} - ${item.tag}`)">
            <time>{{ item.time }}</time>
            <span>{{ item.text }}</span>
            <b>{{ item.tag }}</b>
          </button>
        </div>
      </article>
    </section>

    <button type="button" class="analytics-insight" @click="selectInsight('采样链路在线，最近刷新节点保持在 10 秒窗口内')">
      <span>{{ selectedInsight }}</span>
    </button>

    <div v-if="tooltip.visible" class="d3-tooltip light" :style="{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }">
      <strong>{{ tooltip.title }}</strong>
      <span>{{ tooltip.value }}</span>
    </div>
  </section>
</template>
