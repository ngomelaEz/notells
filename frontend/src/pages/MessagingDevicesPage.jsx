import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Clock3, MonitorSmartphone, RefreshCw, ShieldCheck, Smartphone, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { messageAPI } from "../services/message/messageApi";

function formatLastSeen(value) {
  if (!value) return "Activity time unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Activity time unavailable";
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export default function MessagingDevicesPage() {
  const navigate = useNavigate();
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingDevice, setPendingDevice] = useState(null);
  const [revoking, setRevoking] = useState(false);

  const loadDevices = useCallback(async ({ quiet = false } = {}) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const result = await messageAPI.listDevices();
      setDevices(Array.isArray(result?.devices) ? result.devices : []);
    } catch (err) {
      setError(err?.response?.data?.error || "Could not load messaging devices. Check your connection and try again.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { void loadDevices(); }, [loadDevices]);

  const revokeDevice = async () => {
    if (!pendingDevice || revoking) return;
    setRevoking(true);
    setError("");
    setNotice("");
    try {
      await messageAPI.revokeDevice(pendingDevice.deviceId);
      setDevices((current) => current.filter((device) => device.deviceId !== pendingDevice.deviceId));
      setNotice("Device access revoked. Its active messaging connection has been closed.");
      setPendingDevice(null);
    } catch (err) {
      setError(err?.response?.data?.error || "Could not revoke this device. Refresh the list and try again.");
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-10">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-3 sm:px-6">
          <button type="button" onClick={() => navigate(-1)} aria-label="Back" className="inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100"><ArrowLeft size={20} /></button>
          <div><h1 className="text-base font-bold text-slate-950">Messaging devices</h1><p className="text-[10px] text-slate-500">Security and active sessions</p></div>
          <button type="button" onClick={() => void loadDevices({ quiet: true })} disabled={loading || refreshing} aria-label="Refresh devices" className="ml-auto inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 disabled:opacity-40"><RefreshCw size={17} className={refreshing ? "animate-spin" : ""} /></button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-3 pt-5 sm:px-6 sm:pt-7">
        <section className="rounded-2xl border border-indigo-100 bg-indigo-50 p-4 sm:p-5">
          <div className="flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-indigo-700"><ShieldCheck size={20} /></span><div><h2 className="text-sm font-bold text-slate-950">Your messaging sessions</h2><p className="mt-1 text-xs leading-5 text-slate-600">Review browsers and devices that have connected to Notell messaging. Revoking a device closes its messaging connection and prevents it from reconnecting with the same device identity.</p></div></div>
        </section>

        {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">{notice}</div>}
        {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">{error}<button type="button" onClick={() => void loadDevices()} className="ml-2 font-bold underline">Retry</button></div>}

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 sm:px-5"><div><h2 className="text-sm font-bold text-slate-900">Connected devices</h2><p className="mt-0.5 text-xs text-slate-500">{loading ? "Loading sessions…" : `${devices.length} active ${devices.length === 1 ? "device" : "devices"}`}</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600">{devices.length}</span></div>
          {loading ? <div className="space-y-3 p-4">{[1, 2].map((item) => <div key={item} className="h-20 animate-pulse rounded-xl bg-slate-100" />)}</div> : devices.length === 0 ? <div className="px-5 py-10 text-center"><MonitorSmartphone size={30} className="mx-auto text-slate-300" /><p className="mt-3 text-sm font-semibold text-slate-800">No active messaging devices found</p><p className="mt-1 text-xs text-slate-500">Open a conversation to register this browser as a messaging device.</p></div> : <div className="divide-y divide-slate-100">{devices.map((device) => <article key={device.deviceId} className="flex items-center gap-3 px-4 py-4 sm:px-5"><span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${device.current ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-600"}`}>{device.current ? <MonitorSmartphone size={20} /> : <Smartphone size={20} />}</span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold text-slate-900">{device.current ? "This device" : "Other device"}</p>{device.current && <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">Current</span>}</div><p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500"><Clock3 size={12} />Last active {formatLastSeen(device.lastSeenAt)}</p><p className="mt-1 truncate font-mono text-[10px] text-slate-400">{device.deviceId}</p></div>{!device.current && <button type="button" onClick={() => setPendingDevice(device)} className="shrink-0 rounded-xl border border-red-200 px-3 py-2 text-xs font-bold text-red-600 transition hover:bg-red-50">Revoke</button>}</article>)}</div>}
        </section>
        <p className="px-1 text-[11px] leading-5 text-slate-500">Device revocation applies to Notell messaging only. It does not sign the user out of Notell or revoke access to other Notell services. Message history and past delivery receipts are retained.</p>
        <button type="button" onClick={() => navigate("/settings")} className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50">Back to settings</button>
      </main>

      {pendingDevice && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"><div role="dialog" aria-modal="true" aria-labelledby="revoke-device-title" className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl"><div className="flex items-center justify-between"><h2 id="revoke-device-title" className="font-bold text-slate-950">Revoke this device?</h2><button type="button" onClick={() => setPendingDevice(null)} disabled={revoking} aria-label="Close" className="rounded-full p-1 text-slate-500 hover:bg-slate-100"><X size={18} /></button></div><p className="mt-3 text-sm leading-6 text-slate-600">This device will be disconnected from messaging and cannot reconnect using its current device identity.</p><p className="mt-2 break-all font-mono text-[10px] text-slate-400">{pendingDevice.deviceId}</p><div className="mt-5 flex gap-2"><button type="button" onClick={() => setPendingDevice(null)} disabled={revoking} className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50">Cancel</button><button type="button" onClick={() => void revokeDevice()} disabled={revoking} className="flex-1 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{revoking ? "Revoking…" : "Revoke device"}</button></div></div></div>}
    </div>
  );
}
