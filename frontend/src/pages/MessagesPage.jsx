import { useEffect, useRef, useState } from "react";
import { MessageCircle, Mic, MicOff, PhoneOff, Plus, Send, Video, VideoOff, Loader2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { messageAPI } from "../services/message/messageApi";
import API, { getApiErrorMessage, getFileUrl } from "../utils/api";

const LIVEKIT_CDN = "https://cdn.jsdelivr.net/npm/livekit-client@2.22.3/dist/livekit-client.umd.min.js";
let sdkPromise;
function loadLiveKit() {
  if (window.LivekitClient) return Promise.resolve(window.LivekitClient);
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = LIVEKIT_CDN;
    script.async = true;
    script.onload = () => window.LivekitClient ? resolve(window.LivekitClient) : reject(new Error("LiveKit SDK failed to initialize"));
    script.onerror = () => reject(new Error("Unable to load the LiveKit client"));
    document.head.appendChild(script);
  });
  return sdkPromise;
}

function Avatar({ user }) {
  return <div className="h-11 w-11 shrink-0 overflow-hidden rounded-full bg-neutral-800">{user?.profilePicture ? <img src={getFileUrl(user.profilePicture)} alt="" className="h-full w-full object-cover"/> : <div className="flex h-full items-center justify-center font-bold">{user?.username?.[0]?.toUpperCase() || "?"}</div>}</div>;
}
function relationshipLabel(value) {
  return value === "mutual" ? "Mutual" : value === "following" ? "Following" : "Follower";
}

export default function MessagesPage() {
  const { user } = useAuth();
  const [contacts, setContacts] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [selected, setSelected] = useState(null);
  const [messages, setMessages] = useState([]);
  const [typingUsers, setTypingUsers] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [call, setCall] = useState(null);
  const [callState, setCallState] = useState("idle");
  const [callMuted, setCallMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [creating, setCreating] = useState(false);
  const wsRef = useRef(null);
  const typingTimersRef = useRef(new Map());
  const typingStopTimerRef = useRef(null);
  const isTypingRef = useRef(false);
  const callRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const reconnectAttemptRef = useRef(0);
  const messagesContainerRef = useRef(null);
  const lastMessageCursorRef = useRef(null);
  const preserveScrollRef = useRef(null);
  const callRoomRef = useRef(null);
  const callSdkRef = useRef(null);
  const localTracksRef = useRef([]);
  const remoteTracksRef = useRef(new Set());
  const remoteContainerRef = useRef(null);
  const localVideoRef = useRef(null);

  const load = async () => {
    try {
      setLoading(true);
      const [contactsResponse, c] = await Promise.all([
        API.get("/users/message-contacts", { params: { limit: 50 } }),
        messageAPI.listConversations(),
      ]);
      setContacts(contactsResponse.data?.data || []);
      setConversations(c || []);
    } catch (e) {
      setError(getApiErrorMessage(e, "Unable to load messages."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    return () => wsRef.current?.close();
  }, []);

  const cleanupCall = () => {
    remoteTracksRef.current.forEach((track) => {
      try { track.detach(); } catch {}
      try { track.stop?.(); } catch {}
    });
    remoteTracksRef.current.clear();
    localTracksRef.current.forEach((track) => {
      try { track.stop(); } catch {}
      try { track.detach(localVideoRef.current); } catch {}
    });
    localTracksRef.current = [];
    if (callRoomRef.current) {
      callRoomRef.current.disconnect();
      callRoomRef.current = null;
    }
    if (remoteContainerRef.current) remoteContainerRef.current.replaceChildren();
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    setCallState("idle");
    setCall(null);
    setCallMuted(false);
    setCameraOff(false);
  };

  useEffect(() => { callRef.current = call; }, [call]);

  useEffect(() => () => cleanupCall(), []);

  useEffect(() => {
    return () => {
      if (callRef.current) cleanupCall();
    };
  }, [selected?.id]);

  useEffect(() => {
    if (!selected) return;
    setMessages([]);
    lastMessageCursorRef.current = null;
    setHasMore(false);
    setTypingUsers([]);
    setBody("");
    let cancelled = false;
    let reconnectTimer;

    const advanceSyncedCursor = (incoming) => {
      const persisted = incoming.filter((message) => message?.id && !String(message.id).startsWith("pending-"));
      if (!persisted.length) return;
      const latest = persisted.reduce((best, message) => {
        if (!best) return message;
        const time = new Date(message.createdAt || 0).getTime() - new Date(best.createdAt || 0).getTime();
        return time > 0 || (time === 0 && String(message.id) > String(best.id)) ? message : best;
      }, null);
      lastMessageCursorRef.current = { id: latest.id, createdAt: latest.createdAt };
    };

    const mergeMessages = (incoming) => {
      setMessages((current) => {
        const byId = new Map(current.map((m) => [m.id, m]));
        incoming.forEach((m) => {
          if (m.clientId) {
            for (const [key, existing] of byId) {
              if (existing.clientId === m.clientId) byId.delete(key);
            }
          }
          byId.set(m.id, { ...m, status: "sent" });
        });
        return [...byId.values()].sort((a, b) => {
          const time = new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
          return time || String(a.id).localeCompare(String(b.id));
        });
      });
    };

    const syncHistory = async () => {
      const r = await messageAPI.history(selected.id);
      if (cancelled) return;
      const history = Array.isArray(r) ? r : (r?.messages || []);
      mergeMessages(history);
      advanceSyncedCursor(history);
      setHasMore(Boolean(r?.hasMore));
      const lastIncoming = [...history].reverse().find((m) => String(m.senderId) !== String(user?.id));
      if (lastIncoming) {
        try {
          await messageAPI.markDeliveredThrough(selected.id, lastIncoming.id);
          await messageAPI.markReadThrough(selected.id, lastIncoming.id);
          setConversations((current) => current.map((item) => item.id === selected.id ? { ...item, unreadCount: 0 } : item));
        } catch {}
      }
    };

    const syncMissedMessages = async () => {
      let cursor = lastMessageCursorRef.current?.id;
      if (!cursor) {
        await syncHistory();
        cursor = lastMessageCursorRef.current?.id;
      }
      if (!cursor || cancelled) return;
      for (let page = 0; page < 20 && !cancelled; page += 1) {
        const result = await messageAPI.historyAfter(selected.id, 100, cursor);
        if (cancelled) return;
        const missed = result?.messages || [];
        if (!missed.length) break;
        mergeMessages(missed);
        advanceSyncedCursor(missed);
        cursor = result.nextAfter || missed[missed.length - 1].id;
        const lastIncoming = [...missed].reverse().find((m) => String(m.senderId) !== String(user?.id));
        if (lastIncoming) {
          try {
            await messageAPI.markDeliveredThrough(selected.id, lastIncoming.id);
            await messageAPI.markReadThrough(selected.id, lastIncoming.id);
            setConversations((current) => current.map((item) => item.id === selected.id ? { ...item, unreadCount: 0 } : item));
          } catch {}
        }
        if (!result.hasMore) break;
      }
    };

    const connect = async () => {
      if (cancelled) return;
      let ws;
      try {
        const ticketResponse = await messageAPI.socketTicket(selected.id);
        if (cancelled) return;
        if (!ticketResponse?.ticket) throw new Error("Message socket ticket was not returned");
        ws = new WebSocket(messageAPI.socketURL(selected.id, ticketResponse.ticket));
      } catch {
        if (cancelled) return;
        setError("Message connection failed. Reconnecting…");
        reconnectTimer = setTimeout(connect, 2000);
        reconnectTimerRef.current = reconnectTimer;
        return;
      }
      wsRef.current = ws;
      ws.onopen = () => { reconnectAttemptRef.current = 0; setError(""); void syncMissedMessages().catch(() => setError("Some missed messages could not be synchronized. Reconnecting…")); };
      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if ((data.type === "message" || data.type === "message_ack") && data.message) {
            mergeMessages([data.message]);
            if (String(data.message.senderId) !== String(user?.id)) {
              void messageAPI.markDeliveredThrough(selected.id, data.message.id).catch(() => {});
              void messageAPI.markReadThrough(selected.id, data.message.id).catch(() => {});
              setConversations((current) => current.map((item) => item.id === selected.id ? { ...item, updatedAt: data.message.createdAt, unreadCount: 0 } : item));
            }
          }
          if (data.type === "error" && data.clientId) {
            setMessages((current) => current.map((m) => m.clientId === data.clientId ? { ...m, status: "failed", error: data.error || "Message was not sent" } : m));
            setError(data.error || "Message was not sent. Please retry.");
          }
          if (data.type === "typing" && String(data.userId) !== String(user?.id)) {
            const typingUserId = String(data.userId);
            const timers = typingTimersRef.current;
            if (data.typing) {
              setTypingUsers((current) => current.includes(typingUserId) ? current : [...current, typingUserId]);
              clearTimeout(timers.get(typingUserId));
              timers.set(typingUserId, setTimeout(() => {
                setTypingUsers((current) => current.filter((id) => id !== typingUserId));
                timers.delete(typingUserId);
              }, Math.max(1000, Number(data.expiresInMs) || 4000)));
            } else {
              clearTimeout(timers.get(typingUserId));
              timers.delete(typingUserId);
              setTypingUsers((current) => current.filter((id) => id !== typingUserId));
            }
          }
          if (data.type === "delivered_through" && data.messageId) {
            setMessages((current) => {
              const target = current.find((m) => m.id === data.messageId);
              if (!target) return current;
              const cutoff = new Date(target.createdAt).getTime();
              return current.map((m) => {
                const sentByMe = String(m.senderId) === String(user?.id);
                const atOrBeforeTarget = new Date(m.createdAt).getTime() <= cutoff;
                return sentByMe && atOrBeforeTarget ? { ...m, deliveredAt: data.deliveredAt, deliveredBy: data.userId, ...(m.id === data.messageId ? { deviceCount: data.deviceCount || m.deviceCount || 0 } : {}) } : m;
              });
            });
          }
          if (data.type === "read" && data.messageId) {
            setMessages((current) => current.map((m) => m.id === data.messageId ? { ...m, readAt: data.readAt, readBy: data.userId } : m));
          }
          if (data.type === "read_through" && data.messageId) {
            setMessages((current) => {
              const target = current.find((m) => m.id === data.messageId);
              if (!target) return current;
              const cutoff = new Date(target.createdAt).getTime();
              return current.map((m) => {
                const sentByMe = String(m.senderId) === String(user?.id);
                const atOrBeforeTarget = new Date(m.createdAt).getTime() <= cutoff;
                return sentByMe && atOrBeforeTarget ? { ...m, readAt: data.readAt, readBy: data.userId } : m;
              });
            });
          }
          if ((data.type === "read" || data.type === "read_through") && String(data.userId) === String(user?.id)) {
            setConversations((current) => current.map((item) => item.id === selected.id ? { ...item, unreadCount: 0 } : item));
          }
          if (data.type === "call_invite" && String(data.from) !== String(user?.id)) setCall(data);
          if (data.type === "call_ended" && data.callId === callRef.current?.callId) cleanupCall();
        } catch {}
      };
      ws.onerror = () => setError("Message connection failed. Reconnecting…");
      ws.onclose = () => {
        isTypingRef.current = false;
        if (cancelled) return;
        if (wsRef.current === ws) wsRef.current = null;
        const attempt = reconnectAttemptRef.current++;
        const delay = Math.min(30000, 1000 * (2 ** Math.min(attempt, 5)));
        reconnectTimer = setTimeout(async () => {
          try { await syncMissedMessages(); } catch {}
          connect();
        }, delay);
        reconnectTimerRef.current = reconnectTimer;
      };
    };

    syncHistory().catch((e) => { if (!cancelled) setError(getApiErrorMessage(e, "Unable to load conversation.")); });
    connect();

    return () => {
      cancelled = true;
      isTypingRef.current = false;
      clearTimeout(typingStopTimerRef.current);
      typingTimersRef.current.forEach((timer) => clearTimeout(timer));
      typingTimersRef.current.clear();
      setTypingUsers([]);
      clearTimeout(reconnectTimer);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [selected, user?.id]);

  const openContact = async (contact) => {
    setError("");
    try {
      const existing = conversations.find((c) => c.type === "DIRECT" && Array.isArray(c.memberIds) && c.memberIds.some((id) => String(id) === String(contact.id)));
      if (existing) {
        setSelected(existing);
        return;
      }
      const created = await messageAPI.createConversation({ type: "DIRECT", memberIds: [String(contact.id)] });
      setConversations((current) => [created, ...current]);
      setSelected(created);
    } catch (e) {
      setError(getApiErrorMessage(e, "Could not start conversation."));
    }
  };

  const loadOlder = async () => {
    if (!selected || loadingMore || !hasMore || !messages.length) return;
    const container = messagesContainerRef.current;
    const previousHeight = container?.scrollHeight || 0;
    const previousTop = container?.scrollTop || 0;
    setLoadingMore(true);
    try {
      const r = await messageAPI.history(selected.id, 50, messages[0].id);
      const older = r?.messages || [];
      preserveScrollRef.current = { previousHeight, previousTop };
      setMessages((current) => [...older, ...current.filter((m) => !older.some((x) => x.id === m.id))]);
      setHasMore(Boolean(r?.hasMore));
    } catch (e) { setError(getApiErrorMessage(e, "Unable to load older messages.")); }
    finally { setLoadingMore(false); }
  };

  useEffect(() => {
    const position = preserveScrollRef.current;
    const container = messagesContainerRef.current;
    if (!position || !container) return;
    requestAnimationFrame(() => {
      container.scrollTop = container.scrollHeight - position.previousHeight + position.previousTop;
      preserveScrollRef.current = null;
    });
  }, [messages]);

  const handleBodyChange = (value) => {
    setBody(value);
    const socket = wsRef.current;
    if (!selected || !socket || socket.readyState !== WebSocket.OPEN) return;
    try {
      if (!isTypingRef.current) {
        socket.send(JSON.stringify({ type: "typing" }));
        isTypingRef.current = true;
      }
      clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = setTimeout(() => {
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: "stop_typing" }));
        }
        isTypingRef.current = false;
      }, 1200);
    } catch {
      isTypingRef.current = false;
    }
  };

  const retryMessage = (message) => {
    const socket = wsRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setError("Still reconnecting. Your failed message is saved here and can be retried when connected.");
      return;
    }
    setMessages((current) => current.map((m) => m.clientId === message.clientId ? { ...m, status: "sending", error: "" } : m));
    try {
      socket.send(JSON.stringify({ type: "message", body: message.body, clientId: message.clientId }));
      setError("");
    } catch {
      setMessages((current) => current.map((m) => m.clientId === message.clientId ? { ...m, status: "failed" } : m));
      setError("Message retry failed. Please try again.");
    }
  };

  const send = () => {
    const text = body.trim();
    const socket = wsRef.current;
    if (!text || !selected) return;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setError("Not connected yet. Your message is still in the input; please try again.");
      return;
    }
    const clientId = crypto.randomUUID();
    const pending = { id: `pending-${clientId}`, clientId, conversationId: selected.id, senderId: String(user?.id), type: "TEXT", body: text, createdAt: new Date().toISOString(), status: "sending" };
    setMessages((current) => [...current, pending]);
    try {
      socket.send(JSON.stringify({ type: "message", body: text, clientId }));
      setBody("");
      setError("");
    } catch {
      setMessages((current) => current.map((m) => m.clientId === clientId ? { ...m, status: "failed", error: "Connection interrupted" } : m));
      setError("Message could not be sent. Tap retry when connected.");
    }
  };

  const createGroup = async () => {
    if (!contacts.length || creating) return;
    setCreating(true);
    try {
      const created = await messageAPI.createConversation({ type: "GROUP", title: "Relationship group", memberIds: contacts.map((f) => String(f.id)) });
      setConversations((current) => [created, ...current]);
      setSelected(created);
    } catch (e) {
      setError(getApiErrorMessage(e, "Could not create group."));
    } finally {
      setCreating(false);
    }
  };

  const connectCall = async (callId, initial = {}) => {
    try {
      setCallState("connecting");
      setError("");
      const sdk = await loadLiveKit();
      callSdkRef.current = sdk;
      const access = initial.token && initial.wsUrl
        ? initial
        : await messageAPI.callToken(callId);
      if (!access?.token || !access?.wsUrl) throw new Error("Video call transport is not configured");
      const room = new sdk.Room({ adaptiveStream: true, dynacast: true });
      callRoomRef.current = room;

      room.on(sdk.RoomEvent.TrackSubscribed, (track) => {
        if (!remoteContainerRef.current) return;
        const elements = track.attach();
        elements.forEach((element) => {
          element.className = "h-full w-full object-cover rounded-2xl";
          remoteContainerRef.current.appendChild(element);
        });
        remoteTracksRef.current.add(track);
      });
      room.on(sdk.RoomEvent.TrackUnsubscribed, (track) => {
        try { track.detach(); } catch {}
        remoteTracksRef.current.delete(track);
      });
      room.on(sdk.RoomEvent.Disconnected, () => {
        if (callRoomRef.current === room) callRoomRef.current = null;
        setCallState("idle");
        setCall(null);
      });

      await room.connect(access.wsUrl, access.token, { autoSubscribe: true });
      const localTracks = await sdk.createLocalTracks({ audio: true, video: true });
      for (const track of localTracks) {
        await room.localParticipant.publishTrack(track);
        localTracksRef.current.push(track);
        if (track.kind === sdk.Track.Kind.Video && localVideoRef.current) {
          track.attach(localVideoRef.current);
        }
      }
      setCall((current) => ({ ...(current || {}), callId, roomName: access.roomName || current?.roomName }));
      setCallState("live");
    } catch (e) {
      cleanupCall();
      setError(getApiErrorMessage(e, "Could not join video call."));
    }
  };

  const startCall = async () => {
    if (!selected) return;
    try {
      const result = await messageAPI.createCall(selected.id);
      setCall(result);
      await connectCall(result?.call?.id || result?.callId, result);
    } catch (e) {
      setError(getApiErrorMessage(e, "Could not start video call."));
    }
  };

  const joinIncomingCall = async () => {
    const callId = call?.callId || call?.call?.id || call?.id;
    if (!callId) return;
    await connectCall(callId, call);
  };

  const endCall = async () => {
    const callId = call?.callId || call?.call?.id || call?.id;
    const creatorId = call?.from || call?.call?.createdBy || call?.createdBy;
    const isOwner = creatorId == null || String(creatorId) === String(user?.id);
    try {
      if (callId && isOwner) await messageAPI.endCall(callId);
    } catch (e) {
      setError(getApiErrorMessage(e, "Could not end video call."));
    } finally {
      cleanupCall();
    }
  };

  const toggleMute = () => {
    const sdk = callSdkRef.current;
    const room = callRoomRef.current;
    if (!sdk || !room) return;
    room.localParticipant.audioTrackPublications.forEach((publication) => publication.track?.enable(callMuted));
    setCallMuted((value) => !value);
  };

  const toggleCamera = () => {
    const sdk = callSdkRef.current;
    const room = callRoomRef.current;
    if (!sdk || !room) return;
    room.localParticipant.videoTrackPublications.forEach((publication) => publication.track?.enable(cameraOff));
    setCameraOff((value) => !value);
  };

  return <section className="flex min-h-screen w-full bg-neutral-950 pb-24 text-neutral-100 md:pb-6">
    <div className="mx-auto flex w-full max-w-6xl overflow-hidden md:my-5 md:h-[calc(100vh-2.5rem)] md:rounded-3xl md:border md:border-neutral-800">
      <aside className={`w-full border-neutral-800 md:w-80 md:border-r ${selected ? "hidden md:block" : "block"}`}>
        <div className="flex items-center justify-between border-b border-neutral-800 p-4">
          <div><h1 className="text-xl font-black">Messages</h1><p className="text-[11px] text-neutral-600">Followers & following</p></div>
          <button type="button" onClick={createGroup} disabled={creating || !contacts.length} className="rounded-xl border border-neutral-800 p-2 text-neutral-400 hover:text-white disabled:opacity-40" title="Create group"><Plus size={17}/></button>
        </div>
        <div className="border-b border-neutral-800 p-3">
          <p className="mb-2 px-1 text-[10px] font-black uppercase tracking-widest text-neutral-600">People you have a relationship with</p>
          {loading ? <Loader2 className="mx-auto my-8 animate-spin text-neutral-700"/> : contacts.length ? contacts.map((f) => <button type="button" key={f.id} onClick={() => void openContact(f)} className="flex w-full items-center gap-3 rounded-2xl p-2.5 text-left hover:bg-neutral-900"><Avatar user={f}/><div className="min-w-0"><p className="truncate text-sm font-bold">{f.username}</p><p className="text-[10px] text-neutral-600">{relationshipLabel(f.relationship)}</p></div></button>) : <p className="p-3 text-xs text-neutral-600">People you follow or who follow you will appear here.</p>}
        </div>
      </aside>

      <main className={`flex min-w-0 flex-1 flex-col ${selected ? "flex" : "hidden md:flex"}`}>
        {selected ? <><header className="flex items-center justify-between border-b border-neutral-800 p-4">
          <div className="flex items-center gap-3"><button type="button" onClick={() => setSelected(null)} className="text-neutral-500 md:hidden">←</button><div><h2 className="font-black">{selected.title || "Conversation"}</h2><p className="text-[10px] text-neutral-600">{typingUsers.length ? (typingUsers.length === 1 ? "Someone is typing…" : `${typingUsers.length} people are typing…`) : (selected.type === "GROUP" ? "Group chat" : "Direct message")}{selected.unreadCount > 0 ? ` · ${selected.unreadCount} unread` : ""}</p></div></div>
          <button type="button" onClick={() => void startCall()} className="rounded-xl border border-neutral-800 p-2 text-neutral-400 hover:text-white" title="Start video call"><Video size={18}/></button>
        </header>
        <div ref={messagesContainerRef} className="flex-1 overflow-y-auto p-4">{hasMore && <button type="button" onClick={() => void loadOlder()} disabled={loadingMore} className="mx-auto mb-3 block rounded-xl border border-neutral-800 px-3 py-2 text-[10px] font-bold text-neutral-500 disabled:opacity-40">{loadingMore ? "Loading…" : "Load older messages"}</button>}<div className="mx-auto max-w-2xl space-y-2">{messages.map((m) => <div key={m.id} className={`flex ${String(m.senderId) === String(user?.id) ? "justify-end" : "justify-start"}`}><div className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-sm ${String(m.senderId) === String(user?.id) ? "bg-neutral-100 text-neutral-950" : "bg-neutral-900 text-neutral-200"}`}><p className="whitespace-pre-wrap break-words">{m.body}</p>{m.status === "sending" && <p className="mt-1 text-[10px] opacity-50">Sending…</p>}{m.status === "failed" && <button type="button" onClick={() => retryMessage(m)} className="mt-1 block text-[10px] font-bold text-red-600 underline">Not sent · Retry</button>}{m.readAt && selected.type === "DIRECT" && String(m.senderId) === String(user?.id) ? <p className="mt-1 text-right text-[10px] opacity-50">Seen</p> : m.deliveredAt && selected.type === "DIRECT" && String(m.senderId) === String(user?.id) ? <p className="mt-1 text-right text-[10px] opacity-50">{m.deviceCount > 0 ? `Delivered · ${m.deviceCount} device${m.deviceCount === 1 ? "" : "s"}` : "Delivered"}</p> : null}</div></div>)}</div></div>
        <form onSubmit={(e) => { e.preventDefault(); send(); }} className="border-t border-neutral-800 p-3"><div className="mx-auto flex max-w-2xl items-center gap-2"><input value={body} onChange={(e) => handleBodyChange(e.target.value)} placeholder="Message your connection…" className="min-w-0 flex-1 rounded-2xl border border-neutral-800 bg-neutral-900 px-4 py-3 text-sm outline-none placeholder:text-neutral-600 focus:border-neutral-600"/><button type="submit" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-neutral-100 text-neutral-950 hover:bg-white"><Send size={17}/></button></div></form>
        </> : <div className="hidden flex-1 flex-col items-center justify-center text-center md:flex"><MessageCircle size={42} className="text-neutral-700"/><h2 className="mt-4 text-lg font-black">Your messages</h2><p className="mt-1 max-w-sm text-xs leading-5 text-neutral-600">Choose someone you follow or who follows you to chat, create a group, or start a video meeting.</p></div>}
      </main>
    </div>

    {error && <div className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-red-900/50 bg-red-950/90 px-4 py-3 text-xs text-red-300">{error}</div>}

    {call && callState !== "live" && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4">
      <div className="w-full max-w-md rounded-3xl border border-neutral-800 bg-neutral-950 p-6">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-neutral-900"><Video/></div>
        <h3 className="mt-4 text-center text-lg font-black">{callState === "connecting" ? "Connecting…" : "Video call invitation"}</h3>
        <p className="mt-2 text-center text-xs leading-5 text-neutral-500">{callState === "connecting" ? "Joining the secure LiveKit room." : "You have been invited to a private video call."}</p>
        {callState !== "connecting" && <div className="mt-5 grid grid-cols-2 gap-2"><button type="button" onClick={() => cleanupCall()} className="rounded-xl border border-neutral-800 py-3 text-xs font-bold">Decline</button><button type="button" onClick={() => void joinIncomingCall()} className="rounded-xl bg-neutral-100 py-3 text-xs font-black text-neutral-950">Join call</button></div>}
      </div>
    </div>}

    {call && callState === "live" && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4">
      <div className="w-full max-w-4xl overflow-hidden rounded-3xl border border-neutral-800 bg-neutral-950">
        <div className="flex items-center justify-between border-b border-neutral-800 px-4 py-3"><div><p className="text-sm font-black">Video call</p><p className="text-[10px] text-neutral-600">{call.roomName || "LiveKit room"}</p></div><button type="button" onClick={() => void endCall()} className="rounded-xl bg-red-600 px-3 py-2 text-[10px] font-black text-white"><PhoneOff size={14} className="mr-1 inline"/> End</button></div>
        <div className="relative aspect-video bg-black">
          <div ref={remoteContainerRef} className="grid h-full w-full grid-cols-1 gap-2 p-2 sm:grid-cols-2"/>
          <video ref={localVideoRef} autoPlay muted playsInline className="absolute bottom-3 right-3 h-32 w-48 rounded-2xl border border-white/20 bg-neutral-900 object-cover shadow-2xl"/>
          <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-2"><button type="button" onClick={toggleMute} className="rounded-full bg-black/75 p-3 text-white" aria-label={callMuted ? "Unmute microphone" : "Mute microphone"}>{callMuted?<MicOff size={17}/>:<Mic size={17}/>}</button><button type="button" onClick={toggleCamera} className="rounded-full bg-black/75 p-3 text-white" aria-label={cameraOff ? "Enable camera" : "Disable camera"}>{cameraOff?<VideoOff size={17}/>:<Video size={17}/>}</button><button type="button" onClick={() => void endCall()} className="rounded-full bg-red-600 p-3 text-white" aria-label={String(call?.from || call?.call?.createdBy || call?.createdBy) === String(user?.id) ? "End call" : "Leave call"}><PhoneOff size={17}/></button></div>
        </div>
      </div>
    </div>}
  </section>;
}