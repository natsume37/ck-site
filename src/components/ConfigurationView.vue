<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { Bell, Gauge, RefreshCw, Save, Smartphone, Thermometer, Waves, Wind } from "lucide-vue-next";
import { api } from "../api/client";
import type { WarehouseSettings } from "../types/api";

const props = defineProps<{
  token: string;
}>();

const form = reactive<Omit<WarehouseSettings, "id" | "updated_at">>({
  temperature_warning: 30,
  temperature_critical: 35,
  humidity_min: 35,
  humidity_max: 75,
  mq2_warning: 1800,
  mq2_critical: 2500,
  mq135_warning: 1800,
  mq135_critical: 2500,
  admin_phone: "",
  sms_enabled: false,
  notify_on_alarm: true,
  notify_on_access_denied: false,
});

const updatedAt = ref("");
const error = ref("");
const message = ref("");
const loading = ref(false);
const saving = ref(false);

const thresholdValid = computed(() => {
  return (
    form.temperature_warning <= form.temperature_critical &&
    form.humidity_min < form.humidity_max &&
    form.mq2_warning <= form.mq2_critical &&
    form.mq135_warning <= form.mq135_critical &&
    (!form.sms_enabled || form.admin_phone.trim().length > 0)
  );
});

function applySettings(settings: WarehouseSettings) {
  form.temperature_warning = settings.temperature_warning;
  form.temperature_critical = settings.temperature_critical;
  form.humidity_min = settings.humidity_min;
  form.humidity_max = settings.humidity_max;
  form.mq2_warning = settings.mq2_warning;
  form.mq2_critical = settings.mq2_critical;
  form.mq135_warning = settings.mq135_warning;
  form.mq135_critical = settings.mq135_critical;
  form.admin_phone = settings.admin_phone;
  form.sms_enabled = settings.sms_enabled;
  form.notify_on_alarm = settings.notify_on_alarm;
  form.notify_on_access_denied = settings.notify_on_access_denied;
  updatedAt.value = settings.updated_at;
}

function formatTime(value: string) {
  if (!value) {
    return "--";
  }
  return new Date(value).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

async function load() {
  loading.value = true;
  message.value = "";
  try {
    applySettings(await api.settings(props.token));
    error.value = "";
  } catch (err) {
    error.value = err instanceof Error ? err.message : "配置加载失败";
  } finally {
    loading.value = false;
  }
}

async function save() {
  if (!thresholdValid.value) {
    error.value = "请检查阈值顺序和通知手机号";
    return;
  }
  saving.value = true;
  message.value = "";
  try {
    applySettings(await api.updateSettings(props.token, { ...form, admin_phone: form.admin_phone.trim() }));
    error.value = "";
    message.value = "配置已保存";
  } catch (err) {
    error.value = err instanceof Error ? err.message : "配置保存失败";
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<template>
  <section class="view-stack">
    <p v-if="error" class="inline-error">{{ error }}</p>
    <p v-if="message" class="inline-success">{{ message }}</p>

    <section class="settings-hero">
      <div>
        <span class="eyebrow">Warehouse policy</span>
        <h2>系统配置</h2>
      </div>
      <div class="settings-meta">
        <span>最后更新</span>
        <strong>{{ formatTime(updatedAt) }}</strong>
      </div>
      <button class="secondary-button" type="button" :disabled="loading" @click="load">
        <RefreshCw :size="18" aria-hidden="true" />
        <span>{{ loading ? "加载中" : "刷新" }}</span>
      </button>
    </section>

    <form class="settings-layout" @submit.prevent="save">
      <article class="panel settings-card wide">
        <div class="panel-head">
          <div>
            <span class="eyebrow">Thresholds</span>
            <h2>环境阈值</h2>
          </div>
          <Gauge :size="22" aria-hidden="true" />
        </div>

        <div class="settings-grid">
          <label>
            <span><Thermometer :size="16" aria-hidden="true" /> 温度预警 C</span>
            <input v-model.number="form.temperature_warning" type="number" step="0.1" min="-20" max="80" />
          </label>
          <label>
            <span><Thermometer :size="16" aria-hidden="true" /> 温度危险 C</span>
            <input v-model.number="form.temperature_critical" type="number" step="0.1" min="-20" max="80" />
          </label>
          <label>
            <span><Waves :size="16" aria-hidden="true" /> 湿度下限 %</span>
            <input v-model.number="form.humidity_min" type="number" step="1" min="0" max="100" />
          </label>
          <label>
            <span><Waves :size="16" aria-hidden="true" /> 湿度上限 %</span>
            <input v-model.number="form.humidity_max" type="number" step="1" min="0" max="100" />
          </label>
          <label>
            <span><Wind :size="16" aria-hidden="true" /> MQ-2 预警</span>
            <input v-model.number="form.mq2_warning" type="number" step="1" min="0" max="4095" />
          </label>
          <label>
            <span><Wind :size="16" aria-hidden="true" /> MQ-2 危险</span>
            <input v-model.number="form.mq2_critical" type="number" step="1" min="0" max="4095" />
          </label>
          <label>
            <span><Wind :size="16" aria-hidden="true" /> MQ-135 预警</span>
            <input v-model.number="form.mq135_warning" type="number" step="1" min="0" max="4095" />
          </label>
          <label>
            <span><Wind :size="16" aria-hidden="true" /> MQ-135 危险</span>
            <input v-model.number="form.mq135_critical" type="number" step="1" min="0" max="4095" />
          </label>
        </div>
      </article>

      <article class="panel settings-card">
        <div class="panel-head">
          <div>
            <span class="eyebrow">Notifications</span>
            <h2>通知管理员</h2>
          </div>
          <Bell :size="22" aria-hidden="true" />
        </div>

        <label>
          <span><Smartphone :size="16" aria-hidden="true" /> 管理员手机号</span>
          <input v-model.trim="form.admin_phone" inputmode="tel" placeholder="例如 13800138000" maxlength="32" />
        </label>

        <div class="toggle-list">
          <label class="toggle-row">
            <input v-model="form.sms_enabled" type="checkbox" />
            <span>启用短信通知</span>
          </label>
          <label class="toggle-row">
            <input v-model="form.notify_on_alarm" type="checkbox" />
            <span>环境报警时通知</span>
          </label>
          <label class="toggle-row">
            <input v-model="form.notify_on_access_denied" type="checkbox" />
            <span>门禁拦截时通知</span>
          </label>
        </div>

        <button class="primary-button settings-save" type="submit" :disabled="saving || !thresholdValid">
          <Save :size="18" aria-hidden="true" />
          <span>{{ saving ? "保存中" : "保存配置" }}</span>
        </button>
      </article>
    </form>
  </section>
</template>
