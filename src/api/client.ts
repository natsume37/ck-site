import type {
  AccessCard,
  AccessLog,
  AiAdvice,
  ControlCommand,
  DeviceSwitch,
  Overview,
  SensorReading,
  SensorHistoryResponse,
  SensorMetric,
  TokenResponse,
  User,
  WarehouseSettings,
} from "../types/api";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, token?: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });

  if (!response.ok) {
    let message = `请求失败 (${response.status})`;
    try {
      const data = await response.json();
      message = data.detail ?? message;
    } catch {
      // Keep the generic message when the server returned no JSON body.
    }
    throw new ApiError(message, response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export const api = {
  login(username: string, password: string) {
    return request<TokenResponse>("/api/auth/login", undefined, {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
  },
  me(token: string) {
    return request<User>("/api/auth/me", token);
  },
  overview(token: string) {
    return request<Overview>("/api/overview", token);
  },
  sensorHistory(token: string, limit = 96) {
    return request<SensorReading[]>(`/api/sensors/history?limit=${limit}`, token);
  },
  sensorMetricHistory(
    token: string,
    params: {
      metric: SensorMetric;
      bucket: "raw" | "1m" | "1h";
      from: string;
      to: string;
      device_id?: string;
      zone_id?: string;
      limit?: number;
    },
  ) {
    const query = new URLSearchParams({
      metric: params.metric,
      bucket: params.bucket,
      from: params.from,
      to: params.to,
      device_id: params.device_id ?? "warehouse-esp32-01",
      zone_id: params.zone_id ?? "main",
      limit: String(params.limit ?? 4000),
    });
    return request<SensorHistoryResponse>(`/api/sensors/history/query?${query.toString()}`, token);
  },
  cards(token: string) {
    return request<AccessCard[]>("/api/access/cards", token);
  },
  createCard(token: string, payload: Pick<AccessCard, "uid" | "owner" | "department" | "status" | "note">) {
    return request<AccessCard>("/api/access/cards", token, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  updateCard(token: string, id: number, payload: Partial<Pick<AccessCard, "owner" | "department" | "status" | "note">>) {
    return request<AccessCard>(`/api/access/cards/${id}`, token, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  deleteCard(token: string, id: number) {
    return request<void>(`/api/access/cards/${id}`, token, {
      method: "DELETE",
    });
  },
  accessLogs(token: string) {
    return request<AccessLog[]>("/api/access/logs?limit=80", token);
  },
  devices(token: string) {
    return request<DeviceSwitch[]>("/api/devices", token);
  },
  updateDevice(token: string, key: string, state: boolean, mode: "auto" | "manual") {
    return request<DeviceSwitch>(`/api/devices/${key}`, token, {
      method: "PATCH",
      body: JSON.stringify({ state, mode, device_id: "warehouse-esp32-01" }),
    });
  },
  commands(token: string) {
    return request<ControlCommand[]>("/api/devices/commands?limit=20", token);
  },
  advice(token: string) {
    return request<AiAdvice>("/api/ai/advice", token);
  },
  settings(token: string) {
    return request<WarehouseSettings>("/api/settings", token);
  },
  updateSettings(token: string, payload: Omit<WarehouseSettings, "id" | "updated_at">) {
    return request<WarehouseSettings>("/api/settings", token, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
};
