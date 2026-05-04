<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { Activity, BarChart3, DoorOpen, LogOut, Power, SlidersHorizontal, Sparkles, Warehouse } from "lucide-vue-next";
import { api, ApiError } from "./api/client";
import type { User } from "./types/api";
import LoginView from "./components/LoginView.vue";
import DashboardView from "./components/DashboardView.vue";
import DataVisualizationView from "./components/DataVisualizationView.vue";
import AccessView from "./components/AccessView.vue";
import DevicesView from "./components/DevicesView.vue";
import AiAdviceView from "./components/AiAdviceView.vue";
import ConfigurationView from "./components/ConfigurationView.vue";

type ViewKey = "dashboard" | "visualization" | "access" | "devices" | "settings" | "ai";

const token = ref(localStorage.getItem("cangku_token") ?? "");
const user = ref<User | null>(null);
const activeView = ref<ViewKey>("dashboard");
const loginError = ref("");
const loading = ref(false);

const tabs = [
  { key: "dashboard" as const, label: "环境看板", icon: Activity },
  { key: "visualization" as const, label: "数据大屏", icon: BarChart3 },
  { key: "access" as const, label: "门禁管理", icon: DoorOpen },
  { key: "devices" as const, label: "手动控制", icon: Power },
  { key: "settings" as const, label: "系统配置", icon: SlidersHorizontal },
  { key: "ai" as const, label: "AI 建议", icon: Sparkles },
];

const title = computed(() => tabs.find((item) => item.key === activeView.value)?.label ?? "环境看板");

async function login(payload: { username: string; password: string }) {
  loading.value = true;
  loginError.value = "";
  try {
    const result = await api.login(payload.username, payload.password);
    token.value = result.access_token;
    user.value = result.user;
    localStorage.setItem("cangku_token", result.access_token);
  } catch (error) {
    loginError.value = error instanceof ApiError ? error.message : "登录失败";
  } finally {
    loading.value = false;
  }
}

function logout() {
  token.value = "";
  user.value = null;
  localStorage.removeItem("cangku_token");
}

onMounted(async () => {
  if (!token.value) {
    return;
  }
  try {
    user.value = await api.me(token.value);
  } catch {
    logout();
  }
});
</script>

<template>
  <LoginView v-if="!token || !user" :loading="loading" :error="loginError" @submit="login" />
  <div v-else class="app-shell">
    <aside class="sidebar">
      <div class="brand">
        <Warehouse :size="28" aria-hidden="true" />
        <div>
          <strong>仓库环境</strong>
          <span>ESP32 控制台</span>
        </div>
      </div>

      <nav class="nav-list" aria-label="主导航">
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          :class="{ active: activeView === tab.key }"
          @click="activeView = tab.key"
        >
          <component :is="tab.icon" :size="18" aria-hidden="true" />
          <span>{{ tab.label }}</span>
        </button>
      </nav>
    </aside>

    <section class="workspace">
      <header class="topbar">
        <div>
          <span class="eyebrow">warehouse-esp32-01</span>
          <h1>{{ title }}</h1>
        </div>
        <div class="user-block">
          <span>{{ user.full_name || user.username }}</span>
          <button class="icon-button" type="button" title="退出登录" @click="logout">
            <LogOut :size="18" aria-hidden="true" />
          </button>
        </div>
      </header>

      <main>
        <DashboardView v-if="activeView === 'dashboard'" :token="token" />
        <DataVisualizationView v-else-if="activeView === 'visualization'" :token="token" />
        <AccessView v-else-if="activeView === 'access'" :token="token" />
        <DevicesView v-else-if="activeView === 'devices'" :token="token" />
        <ConfigurationView v-else-if="activeView === 'settings'" :token="token" />
        <AiAdviceView v-else :token="token" />
      </main>
    </section>
  </div>
</template>
