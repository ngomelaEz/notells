import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  Eye,
  Contrast,
  Crop,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  RotateCw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  SunMedium,
  Video,
  X,
} from "lucide-react";
import { usePostActions } from "../../hooks/usePosts";
import { postsAPI } from "../../services/post/postsApi";
import { uploadAPI } from "../../services/post/UploadApi";
import { CROP_RATIOS, DEFAULT_EDITS, FILTERS, exportEditedImage, getMediaStyle, trimVideo } from "./mediaEditor";
import { MusicPicker } from "./MusicPicker";
import { MediaVideoPlayer } from "./MediaVideoPlayer";

const MAX_FILE_SIZE = 100 * 1024 * 1024;
const MAX_CAPTION_LENGTH = 2000;
const EDITOR_TABS = ["Adjust", "Filters", "Trim", "Crop", "Transform"];
const ADJUSTMENTS = [
  { key: "brightness", label: "Brightness", icon: SunMedium, min: 70, max: 140 },
  { key: "contrast", label: "Contrast", icon: Contrast, min: 70, max: 140 },
  { key: "saturation", label: "Saturation", icon: SlidersHorizontal, min: 0, max: 160 },
];

const ACCEPTED_MEDIA = "image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm";
const fileKind = (file) => (file?.type?.startsWith("video/") ? "video" : "image");
const editsChanged = (edits) =>
  edits.filter !== "original" ||
  edits.brightness !== 100 ||
  edits.contrast !== 100 ||
  edits.saturation !== 100 ||
  edits.rotation !== 0 ||
  edits.flipX ||
  edits.crop !== "original" ||
  edits.cropX !== 50 ||
  edits.cropY !== 50 ||
  edits.cropWidth !== 80 ||
  edits.cropHeight !== 80;

const formatBytes = (value) => {
  const bytes = Math.max(0, Number(value) || 0);
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
};

const formatRate = (value) => {
  const rate = Math.max(0, Number(value) || 0);
  return rate >= 1024 * 1024 ? (rate / (1024 * 1024)).toFixed(1) + " MB/s" : Math.round(rate / 1024) + " KB/s";
};

const formatSeconds = (value) => {
  const total = Math.max(0, Math.round(Number(value) || 0));
  const minutes = Math.floor(total / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
};

const pressable = "transition-[transform,background-color,opacity,box-shadow] duration-150 ease-out active:scale-[0.96] disabled:active:scale-100";
const editorButton = `${pressable} disabled:opacity-50`;

export const PostComposer = () => {
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const editSnapshotRef = useRef(DEFAULT_EDITS);
  const trimSnapshotRef = useRef({ start: 0, end: 0 });
  const { createPost, loading, error } = usePostActions();
  const [step, setStep] = useState("select");
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [kind, setKind] = useState(null);
  const [caption, setCaption] = useState("");
  const [captionOpen, setCaptionOpen] = useState(false);
  const [accept, setAccept] = useState(ACCEPTED_MEDIA);
  const [dragActive, setDragActive] = useState(false);
  const [localError, setLocalError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [uploadStage, setUploadStage] = useState("");
  const [uploadTransfer, setUploadTransfer] = useState(null);
  const uploadStartedAtRef = useRef(0);
  const uploadInFlightRef = useRef(false);
  const [editorTab, setEditorTab] = useState("Adjust");
  const [edits, setEdits] = useState(DEFAULT_EDITS);
  const [editing, setEditing] = useState(false);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const cropFrameRef = useRef(null);
  const cropDragRef = useRef(null);
  const [imageNaturalSize, setImageNaturalSize] = useState({ width: 0, height: 0 });
  const [trimDuration, setTrimDuration] = useState(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [videoTrimmed, setVideoTrimmed] = useState(false);
  const [music, setMusic] = useState(null);
  const [pendingPostId, setPendingPostId] = useState(null);
  const [pendingMusicUploadId, setPendingMusicUploadId] = useState(null);
  const [visibility, setVisibility] = useState("public");

  useEffect(() => () => {
    if (previewUrl?.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    if (music?.source === "local" && music?.previewUrl?.startsWith("blob:")) URL.revokeObjectURL(music.previewUrl);
  }, [music, previewUrl]);

  const chooseFile = useCallback((nextFile) => {
    if (!nextFile?.type?.startsWith("image/") && !nextFile?.type?.startsWith("video/")) {
      setLocalError("Choose an image or video file.");
      return;
    }
    if (nextFile.size > MAX_FILE_SIZE) {
      setLocalError("File size must be below 100MB.");
      return;
    }
    const nextUrl = URL.createObjectURL(nextFile);
    setPreviewUrl((current) => {
      if (current?.startsWith("blob:")) URL.revokeObjectURL(current);
      return nextUrl;
    });
    setFile(nextFile);
    setKind(fileKind(nextFile));
    setImageNaturalSize({ width: 0, height: 0 });
    setCompareOriginal(false);
    setEdits(DEFAULT_EDITS);
    editSnapshotRef.current = DEFAULT_EDITS;
    setTrimDuration(0);
    setTrimStart(0);
    setTrimEnd(0);
    trimSnapshotRef.current = { start: 0, end: 0 };
    setVideoTrimmed(false);
    setStep("preview");
    setLocalError("");
  }, []);

  const handleInput = (event) => {
    chooseFile(event.currentTarget.files?.[0]);
    event.currentTarget.value = "";
  };

  const reset = () => {
    setPreviewUrl((current) => {
      if (current?.startsWith("blob:")) URL.revokeObjectURL(current);
      return "";
    });
    setFile(null);
    setKind(null);
    setEdits(DEFAULT_EDITS);
    editSnapshotRef.current = DEFAULT_EDITS;
    setTrimDuration(0);
    setTrimStart(0);
    setTrimEnd(0);
    trimSnapshotRef.current = { start: 0, end: 0 };
    setVideoTrimmed(false);
    setCaption("");
    setCaptionOpen(false);
    setMusic(null);
    setPendingPostId(null);
    setPendingMusicUploadId(null);
    setVisibility("public");
    setAccept(ACCEPTED_MEDIA);
    setLocalError("");
    setStep("select");
  };

  const openEditor = () => {
    if (!file || uploading || loading) return;
    editSnapshotRef.current = edits;
    trimSnapshotRef.current = { start: trimStart, end: trimEnd };
    setEditorTab(kind === "video" ? "Trim" : "Adjust");
    setCompareOriginal(false);
    setLocalError("");
    setStep("edit");
  };

  const cancelEditor = () => {
    setEdits(editSnapshotRef.current);
    setTrimStart(trimSnapshotRef.current.start);
    setTrimEnd(trimSnapshotRef.current.end);
    setLocalError("");
    setStep("preview");
  };

  const updateEdit = (key, value) => setEdits((current) => ({ ...current, [key]: value }));
  const startCropDrag = (event) => {
    if (kind !== "image" || editorTab !== "Crop" || edits.crop === "original" || compareOriginal || editing || event.button !== 0) return;
    const frame = event.currentTarget;
    const rect = frame.getBoundingClientRect();
    const image = frame.querySelector("img");
    const naturalWidth = image?.naturalWidth ?? 0;
    const naturalHeight = image?.naturalHeight ?? 0;
    if (!rect.width || !rect.height || !naturalWidth || !naturalHeight) return;
    const coverScale = Math.max(rect.width / naturalWidth, rect.height / naturalHeight);
    const freeCropZoom = edits.crop === "free" ? 100 / Math.max(edits.cropWidth ?? 80, edits.cropHeight ?? 80) : 1;
    const scale = coverScale * freeCropZoom;
    const overflowX = Math.max(0, naturalWidth * scale - rect.width);
    const overflowY = Math.max(0, naturalHeight * scale - rect.height);
    event.preventDefault();
    frame.setPointerCapture?.(event.pointerId);
    cropDragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, cropX: edits.cropX ?? 50, cropY: edits.cropY ?? 50, overflowX, overflowY };
  };

  const moveCropDrag = (event) => {
    const drag = cropDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    const cropX = drag.overflowX > 0 ? Math.max(0, Math.min(100, drag.cropX - ((event.clientX - drag.startX) / drag.overflowX) * 100)) : drag.cropX;
    const cropY = drag.overflowY > 0 ? Math.max(0, Math.min(100, drag.cropY - ((event.clientY - drag.startY) / drag.overflowY) * 100)) : drag.cropY;
    setEdits((current) => ({ ...current, cropX, cropY }));
  };

  const endCropDrag = (event) => {
    if (cropDragRef.current?.pointerId !== event.pointerId) return;
    cropDragRef.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const autoFix = () => {
    if (kind !== "image") return;
    setEdits((current) => ({
      ...current,
      filter: current.filter === "original" ? "vivid" : current.filter,
      brightness: 106,
      contrast: 108,
      saturation: 112,
    }));
  };

  const resetEdits = () => setEdits(DEFAULT_EDITS);

  const handleVideoMetadata = (event) => {
    const duration = Number(event.currentTarget.duration);
    if (!Number.isFinite(duration) || duration <= 0) return;
    setTrimDuration(duration);
    setTrimEnd((current) => current > 0 ? Math.min(current, duration) : duration);
  };

  const trimChanged = kind === "video" && trimDuration > 0 && (trimStart > 0.05 || trimEnd < trimDuration - 0.05);

  const updateTrimStart = (value) => {
    const next = Math.max(0, Math.min(Number(value) || 0, Math.max(0, trimEnd - 0.1)));
    setTrimStart(Math.min(next, Math.max(0, trimDuration - 0.1)));
  };

  const updateTrimEnd = (value) => {
    const next = Math.min(trimDuration, Math.max(Number(value) || 0, trimStart + 0.1));
    setTrimEnd(next);
  };

  const setTrimPreset = (seconds) => {
    if (!trimDuration) return;
    if (seconds === "full") {
      setTrimStart(0);
      setTrimEnd(trimDuration);
      return;
    }
    const length = Math.min(Number(seconds), trimDuration);
    setTrimStart(0);
    setTrimEnd(length);
  };

  const applyEdits = async () => {
    if (!file || editing) return;
    setLocalError("");

    if (kind === "image" && editsChanged(edits)) {
      setEditing(true);
      try {
        const editedFile = await exportEditedImage(file, edits);
        const editedUrl = URL.createObjectURL(editedFile);
        setPreviewUrl((current) => {
          if (current?.startsWith("blob:")) URL.revokeObjectURL(current);
          return editedUrl;
        });
        setFile(editedFile);
        setEdits(DEFAULT_EDITS);
        editSnapshotRef.current = DEFAULT_EDITS;
      } catch (editorError) {
        setLocalError(editorError.message || "Could not apply image edits.");
        return;
      } finally {
        setEditing(false);
      }
    }

    if (kind === "video" && trimChanged) {
      setEditing(true);
      try {
        const trimmedFile = await trimVideo(file, trimStart, trimEnd);
        const trimmedUrl = URL.createObjectURL(trimmedFile);
        setPreviewUrl((current) => {
          if (current?.startsWith("blob:")) URL.revokeObjectURL(current);
          return trimmedUrl;
        });
        setFile(trimmedFile);
        setTrimDuration(0);
        setTrimStart(0);
        setTrimEnd(0);
        trimSnapshotRef.current = { start: 0, end: 0 };
        setVideoTrimmed(true);
      } catch (trimError) {
        setLocalError(trimError.message || "Could not render the trimmed video.");
        return;
      } finally {
        setEditing(false);
      }
    } else {
      trimSnapshotRef.current = { start: trimStart, end: trimEnd };
    }

    setStep("preview");
  };

  const handleShare = async () => {
    if ((!file && !pendingPostId) || uploading || loading || uploadInFlightRef.current) return;
    uploadInFlightRef.current = true;
    setLocalError("");
    let postId = pendingPostId;
    try {
      setUploading(true);
      setUploadProgress(null);
      setUploadTransfer(null);
      uploadStartedAtRef.current = Date.now();
      setUploadStage(postId ? "Finishing music attachment" : "Uploading your media");

      // Once the post exists, retries must resume music attachment rather than
      // uploading the main media and creating a duplicate post.
      if (!postId) {
        const response = await uploadAPI.uploadMedia(file, {
          onUploadProgress: (event) => {
            if (event.total > 0) {
              const elapsed = Math.max((Date.now() - uploadStartedAtRef.current) / 1000, 0.25);
              setUploadProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
              setUploadTransfer({ loaded: event.loaded, total: event.total, speed: event.loaded / elapsed });
            }
          },
        });
        setUploadProgress(100);
        setUploadStage("Publishing your post");
        if (!response?.url) throw new Error("Media upload failed.");
        const mediaUrl = response.url.startsWith("http")
          ? response.url
          : `${import.meta.env.VITE_SERVER_URL ?? "http://localhost:8080"}${response.url}`;
        const created = await createPost({ contentType: kind, contentUrl: mediaUrl, caption: caption.trim(), visibility });
        postId = created?.data?.postId ?? created?.postId ?? null;
        if (!postId) {
          throw new Error("The server response did not include the new post ID. Check your feed before trying to publish again.");
        }
        setPendingPostId(postId);
      }

      if (music) {
        setUploadProgress(null);
        setUploadTransfer(null);
        uploadStartedAtRef.current = Date.now();
        setUploadStage(music.source === "cloud" ? "Saving music details" : "Uploading music");
        if (music.source === "local" && music.file) {
          let uploadId = pendingMusicUploadId;
          if (!uploadId) {
            const musicResponse = await uploadAPI.uploadMedia(music.file, {
              onUploadProgress: (event) => {
                if (event.total > 0) {
              const elapsed = Math.max((Date.now() - uploadStartedAtRef.current) / 1000, 0.25);
              setUploadProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
              setUploadTransfer({ loaded: event.loaded, total: event.total, speed: event.loaded / elapsed });
            }
              },
            });
            setUploadProgress(100);
            if (!musicResponse?.uploadId) throw new Error("Music upload completed without an upload ID.");
            uploadId = musicResponse.uploadId;
            setPendingMusicUploadId(uploadId);
          }
          await postsAPI.setMusic(postId, { uploadId, source: "local", startSec: music.startSec ?? 0, endSec: music.endSec ?? 0, volume: music.volume ?? 1 });
          setPendingMusicUploadId(null);
        } else if (music.source === "cloud") {
          await postsAPI.setMusic(postId, { source: "cloud", trackId: music.id, provider: music.provider, startSec: music.startSec ?? 0, endSec: music.endSec ?? 0, volume: music.volume ?? 1 });
          setUploadProgress(100);
        }
      }

      setPendingPostId(null);
      setUploadStage("Published successfully");
      setUploadProgress(100);
      navigate("/");
    } catch (shareError) {
      setUploadStage(postId ? "Post published — music needs retry" : "Upload interrupted");
      setLocalError(postId
        ? "Your post is already published, but music attachment did not finish. Tap Share to retry music attachment without creating a duplicate post."
        : (shareError.message || "Failed to publish post."));
    } finally {
      uploadInFlightRef.current = false;
      setUploading(false);
    }
  };

  const displayError = localError || error;
  const mediaStyle = getMediaStyle(edits);
  const selectedCropRatio = CROP_RATIOS.find((item) => item.id === edits.crop)?.value ?? null;
  const cropRatio = edits.crop === "free" && imageNaturalSize.width && imageNaturalSize.height
    ? (imageNaturalSize.width / imageNaturalSize.height) * ((edits.cropWidth ?? 80) / (edits.cropHeight ?? 80))
    : selectedCropRatio;
  const activeCropRatio = compareOriginal ? null : cropRatio;
  const cropFrameStyle = activeCropRatio
    ? { width: "min(94vw, 34rem)", height: "auto", aspectRatio: String(activeCropRatio), maxWidth: "94vw", maxHeight: "66dvh" }
    : { maxWidth: "94vw", maxHeight: "66dvh" };
  const imageHasEdits = kind === "image" && editsChanged(edits);

  if (step === "edit") {
    return (
      <main className="fixed inset-0 z-[100] flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-black text-white">
        <header className="relative z-40 flex h-14 shrink-0 items-center justify-between border-b border-white/10 bg-black px-3 sm:px-4">
          <button type="button" onClick={cancelEditor} disabled={editing} className={`flex h-10 items-center gap-1 rounded-full px-2 text-sm font-semibold text-white/80 hover:bg-white/10 hover:text-white ${editorButton}`}>
            <ChevronLeft size={20} /> <span>Cancel</span>
          </button>
          <h1 className="text-[15px] font-bold sm:text-[16px]">Edit {kind === "video" ? "video" : "photo"}</h1>
          <button type="button" onClick={applyEdits} disabled={editing} className={`flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-bold text-black shadow-sm hover:bg-white/90 ${editorButton}`}>
            {editing ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} {editing ? "Rendering" : "Done"}
          </button>
        </header>

        {displayError && <div role="alert" className="mx-auto max-w-3xl px-4 pt-3 text-sm font-medium text-red-300">{displayError}</div>}

        <section className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col overflow-hidden px-0 sm:px-3">
          <div className="relative z-0 flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black sm:mt-2 sm:rounded-[22px]">
            {kind === "video" ? (
              <MediaVideoPlayer src={previewUrl} onLoadedMetadata={handleVideoMetadata} className="max-h-[72vh] max-w-full object-contain sm:max-h-[64vh]" style={mediaStyle} />
            ) : (
              <div ref={cropFrameRef} onPointerDown={startCropDrag} onPointerMove={moveCropDrag} onPointerUp={endCropDrag} onPointerCancel={endCropDrag} className={`relative flex shrink-0 items-center justify-center overflow-hidden ${activeCropRatio ? "touch-none cursor-grab active:cursor-grabbing" : ""}`} style={cropFrameStyle} aria-label={activeCropRatio ? "Drag photo to reposition crop" : "Photo preview"}>
                <img src={previewUrl} alt="Editing preview" draggable={false} onLoad={(event) => setImageNaturalSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} className={activeCropRatio ? "block h-full w-full select-none" : "block max-h-[66dvh] max-w-[94vw] select-none object-contain"} style={compareOriginal ? { objectFit: "contain" } : activeCropRatio ? { ...mediaStyle, width: "100%", height: "100%", objectFit: "cover", objectPosition: `${edits.cropX ?? 50}% ${edits.cropY ?? 50}%` } : mediaStyle} />
              </div>
            )}
            {kind === "image" && (
              <button type="button" onClick={() => setCompareOriginal((value) => !value)} aria-pressed={compareOriginal} className={`absolute right-3 top-3 flex items-center gap-2 rounded-full px-3 py-2 text-xs font-bold text-white backdrop-blur ${compareOriginal ? "bg-white text-black" : "bg-black/65 hover:bg-black/85"} ${editorButton}`}>
                <Eye size={14} /> {compareOriginal ? "Original view" : "Compare original"}
              </button>
            )}
            <button type="button" onClick={autoFix} disabled={editing || kind !== "image"} aria-label="Auto fix" className={`absolute left-3 top-3 flex items-center gap-2 rounded-full bg-black/65 px-3 py-2 text-xs font-bold text-white backdrop-blur hover:bg-black/85 ${editorButton}`}><Sparkles size={14} /> Auto Fix</button>
          </div>

          <div className="relative z-20 max-h-[34dvh] shrink-0 overflow-y-auto overscroll-contain border-t border-white/10 bg-neutral-950 px-3 pb-[max(8px,env(safe-area-inset-bottom))] pt-1.5 sm:mt-2 sm:rounded-[20px] sm:border sm:bg-neutral-900 sm:p-2.5">
            <div className="mb-2 flex gap-1 overflow-x-auto border-b border-white/10 pb-2 sm:mb-3 sm:border-0 sm:pb-0" role="tablist" aria-label="Editor tools">
              {EDITOR_TABS.map((tab) => {
                const disabled = kind === "video" ? tab !== "Trim" : tab === "Trim";
                return (
                  <button key={tab} type="button" onClick={() => !disabled && setEditorTab(tab)} disabled={disabled} aria-pressed={editorTab === tab} className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold ${pressable} ${editorTab === tab ? "bg-white text-black" : "text-white/55 hover:bg-white/10 hover:text-white"} ${disabled ? "cursor-not-allowed opacity-30" : ""}`}>
                    {tab}
                  </button>
                );
              })}
            </div>

            {editorTab === "Adjust" && (
              <div className="grid gap-2 sm:grid-cols-3 sm:gap-3">
                {ADJUSTMENTS.map(({ key, label, icon: Icon, min, max }) => (
                  <label key={key} className={`rounded-2xl bg-white/[0.04] p-3 transition-colors ${edits[key] !== 100 ? "ring-1 ring-white/15" : ""}`}>
                    <span className="flex items-center justify-between text-xs font-semibold text-white/70"><span className="flex items-center gap-2"><Icon size={14} /> {label}</span><span className="tabular-nums text-white">{edits[key]}</span></span>
                    <input aria-label={`${label} value`} type="range" min={min} max={max} value={edits[key]} onChange={(event) => updateEdit(key, Number(event.target.value))} className="mt-3 w-full accent-white" disabled={editing} />
                  </label>
                ))}
                {editsChanged(edits) && <button type="button" onClick={resetEdits} disabled={editing} className={`justify-self-start rounded-full px-3 py-1.5 text-[11px] font-bold text-white/60 hover:bg-white/10 hover:text-white ${editorButton}`}>Reset adjustments</button>}
              </div>
            )}

            {editorTab === "Filters" && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {FILTERS.map((filter) => {
                  const selected = edits.filter === filter.id;
                  return (
                    <button key={filter.id} type="button" onClick={() => updateEdit("filter", filter.id)} disabled={editing} aria-pressed={selected} className={`group w-[72px] shrink-0 rounded-xl p-1 ${pressable} ${selected ? "bg-white shadow-[0_0_0_2px_rgba(255,255,255,0.22)]" : "bg-white/[0.04]"}`}>
                      <div className={`relative aspect-square overflow-hidden rounded-lg bg-neutral-800 transition-transform duration-200 ${selected ? "scale-[0.96]" : "group-hover:scale-[0.98]"}`}>
                        <img src={previewUrl} alt="" className="h-full w-full object-cover" style={{ filter: filter.css }} />
                        {selected && <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-black shadow-sm"><Check size={12} strokeWidth={3} /></span>}
                      </div>
                      <span className={`mt-1 block truncate text-[10px] font-semibold ${selected ? "text-black" : "text-white/65"}`}>{filter.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {editorTab === "Trim" && kind === "video" && (
              <div className="space-y-4">
                {trimDuration > 0 ? (
                  <>
                    <div className="flex items-end justify-between gap-3">
                      <div><div className="flex items-center gap-2 text-sm font-bold text-white"><Scissors size={16} /> Trim video</div><p className="mt-1 text-[11px] leading-5 text-white/45">Choose exactly which part of the video will be uploaded to the post.</p></div>
                      <div className="shrink-0 text-right text-[11px] font-bold tabular-nums text-white/70">{formatSeconds(trimStart)} — {formatSeconds(trimEnd)}<div className="mt-0.5 text-[10px] font-normal text-white/35">{Math.max(0, trimEnd - trimStart).toFixed(1)}s clip</div></div>
                    </div>
                    <div className="rounded-2xl bg-white/[0.04] p-3">
                      <div className="mb-3 flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35"><span>Start</span><span>{formatSeconds(trimDuration)} full video</span><span>End</span></div>
                      <label className="block text-[11px] font-semibold text-white/60">Start at {formatSeconds(trimStart)}<input aria-label="Video trim start" type="range" min="0" max={Math.max(0, trimDuration - 0.1)} step="0.1" value={trimStart} onChange={(event) => updateTrimStart(event.target.value)} disabled={editing} className="mt-2 w-full accent-white" /></label>
                      <label className="mt-4 block text-[11px] font-semibold text-white/60">End at {formatSeconds(trimEnd)}<input aria-label="Video trim end" type="range" min={Math.min(trimDuration, 0.1)} max={trimDuration} step="0.1" value={trimEnd || trimDuration} onChange={(event) => updateTrimEnd(event.target.value)} disabled={editing} className="mt-2 w-full accent-white" /></label>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {[15, 30, 60].filter((seconds) => seconds < trimDuration).map((seconds) => <button key={seconds} type="button" onClick={() => setTrimPreset(seconds)} disabled={editing} className={`rounded-full border border-white/10 bg-white/[0.04] px-3 py-2 text-[11px] font-bold text-white/75 hover:bg-white/10 ${editorButton}`}>First {seconds}s</button>)}
                      <button type="button" onClick={() => setTrimPreset("full")} disabled={editing || (!trimStart && trimEnd >= trimDuration - 0.05)} className={`rounded-full border border-white/10 bg-white/[0.04] px-3 py-2 text-[11px] font-bold text-white/75 hover:bg-white/10 ${editorButton}`}>Full video</button>
                    </div>
                    <div className={`rounded-2xl border px-3 py-2.5 text-[11px] leading-5 ${trimChanged ? "border-emerald-400/20 bg-emerald-400/[0.06] text-emerald-200/75" : "border-white/10 bg-white/[0.025] text-white/45"}`}>
                      {trimChanged ? "Done will render the selected clip locally. Only that clip is uploaded to Notell." : "No trim selected. The original video will be uploaded unchanged."}
                    </div>
                  </>
                ) : (
                  <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-5 text-center text-xs text-white/50">Loading video duration…</div>
                )}
              </div>
            )}

            {editorTab === "Crop" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div><p className="text-xs font-bold text-white">Crop & position</p><p className="mt-1 text-[11px] text-white/45">Choose Free to set your own crop width and height, or use an optional ratio. Drag the photo in the preview to position it.</p></div>
                  <button type="button" onClick={() => { updateEdit("cropX", 50); updateEdit("cropY", 50); }} disabled={editing || edits.crop === "original"} className="shrink-0 rounded-full border border-white/10 px-3 py-2 text-[10px] font-bold text-white/70 hover:bg-white/10 disabled:opacity-40">Recenter</button>
                </div>
                <div className="flex gap-2 overflow-x-auto pb-1">
                {CROP_RATIOS.map((ratio) => {
                  const selected = edits.crop === ratio.id;
                  return (
                    <button key={ratio.id} type="button" onClick={() => updateEdit("crop", ratio.id)} disabled={editing || kind === "video"} aria-pressed={selected} className={`relative flex min-w-[78px] flex-col items-center gap-2 rounded-2xl border px-3 py-3 text-xs font-bold ${pressable} ${selected ? "border-white bg-white text-black shadow-sm" : "border-white/10 bg-white/[0.04] text-white/70 hover:bg-white/10"} ${kind === "video" ? "opacity-45" : ""}`}>
                      <Crop size={16} /> {ratio.label}
                    </button>
                  );
                })}
                </div>
                {edits.crop !== "original" && (
                  <div className="grid w-full gap-3 rounded-2xl bg-white/[0.04] p-3 sm:grid-cols-2">
                    {edits.crop === "free" && (
                      <>
                        <label className="block text-[11px] font-semibold text-white/65">
                          Crop width <span className="float-right tabular-nums text-white">{edits.cropWidth ?? 80}%</span>
                          <input aria-label="Free crop width" type="range" min="10" max="100" value={edits.cropWidth ?? 80} onChange={(event) => updateEdit("cropWidth", Number(event.target.value))} disabled={editing} className="mt-2 w-full accent-white" />
                        </label>
                        <label className="block text-[11px] font-semibold text-white/65">
                          Crop height <span className="float-right tabular-nums text-white">{edits.cropHeight ?? 80}%</span>
                          <input aria-label="Free crop height" type="range" min="10" max="100" value={edits.cropHeight ?? 80} onChange={(event) => updateEdit("cropHeight", Number(event.target.value))} disabled={editing} className="mt-2 w-full accent-white" />
                        </label>
                      </>
                    )}
                    <label className="block text-[11px] font-semibold text-white/65">
                      Horizontal position <span className="float-right tabular-nums text-white">{edits.cropX ?? 50}%</span>
                      <input aria-label="Crop horizontal position" type="range" min="0" max="100" value={edits.cropX ?? 50} onChange={(event) => updateEdit("cropX", Number(event.target.value))} disabled={editing} className="mt-2 w-full accent-white" />
                    </label>
                    <label className="block text-[11px] font-semibold text-white/65">
                      Vertical position <span className="float-right tabular-nums text-white">{edits.cropY ?? 50}%</span>
                      <input aria-label="Crop vertical position" type="range" min="0" max="100" value={edits.cropY ?? 50} onChange={(event) => updateEdit("cropY", Number(event.target.value))} disabled={editing} className="mt-2 w-full accent-white" />
                    </label>
                    <button type="button" onClick={() => { updateEdit("cropX", 50); updateEdit("cropY", 50); }} disabled={editing} className="justify-self-start rounded-full border border-white/10 px-3 py-2 text-[11px] font-bold text-white/70 hover:bg-white/10">Center crop</button>
                  </div>
                )}
              </div>
            )}

            {editorTab === "Transform" && (
              <div className="flex flex-wrap gap-2">
                {[
                  ["Rotate left", () => updateEdit("rotation", (edits.rotation + 270) % 360), RotateCcw],
                  ["Rotate right", () => updateEdit("rotation", (edits.rotation + 90) % 360), RotateCw],
                  ["Flip", () => updateEdit("flipX", !edits.flipX), RotateCw],
                  ["Reset", resetEdits, RotateCcw],
                ].map(([label, action, Icon]) => <button key={label} type="button" onClick={action} disabled={editing || kind === "video"} className={`flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-xs font-bold text-white/80 hover:bg-white/10 hover:text-white ${editorButton}`}><Icon size={15} /> {label}</button>)}
              </div>
            )}
          </div>

          {kind === "video" && <p className="px-3 pt-2 text-center text-[10px] text-white/40 sm:text-[11px]">Video editing currently supports local trimming only. Other image-only tools are disabled so the published file always matches the editor.</p>}
          {kind === "image" && <p className="px-3 pt-2 text-center text-[10px] text-white/35 sm:text-[11px]">{editorTab === "Crop" && edits.crop !== "original" ? "Drag directly on the photo to reposition the crop. Use the sliders for precise placement; Done applies it and Cancel discards it." : "Edits are rendered locally only when you press Done. Cancel keeps the current media unchanged."}</p>}
        </section>
      </main>
    );
  }

  if (step === "share") {
    return (
      <main className="min-h-[calc(100vh-64px)] bg-neutral-950 pb-10 text-white">
        <section className="mx-auto w-full max-w-[760px] px-3 sm:px-5">
          <header className="sticky top-0 z-20 -mx-3 flex h-16 items-center justify-between border-b border-white/10 bg-neutral-950/95 px-4 backdrop-blur-xl sm:-mx-5 sm:px-6">
            <button type="button" onClick={() => setStep("preview")} disabled={uploading || loading} className={`flex h-10 items-center gap-1 rounded-full px-2 text-sm font-semibold text-white/75 hover:bg-white/10 ${pressable}`}><ArrowLeft size={19} /> Back</button>
            <div className="text-center"><h1 className="text-[17px] font-bold">New post</h1><p className="hidden text-[11px] text-white/40 sm:block">Final details</p></div>
            <button type="button" onClick={handleShare} disabled={uploading || loading} className={`flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-[13px] font-bold text-black shadow-sm hover:bg-white/85 ${pressable}`}>{uploading || loading ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} {uploading ? "Uploading" : loading ? "Posting" : pendingPostId ? "Retry music" : "Share"}</button>
          </header>
          {displayError && <div role="alert" className="mx-1 mt-4 rounded-2xl border border-red-400/20 bg-red-400/10 px-4 py-3 text-sm font-medium text-red-200">{displayError}</div>}
          <div className="mt-4 overflow-hidden rounded-[28px] border border-white/10 bg-neutral-900 shadow-xl sm:grid sm:grid-cols-[minmax(280px,0.9fr)_1.1fr]">
            <div className="relative flex aspect-square items-center justify-center overflow-hidden bg-black sm:aspect-auto sm:min-h-[460px]">
              {kind === "video" ? <MediaVideoPlayer src={previewUrl} className="h-full w-full object-contain" /> : <img src={previewUrl} alt="Post preview" className="h-full w-full object-contain" />}
            </div>
            <div className="flex min-w-0 flex-col p-4 sm:p-5">
              <div className="flex items-center gap-3 border-b border-white/10 pb-4">
                <div className="h-10 w-10 overflow-hidden rounded-full bg-white/10">{kind === "video" ? <video src={previewUrl} muted playsInline className="h-full w-full object-cover" /> : <img src={previewUrl} alt="" className="h-full w-full object-cover" />}</div>
                <div><p className="text-sm font-bold">Your post</p><p className="text-[11px] text-white/40">Choose how you want to share it</p></div>
              </div>
              <label htmlFor="post-caption-share" className="mt-4 text-xs font-bold text-white/65">Caption</label>
              <textarea id="post-caption-share" value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={MAX_CAPTION_LENGTH} rows={5} placeholder="Write a caption..." className="mt-2 w-full resize-none rounded-2xl border border-white/10 bg-white/[0.05] p-3 text-sm leading-6 text-white outline-none placeholder:text-white/35 focus:border-white/30" />
              <div className="mt-1 text-right text-[10px] text-white/40">{caption.length}/{MAX_CAPTION_LENGTH}</div>
              <div className="mt-4"><MusicPicker value={music} onChange={setMusic} disabled={uploading || loading} /></div>
              <label className="mt-4 text-xs font-bold text-white/65">Audience</label>
              <select value={visibility} onChange={(event) => setVisibility(event.target.value)} disabled={uploading || loading} className="mt-2 w-full rounded-2xl border border-white/10 bg-white/[0.05] p-3 text-sm text-white outline-none focus:border-white/30">
                <option value="public">Public</option><option value="followers">Followers</option><option value="subscribers">Subscribers</option><option value="selected">Selected users</option><option value="private">Only me</option>
              </select>
              {uploading && (
                <div role="status" aria-live="polite" className="mt-5 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                  <div className="flex items-center justify-between gap-3 text-xs font-semibold text-white/80">
                    <span className="flex min-w-0 items-center gap-2"><Loader2 size={14} className="shrink-0 animate-spin" /> <span className="truncate">{uploadStage || "Working…"}</span></span>
                    {uploadProgress !== null && <span className="shrink-0 tabular-nums text-white/55">{uploadProgress}%</span>}
                  </div>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div className={`h-full rounded-full bg-white transition-[width] duration-200 ${uploadProgress === null ? "w-1/3 animate-pulse" : ""}`} style={uploadProgress === null ? undefined : { width: `${uploadProgress}%` }} />
                  </div>
                  {uploadTransfer && (
                    <div className="mt-2 flex items-center justify-between gap-2 text-[10px] tabular-nums text-white/45">
                      <span>{formatBytes(uploadTransfer.loaded)} of {formatBytes(uploadTransfer.total)}</span>
                      <span>{formatRate(uploadTransfer.speed)}</span>
                    </div>
                  )}
                  <p className="mt-2 text-[10px] leading-4 text-white/40">
                    {uploadStage === "Publishing your post" || uploadStage === "Saving music details"
                      ? "Your media is sent. Notell is finishing the post now."
                      : "Keep Notell open while your media is being sent."}
                  </p>
                </div>
              )}
              <button type="button" onClick={handleShare} disabled={uploading || loading} className={`mt-auto flex h-12 w-full items-center justify-center gap-2 rounded-full bg-white text-sm font-bold text-black shadow-sm hover:bg-white/85 ${pressable}`}>{uploading || loading ? <Loader2 size={17} className="animate-spin" /> : <Check size={17} />} {uploading ? "Uploading..." : loading ? "Publishing..." : pendingPostId ? "Retry music attachment" : "Share post"}</button>
            </div>
          </div>
        </section>
      </main>
    );
  }

  if (step === "preview") {
    return (
      <main className="min-h-[calc(100vh-64px)] bg-neutral-950 pb-10 text-white">
        <section className="mx-auto w-full max-w-[760px] px-3 sm:px-5">
          <header className="sticky top-0 z-20 -mx-3 flex h-16 items-center justify-between border-b border-white/10 bg-neutral-950/90 px-4 backdrop-blur-xl sm:-mx-5 sm:px-6">
            <button type="button" onClick={() => { setStep("select"); setAccept(ACCEPTED_MEDIA); }} disabled={uploading || loading} className={`flex h-10 items-center gap-1 rounded-full px-2 text-sm font-semibold text-white/75 hover:bg-white/10 ${pressable}`}><ArrowLeft size={19} /> Change</button>
            <div className="text-center"><h1 className="text-[17px] font-bold text-white">Preview</h1><p className="hidden text-[11px] text-white/40 sm:block">Looks good? Share it.</p></div>
            <button type="button" onClick={() => setStep("share")} disabled={uploading || loading} className={`flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-[14px] font-bold text-black shadow-sm hover:bg-white/85 ${pressable}`}>Next <ArrowLeft size={15} className="rotate-180" /></button>
          </header>

          {displayError && <div role="alert" className="mx-1 mt-4 rounded-2xl border border-red-400/20 bg-red-400/10 px-4 py-3 text-sm font-medium text-red-200">{displayError}</div>}

          <div className="mt-4 overflow-hidden rounded-[28px] bg-neutral-950 shadow-xl">
            <div className="relative flex h-[min(68dvh,720px)] min-h-[420px] items-center justify-center overflow-hidden bg-black">
              {kind === "video" ? <MediaVideoPlayer src={previewUrl} className="h-full w-full object-contain" /> : <img src={previewUrl} alt="Post preview" className="h-full w-full object-contain" />}
              <button type="button" onClick={openEditor} disabled={uploading || loading} className={`absolute bottom-4 left-4 flex h-11 w-11 items-center justify-center rounded-full bg-black/70 text-white shadow-lg ring-1 ring-white/15 backdrop-blur hover:bg-black/85 ${pressable} disabled:opacity-50`} aria-label="Edit media" title="Edit media"><Pencil size={17} /></button>
              <button type="button" onClick={reset} disabled={uploading || loading} className={`absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur hover:bg-black/85 ${pressable} disabled:opacity-50`} aria-label="Remove media"><X size={18} /></button>
              <span className="absolute right-4 bottom-4 flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-2 text-[11px] font-bold text-white backdrop-blur">{kind === "video" ? <Video size={13} /> : <ImageIcon size={13} />}{kind === "video" ? "Video" : "Photo"}</span>
            </div>
             <div className="border-t border-white/10 bg-neutral-950 p-4">
               {kind === "video" && videoTrimmed && <div className="mb-3 flex items-center gap-2 rounded-2xl border border-emerald-400/20 bg-emerald-400/[0.06] px-3 py-2.5 text-[11px] font-semibold text-emerald-200/80"><Scissors size={14} /> Trimmed clip ready.</div>}
               <div className="flex items-center justify-between gap-3">
                 <div><p className="text-sm font-bold text-white">Your media is ready</p><p className="mt-1 text-[11px] text-white/40">Tap Next to add your caption, sound and audience.</p></div>
                 <button type="button" onClick={openEditor} disabled={uploading || loading} className={`rounded-full bg-white/10 px-3 py-2 text-[11px] font-bold text-white hover:bg-white/15 ${pressable}`}>Edit</button>
               </div>
             </div>
          </div>
          <div className="mt-3 rounded-2xl border border-white/10 bg-neutral-900/90 p-3 shadow-lg">
            {captionOpen ? (
              <div>
                <textarea autoFocus value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={MAX_CAPTION_LENGTH} rows={2} placeholder="Write a caption..." aria-label="Post caption" className="w-full resize-none bg-transparent text-sm leading-6 text-white outline-none placeholder:text-white/35" />
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-[10px] tabular-nums text-white/35">{caption.length}/{MAX_CAPTION_LENGTH}</span>
                  <button type="button" onClick={() => setCaptionOpen(false)} className="rounded-full bg-white px-3 py-1.5 text-[11px] font-bold text-black">Done</button>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => setCaptionOpen(true)} className="flex min-h-10 w-full items-center gap-3 text-left text-sm text-white/45">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/70">✎</span>
                <span className="min-w-0 flex-1 truncate">{caption.trim() || "Write a caption…"}</span>
                <span className="rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-bold text-white/75">Edit</span>
              </button>
            )}
          </div>
          {videoTrimmed && <p className="mt-2 text-center text-[10px] text-white/40">Your selected video clip has been rendered locally and is ready to upload.</p>}
          {imageHasEdits && <p className="mt-2 text-center text-[10px] text-white/40">Edited photo ready to share.</p>}
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-[calc(100vh-64px)] bg-neutral-950 pb-10 text-white">
      <section className="mx-auto w-full max-w-[760px] px-3 sm:px-5">
        <header className="sticky top-0 z-20 -mx-3 flex h-16 items-center justify-between border-b border-white/10 bg-neutral-950/90 px-4 backdrop-blur-xl sm:-mx-5 sm:px-6">
          <button type="button" onClick={() => navigate(-1)} className={`flex h-10 w-10 items-center justify-start rounded-full text-white hover:bg-white/10 ${pressable}`} aria-label="Go back"><ArrowLeft size={21} /></button>
          <div className="text-center"><h1 className="text-[17px] font-bold tracking-tight text-white">Create post</h1><p className="hidden text-[11px] text-white/40 sm:block">Choose media to get started</p></div>
          <span className="w-10" />
        </header>

        {displayError && <div role="alert" className="mx-1 mt-4 rounded-2xl border border-red-400/20 bg-red-400/10 px-4 py-3 text-sm font-medium text-red-200">{displayError}</div>}
        <input ref={inputRef} type="file" accept={accept} onChange={handleInput} className="hidden" />

        <div onDragOver={(event) => { event.preventDefault(); setDragActive(true); }} onDragLeave={() => setDragActive(false)} onDrop={(event) => { event.preventDefault(); setDragActive(false); chooseFile(event.dataTransfer.files?.[0]); }} className={`relative mt-4 flex min-h-[500px] w-full flex-col items-center justify-center overflow-hidden rounded-[30px] border px-6 text-center transition ${dragActive ? "border-white/40 bg-white/10" : "border-white/10 bg-neutral-900 shadow-xl"}`}>
          <div className="absolute left-5 top-5 flex items-center gap-2 rounded-full border border-white/10 bg-neutral-950/90 px-3 py-1.5 text-xs font-semibold text-white/65 shadow-sm"><Sparkles size={14} className="text-white" /> Media studio</div>
          <div className="flex h-20 w-20 items-center justify-center rounded-[24px] bg-white/10 text-white ring-8 ring-white/5"><Plus size={38} strokeWidth={1.8} /></div>
          <h2 className="mt-7 text-[21px] font-bold tracking-tight text-white">Pick a photo or video</h2>
          <p className="mt-2 max-w-sm text-sm leading-5 text-white/50">Select media first. You can then trim a video, add an optional MP3, preview everything, edit the media, and share.</p>
          <button type="button" onClick={() => { setAccept(ACCEPTED_MEDIA); inputRef.current?.click(); }} className={`mt-6 rounded-full bg-white px-6 py-3 text-sm font-bold text-black shadow-sm hover:bg-white/85 ${pressable}`}>Browse device</button>
          <div className="mt-5 flex flex-wrap justify-center gap-2 text-[11px] font-medium text-white/40"><span>JPG</span><span>•</span><span>PNG</span><span>•</span><span>WEBP</span><span>•</span><span>MP4</span><span>•</span><span>MOV</span><span>•</span><span>WEBM</span><span>•</span><span>Up to 100MB</span></div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3">
          <button type="button" onClick={() => { setAccept("image/*"); inputRef.current?.click(); }} className={`flex h-12 items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.05] text-sm font-bold text-white/80 shadow-sm hover:bg-white/10 ${pressable}`}><ImageIcon size={18} className="text-white" /> Photo</button>
          <button type="button" onClick={() => { setAccept("video/*"); inputRef.current?.click(); }} className={`flex h-12 items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.05] text-sm font-bold text-white/80 shadow-sm hover:bg-white/10 ${pressable}`}><Video size={18} className="text-white" /> Video</button>
        </div>
        <p className="pb-2 pt-4 text-center text-[11px] leading-5 text-white/40">Music is optional and attached only after the main post media is published.</p>
      </section>
    </main>
  );
};