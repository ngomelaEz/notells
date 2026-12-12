import axios from "axios";
import { SERVER_URL } from "./api";
import { clearServiceToken, getServiceToken, setServiceToken } from "./serviceToken";

export const createServiceClient = (baseURL) => {
  const client = axios.create({
    baseURL: String(baseURL || "").replace(/\/$/, ""),
    withCredentials: true,
    headers: { "Content-Type": "application/json" },
  });

  client.interceptors.request.use((config) => {
    const token = getServiceToken();
    if (token) {
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });

  client.interceptors.response.use(
    (response) => response,
    async (error) => {
      const original = error?.config;
      if (error?.response?.status === 401 && original && !original._serviceAuthRetried) {
        original._serviceAuthRetried = true;
        try {
          const refreshed = await axios.get(
            `${SERVER_URL.endsWith("/") ? SERVER_URL.slice(0, -1) : SERVER_URL}/api/auth/service-token`,
            { withCredentials: true }
          );
          const token = refreshed.data?.token;
          if (!token) throw new Error("Service token refresh returned no token");
          setServiceToken(token, refreshed.data?.expiresIn);
          original.headers = original.headers || {};
          original.headers.Authorization = `Bearer ${token}`;
          return client(original);
        } catch {
          clearServiceToken();
        }
      }
      if (error?.response?.status === 401 && typeof window !== "undefined") {
        const path = window.location.pathname;
        if (!path.startsWith("/auth")) {
          window.dispatchEvent(new CustomEvent("notell:session-expired"));
        }
      }
      return Promise.reject(error);
    }
  );

  return client;
};

export default createServiceClient;
