<script setup lang="ts">
import { onMounted, reactive, ref } from "vue";
import { BadgePlus, CheckCircle2, CircleSlash, RefreshCw, Trash2 } from "lucide-vue-next";
import { api } from "../api/client";
import type { AccessCard, AccessLog } from "../types/api";

const props = defineProps<{
  token: string;
}>();

const cards = ref<AccessCard[]>([]);
const logs = ref<AccessLog[]>([]);
const error = ref("");
const saving = ref(false);

const form = reactive({
  uid: "",
  owner: "",
  department: "",
  status: "active" as "active" | "disabled" | "lost",
  note: "",
});

function statusText(status: string) {
  return status === "active" ? "启用" : status === "lost" ? "挂失" : "停用";
}

function formatTime(value: string) {
  return new Date(value).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

async function load() {
  try {
    const [cardData, logData] = await Promise.all([api.cards(props.token), api.accessLogs(props.token)]);
    cards.value = cardData;
    logs.value = logData;
    error.value = "";
  } catch (err) {
    error.value = err instanceof Error ? err.message : "门禁数据加载失败";
  }
}

async function createCard() {
  saving.value = true;
  try {
    await api.createCard(props.token, { ...form });
    form.uid = "";
    form.owner = "";
    form.department = "";
    form.status = "active";
    form.note = "";
    await load();
  } catch (err) {
    error.value = err instanceof Error ? err.message : "保存失败";
  } finally {
    saving.value = false;
  }
}

async function setStatus(card: AccessCard, status: "active" | "disabled" | "lost") {
  await api.updateCard(props.token, card.id, { status });
  await load();
}

async function removeCard(card: AccessCard) {
  await api.deleteCard(props.token, card.id);
  await load();
}

onMounted(load);
</script>

<template>
  <section class="view-stack">
    <p v-if="error" class="inline-error">{{ error }}</p>

    <section class="content-grid">
      <article class="panel">
        <div class="panel-head">
          <div>
            <span class="eyebrow">RFID</span>
            <h2>新增门禁卡</h2>
          </div>
          <BadgePlus :size="22" aria-hidden="true" />
        </div>
        <form class="stack-form" @submit.prevent="createCard">
          <label>
            <span>UID</span>
            <input v-model.trim="form.uid" required maxlength="32" />
          </label>
          <label>
            <span>持有人</span>
            <input v-model.trim="form.owner" required maxlength="96" />
          </label>
          <label>
            <span>部门</span>
            <input v-model.trim="form.department" maxlength="96" />
          </label>
          <label>
            <span>状态</span>
            <select v-model="form.status">
              <option value="active">启用</option>
              <option value="disabled">停用</option>
              <option value="lost">挂失</option>
            </select>
          </label>
          <label>
            <span>备注</span>
            <textarea v-model.trim="form.note" maxlength="500"></textarea>
          </label>
          <button class="primary-button" type="submit" :disabled="saving">
            <BadgePlus :size="18" aria-hidden="true" />
            <span>{{ saving ? "保存中" : "保存卡片" }}</span>
          </button>
        </form>
      </article>

      <article class="panel wide">
        <div class="panel-head">
          <div>
            <span class="eyebrow">Cards</span>
            <h2>门禁卡列表</h2>
          </div>
          <button class="icon-button" type="button" title="刷新" @click="load">
            <RefreshCw :size="18" aria-hidden="true" />
          </button>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>UID</th>
                <th>持有人</th>
                <th>部门</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="card in cards" :key="card.id">
                <td class="mono">{{ card.uid }}</td>
                <td>{{ card.owner }}</td>
                <td>{{ card.department || "-" }}</td>
                <td><span class="status-pill" :class="card.status">{{ statusText(card.status) }}</span></td>
                <td class="row-actions">
                  <button class="icon-button" type="button" title="启用" @click="setStatus(card, 'active')">
                    <CheckCircle2 :size="16" aria-hidden="true" />
                  </button>
                  <button class="icon-button" type="button" title="停用" @click="setStatus(card, 'disabled')">
                    <CircleSlash :size="16" aria-hidden="true" />
                  </button>
                  <button class="icon-button danger-button" type="button" title="删除" @click="removeCard(card)">
                    <Trash2 :size="16" aria-hidden="true" />
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </article>
    </section>

    <article class="panel">
      <div class="panel-head">
        <div>
          <span class="eyebrow">Logs</span>
          <h2>通行记录</h2>
        </div>
      </div>
      <div class="log-list">
        <div v-for="log in logs" :key="log.id" class="log-row">
          <span class="status-dot" :class="{ denied: !log.allowed }"></span>
          <strong>{{ log.owner || "未知卡" }}</strong>
          <span class="mono">{{ log.uid }}</span>
          <span>{{ log.direction === "out" ? "出库" : "入库" }}</span>
          <span>{{ log.reason }}</span>
          <time>{{ formatTime(log.created_at) }}</time>
        </div>
      </div>
    </article>
  </section>
</template>
