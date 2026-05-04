<script setup lang="ts">
import { reactive } from "vue";
import { KeyRound, LogIn, UserRound, Warehouse } from "lucide-vue-next";

defineProps<{
  loading: boolean;
  error: string;
}>();

const emit = defineEmits<{
  submit: [{ username: string; password: string }];
}>();

const form = reactive({
  username: "",
  password: "",
});

function submit() {
  emit("submit", { ...form });
}
</script>

<template>
  <main class="login-page">
    <section class="login-panel">
      <div class="login-brand">
        <Warehouse :size="34" aria-hidden="true" />
        <div>
          <span>ESP32</span>
          <h1>仓库温湿度管理系统</h1>
        </div>
      </div>

      <form class="login-form" @submit.prevent="submit">
        <label>
          <span>账号</span>
          <div class="input-wrap">
            <UserRound :size="18" aria-hidden="true" />
            <input v-model.trim="form.username" name="username" autocomplete="username" required />
          </div>
        </label>
        <label>
          <span>密码</span>
          <div class="input-wrap">
            <KeyRound :size="18" aria-hidden="true" />
            <input v-model="form.password" name="password" type="password" autocomplete="current-password" required />
          </div>
        </label>
        <p v-if="error" class="form-error">{{ error }}</p>
        <button class="primary-button" type="submit" :disabled="loading">
          <LogIn :size="18" aria-hidden="true" />
          <span>{{ loading ? "登录中" : "登录" }}</span>
        </button>
      </form>
    </section>
  </main>
</template>
