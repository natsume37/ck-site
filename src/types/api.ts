export interface User {
  id: number;
  username: string;
  email: string;
  full_name: string;
  role: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface SensorReading {
  id: number;
  device_id: string;
  zone_id: string;
  temperature: number;
  humidity: number;
  mq2: number;
  mq135: number;
  fan_on: boolean;
  buzzer_on: boolean;
  alarm: boolean;
  rfid_uid: string | null;
  recorded_at: string;
  received_at: string | null;
}

export type SensorMetric = "temperature" | "humidity" | "aqi" | "smoke";
export type HistoryBucket = "raw" | "1m" | "1h";

export interface SensorHistoryPoint extends SensorReading {
  mq2: number;
  mq135: number;
  sample_count: number;
}

export interface SensorHistoryStats {
  min: number;
  max: number;
  avg: number;
  count: number;
}

export interface SensorHistoryThreshold {
  label: string;
  value: number;
  severity: "warning" | "critical" | "info";
}

export interface SensorEvent {
  id: number;
  device_id: string;
  zone_id: string;
  event_type: string;
  metric: string | null;
  severity: string;
  started_at: string;
  ended_at: string | null;
  peak_value: number | null;
  threshold_value: number | null;
  message: string;
  acknowledged_at: string | null;
}

export interface SensorHistoryResponse {
  metric: SensorMetric;
  bucket: HistoryBucket;
  timezone: string;
  from_at: string;
  to_at: string;
  stats: SensorHistoryStats;
  thresholds: SensorHistoryThreshold[];
  events: SensorEvent[];
  points: SensorHistoryPoint[];
}

export interface DeviceSwitch {
  id: number;
  key: string;
  name: string;
  state: boolean;
  mode: "auto" | "manual" | string;
  updated_at: string;
}

export interface AccessCard {
  id: number;
  uid: string;
  owner: string;
  department: string;
  status: "active" | "disabled" | "lost" | string;
  note: string;
  created_at: string;
  updated_at: string;
}

export interface AccessLog {
  id: number;
  uid: string;
  owner: string;
  direction: string;
  allowed: boolean;
  reason: string;
  device_id: string;
  created_at: string;
}

export interface AiAdvice {
  severity: "normal" | "warning" | "critical";
  risk_score: number;
  summary: string;
  actions: string[];
  generated_at: string;
}

export interface Overview {
  latest: SensorReading | null;
  devices: DeviceSwitch[];
  active_cards: number;
  today_access_count: number;
  today_denied_count: number;
  advice: AiAdvice;
}

export interface ControlCommand {
  id: number;
  device_id: string;
  switch_key: string;
  target_state: boolean;
  mode: string;
  status: string;
  created_at: string;
  sent_at: string | null;
  acked_at: string | null;
}

export interface WarehouseSettings {
  id: number;
  temperature_warning: number;
  temperature_critical: number;
  humidity_min: number;
  humidity_max: number;
  mq2_warning: number;
  mq2_critical: number;
  mq135_warning: number;
  mq135_critical: number;
  admin_phone: string;
  sms_enabled: boolean;
  notify_on_alarm: boolean;
  notify_on_access_denied: boolean;
  updated_at: string;
}
