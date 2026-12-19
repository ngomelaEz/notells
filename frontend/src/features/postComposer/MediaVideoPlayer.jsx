import { useEffect, useRef, useState } from "react";
import { Pause, Play, Volume2, VolumeX } from "lucide-react";

const timeLabel = (value) => {
  const seconds = Math.max(0, Math.floor(Number(value) || 0));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

export const MediaVideoPlayer = ({ src, className = "", style, onLoadedMetadata }) => {
  const videoRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [src]);

  const togglePlayback = async () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      try { await video.play(); } catch { setPlaying(false); }
    } else {
      video.pause();
    }
  };

  const seek = (value) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(duration)) return;
    video.currentTime = Math.max(0, Math.min(duration, Number(value) || 0));
    setCurrentTime(video.currentTime);
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    if (videoRef.current) videoRef.current.muted = next;
  };

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-black">
      <video
        ref={videoRef}
        src={src}
        playsInline
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) => {
          setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0);
          onLoadedMetadata?.(event);
        }}
        className={className}
        style={style}
      />
      <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-3 pb-3 pt-9">
        <div className="flex items-center gap-3 text-white">
          <button type="button" onClick={togglePlayback} aria-label={playing ? "Pause video" : "Play video"} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 backdrop-blur-md transition hover:bg-white/25 active:scale-95">
            {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
          </button>
          <span className="min-w-[34px] text-[10px] font-semibold tabular-nums">{timeLabel(currentTime)}</span>
          <input aria-label="Video progress" type="range" min="0" max={Math.max(duration, 0.1)} step="0.1" value={Math.min(currentTime, duration || 0)} onChange={(event) => seek(event.target.value)} className="h-1 min-w-0 flex-1 cursor-pointer accent-white" />
          <span className="min-w-[34px] text-right text-[10px] font-semibold tabular-nums text-white/65">{timeLabel(duration)}</span>
          <button type="button" onClick={toggleMute} aria-label={muted ? "Unmute video" : "Mute video"} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/85 transition hover:bg-white/15">
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
        </div>
      </div>
    </div>
  );
};
