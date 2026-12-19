import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Radio, Search, Users, Loader2, Sparkles, X } from "lucide-react";
import { channelAPI } from "../services/channel/channelApi";
import { paymentAPI } from "../services/payment/paymentApi";
import { getApiErrorMessage, getFileUrl } from "../utils/api";

const CATEGORIES = ["All", "Comedy", "Music", "News", "Politics", "Sports", "Education", "Gaming", "Lifestyle", "Faith", "Technology"];

function ChannelAvatar({ channel, live = false }) {
  return (
    <div className={`relative h-16 w-16 shrink-0 rounded-full p-[2px] ${live ? "bg-neutral-100" : "bg-neutral-800"}`}>
      <div className="h-full w-full overflow-hidden rounded-full bg-neutral-900">
        {channel.avatarMediaId ? (
          <img src={getFileUrl(channel.avatarMediaId)} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-lg font-black">
            {channel.name?.slice(0, 1)?.toUpperCase()}
          </div>
        )}
      </div>
      {live && <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-neutral-100 px-1.5 py-0.5 text-[8px] font-black text-neutral-950">LIVE</span>}
    </div>
  );
}

function ChannelCard({ channel }) {
  return (
    <Link to={`/channels/${channel.id}`} className="group min-w-[245px] overflow-hidden rounded-3xl border border-neutral-800 bg-neutral-900/70 transition hover:-translate-y-0.5 hover:border-neutral-700">
      <div className="aspect-[16/9] bg-neutral-900">
        {channel.bannerMediaId ? (
          <img src={getFileUrl(channel.bannerMediaId)} alt="" className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <div className="flex h-full items-center justify-center bg-gradient-to-br from-neutral-900 via-neutral-800 to-neutral-950">
            <Radio size={30} className="text-neutral-600" />
          </div>
        )}
      </div>
      <div className="flex gap-3 p-4">
        <ChannelAvatar channel={channel} />
        <div className="min-w-0 pt-1">
          <h3 className="truncate text-sm font-bold text-white">{channel.name}</h3>
          <p className="mt-1 truncate text-xs text-neutral-500">{channel.category || "General"}</p>
          <p className="mt-2 flex items-center gap-1 text-[10px] text-neutral-600"><Users size={11} /> Channel</p>
        </div>
      </div>
    </Link>
  );
}

export default function ChannelsPage() {
  const [channels, setChannels] = useState([]);
  const [category, setCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [live, setLive] = useState([]);
  const [creatorAccess, setCreatorAccess] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");

    Promise.all([
      channelAPI.list({
        ...(category !== "All" ? { category } : {}),
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
      }),
      paymentAPI.entitlement("platform", "channel").catch(() => null),
    ])
      .then(([result, entitlement]) => {
        if (cancelled) return;
        const nextChannels = result?.channels || [];
        setChannels(nextChannels);
        setLive(nextChannels.filter((channel) => channel.isLive || channel.live));
        setCreatorAccess(Boolean(entitlement?.active || entitlement?.allowed));
      })
      .catch((requestError) => {
        if (!cancelled) {
          setChannels([]);
          setLive([]);
          setError(getApiErrorMessage(requestError, "Unable to load channels."));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [category, debouncedSearch]);

  const clearFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setCategory("All");
  };

  const hasFilters = Boolean(search.trim() || category !== "All");

  return (
    <section className="min-h-screen w-full bg-neutral-950 px-3 pb-28 pt-4 text-neutral-100 sm:px-5 sm:pb-10 sm:pt-6">
      <div className="mx-auto max-w-6xl">
        <header className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-neutral-600">Notell</p>
            <h1 className="mt-1 text-2xl font-black tracking-tight">Channels</h1>
            <p className="mt-1 text-xs text-neutral-500 sm:text-sm">Discover channels, programs and live content.</p>
          </div>
          <Link to={creatorAccess ? "/channels/manage" : "/channels/plans"} className="inline-flex h-10 items-center gap-2 rounded-xl bg-neutral-100 px-3.5 text-xs font-black text-neutral-950 hover:bg-white">
            {creatorAccess ? <Plus size={16} /> : <Sparkles size={16} />}
            {creatorAccess ? "Create" : "Creator plan"}
          </Link>
        </header>

        <div className="relative mt-5">
          <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-neutral-600" size={17} />
          <input
            type="search"
            aria-label="Search channels"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search channels"
            className="w-full rounded-2xl border border-neutral-800 bg-neutral-900 py-3 pl-11 pr-11 text-sm outline-none placeholder:text-neutral-600 focus:border-neutral-600"
          />
          {search && (
            <button type="button" onClick={() => setSearch("")} aria-label="Clear channel search" className="absolute right-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-800 hover:text-white">
              <X size={16} />
            </button>
          )}
        </div>

        {live.length > 0 && (
          <section className="mt-6">
            <div className="mb-3 flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-red-500" />
              <h2 className="text-sm font-black">Channels live</h2>
            </div>
            <div className="flex gap-4 overflow-x-auto pb-2 scrollbar-none">
              {live.map((channel) => (
                <Link key={channel.id} to={`/channels/${channel.id}`} className="flex min-w-[84px] flex-col items-center gap-2">
                  <ChannelAvatar channel={channel} live />
                  <span className="max-w-[84px] truncate text-[11px] font-semibold text-neutral-300">{channel.name}</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        <div className="mt-6 flex gap-2 overflow-x-auto pb-2 scrollbar-none" aria-label="Filter channels by category">
          {CATEGORIES.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={category === item}
              onClick={() => setCategory(item)}
              className={`whitespace-nowrap rounded-full px-4 py-2 text-xs font-bold transition ${category === item ? "bg-neutral-100 text-neutral-950" : "border border-neutral-800 bg-neutral-900 text-neutral-500 hover:text-neutral-200"}`}
            >
              {item}
            </button>
          ))}
        </div>

        {error && <div role="alert" className="mt-4 rounded-2xl border border-red-900/50 bg-red-950/20 p-3 text-xs text-red-300">{error}</div>}

        <div className="mt-6 flex items-center justify-between gap-3">
          <h2 className="text-base font-black">{category === "All" ? "Channels" : category}</h2>
          <div className="flex items-center gap-3">
            <span className="text-[11px] text-neutral-600">{loading ? "Searching…" : `${channels.length} available`}</span>
            {hasFilters && (
              <button type="button" onClick={clearFilters} className="text-[11px] font-bold text-neutral-400 underline underline-offset-4 hover:text-white">
                Clear filters
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-20 text-neutral-600" role="status" aria-label="Loading channels">
            <Loader2 className="animate-spin" />
          </div>
        ) : channels.length > 0 ? (
          <div className="mt-3 flex gap-4 overflow-x-auto pb-4 scrollbar-none">
            {channels.map((channel) => <ChannelCard key={channel.id} channel={channel} />)}
          </div>
        ) : (
          <div className="mt-4 rounded-3xl border border-dashed border-neutral-800 p-12 text-center">
            <p className="text-sm font-semibold text-neutral-300">{error ? "Channels could not be loaded" : "No channels found"}</p>
            <p className="mt-2 text-xs text-neutral-600">
              {error ? "Check your connection and try again." : hasFilters ? "Try another search or category." : "Public channels will appear here when they are available."}
            </p>
            {hasFilters && <button type="button" onClick={clearFilters} className="mt-4 rounded-xl border border-neutral-700 px-4 py-2 text-xs font-bold text-neutral-300 hover:bg-neutral-900">Clear filters</button>}
          </div>
        )}
      </div>
    </section>
  );
}
