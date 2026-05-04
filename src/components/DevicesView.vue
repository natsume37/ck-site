<script setup lang="ts">
import { onMounted, ref } from "vue";
import { BellRing, Fan, Power, RefreshCw, RotateCcw } from "lucide-vue-next";
import { api } from "../api/client";
import type { ControlCommand, DeviceSwitch } from "../types/api";

const props = defineProps<{
  token: string;
}>();

const devices = ref<DeviceSwitch[]>([]);
const commands = ref<ControlCommand[]>([]);
const error = ref("");

function deviceIcon(key: string) {
  return key === "fan" ? Fan : BellRing;
}

function formatTime(value: string | null) {
  if (!value) {
    return "-";
  }
  return new Date(value).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

async function load() {
  try {
    const [deviceData, commandData] = await Promise.all([api.devices(props.token), api.commands(props.token)]);
    devices.value = deviceData;
    commands.value = commandData;
    error.value = "";
  } catch (err) {
    error.value = err instanceof Error ? err.message : "设备数据加载失败";
  }
}

async function toggle(device: DeviceSwitch) {
  await api.updateDevice(props.token, device.key, !device.state, "manual");
  await load();
}

async function setAuto(device: DeviceSwitch) {
  await api.updateDevice(props.token, device.key, device.state, "auto");
  await load();
}

onMounted(load);
</script>

<template>
  <section class="view-stack">
    <p v-if="error" class="inline-error">{{ error }}</p>

    <section class="device-grid">
      <article v-for="device in devices" :key="device.key" class="device-card">
        <div class="device-main">
          <component :is="deviceIcon(device.key)" :size="28" aria-hidden="true" />
          <div>
            <h2>{{ device.name }}</h2>
            <span>{{ device.mode === "auto" ? "自动联动" : "手动控制" }}</span>
          </div>
        </div>
        <strong :class="device.state ? 'state-on' : 'state-off'">{{ device.state ? "开启" : "关闭" }}</strong>
        <div class="device-actions">
          <button class="primary-button" type="button" @click="toggle(device)">
            <Power :size="18" aria-hidden="true" />
            <span>{{ device.state ? "关闭" : "开启" }}</span>
          </button>
          <button class="secondary-button" type="button" @click="setAuto(device)">
            <RotateCcw :size="18" aria-hidden="true" />
            <span>自动</span>
          </button>
        </div>
      </article>
    </section>

    <article class="panel">
      <div class="panel-head">
        <div>
          <span class="eyebrow">Commands</span>
          <h2>控制命令</h2>
        </div>
        <button class="icon-button" type="button" title="刷新" @click="load">
          <RefreshCw :size="18" aria-hidden="true" />
        </button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>设备</th>
              <th>目标</th>
              <th>模式</th>
              <th>状态</th>
              <th>创建时间</th>
              <th>确认时间</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="command in commands" :key="command.id">
              <td>{{ command.switch_key }}</td>
              <td>{{ command.target_state ? "开启" : "关闭" }}</td>
              <td>{{ command.mode === "auto" ? "自动" : "手动" }}</td>
              <td><span class="status-pill">{{ command.status }}</span></td>
              <td>{{ formatTime(command.created_at) }}</td>
              <td>{{ formatTime(command.acked_at) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </article>
  </section>
</template>
