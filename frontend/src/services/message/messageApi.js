import createServiceClient from "../../utils/serviceClient";

const baseURL = import.meta.env.VITE_MESSAGE_SERVICE_URL || "http://localhost:8080";
const messageClient = createServiceClient(baseURL);

let cachedDeviceId = null;

const createDeviceId = () => (
  typeof window.crypto?.randomUUID === "function"
    ? window.crypto.randomUUID()
    : `device-${Date.now()}-${Math.random().toString(36).slice(2)}`
);

const getDeviceId = () => {
  if (cachedDeviceId) return cachedDeviceId;
  const key = "notell.message.deviceId";
  try {
    cachedDeviceId = window.localStorage.getItem(key);
    if (!cachedDeviceId) {
      cachedDeviceId = createDeviceId();
      window.localStorage.setItem(key, cachedDeviceId);
    }
  } catch {
    // Keep a stable in-memory ID for this page session when storage is blocked.
    cachedDeviceId = createDeviceId();
  }
  return cachedDeviceId;
};

export const messageAPI = {
  listDevices: async () => (await messageClient.get("/v1/devices", { params: { currentDeviceId: getDeviceId() } })).data,
  revokeDevice: async (deviceId) => (await messageClient.delete(`/v1/devices/${encodeURIComponent(deviceId)}`)).data,
  listConversations: async () => (await messageClient.get("/v1/conversations")).data,
  createConversation: async (payload) => (await messageClient.post("/v1/conversations", payload)).data,
  history: async (id, limit = 50, before = "") => (await messageClient.get(`/v1/conversations/${id}/messages`, { params: { limit, ...(before ? { before } : {}) } })).data,
  historyAfter: async (id, limit = 100, after = "") => (await messageClient.get(`/v1/conversations/${id}/messages`, { params: { limit, ...(after ? { after } : {}) } })).data,
  markDeliveredThrough: async (id, messageId) => (await messageClient.post(`/v1/conversations/${id}/delivered-through`, { messageId, deviceId: getDeviceId() })).data,
  markRead: async (id, messageId) => (await messageClient.post(`/v1/conversations/${id}/read`, { messageId })).data,
  markReadThrough: async (id, messageId) => (await messageClient.post(`/v1/conversations/${id}/read-through`, { messageId })).data,
  unread: async (id) => (await messageClient.get(`/v1/conversations/${id}/unread`)).data,
  createCall: async (id) => (await messageClient.post(`/v1/conversations/${id}/calls`)).data,
  callToken: async (id) => (await messageClient.post(`/v1/calls/${id}/token`)).data,
  endCall: async (id) => (await messageClient.post(`/v1/calls/${id}/end`)).data,
  deviceId: getDeviceId,
  socketTicket: async (id) => (await messageClient.post(`/v1/ws-ticket/${id}`, { deviceId: getDeviceId() })).data,
  socketURL: (id, ticket) => {
    const url = new URL(`${baseURL}/v1/ws/${id}`);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("ticket", ticket);
    return url.toString();
  },
};

export default messageAPI;
