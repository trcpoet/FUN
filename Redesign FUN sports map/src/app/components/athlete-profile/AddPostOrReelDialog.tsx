import React, { useCallback, useEffect, useRef, useState } from "react";
import Cropper, { type Area } from "react-easy-crop";
import "react-easy-crop/react-easy-crop.css";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { Label } from "../ui/label";
import { Slider } from "../ui/slider";
import { Switch } from "../ui/switch";
import { Film, ImagePlus, Loader2 } from "lucide-react";
import { cn } from "../ui/utils";
import { uploadProfileFeedMedia, createFeedMediaPost, type FeedPostVisibility } from "../../../lib/api";
import { getCroppedImageFile, resizeImageFile } from "../../../lib/imageCrop";
import type { ActivityPost, HighlightEntry } from "../../../lib/athleteProfile";

export type AddFeedKind = "post" | "reel";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: AddFeedKind;
  onSave: (
    item:
      | { type: "post"; post: ActivityPost }
      | { type: "reel"; highlight: HighlightEntry }
  ) => Promise<void>;
};

function newId(prefix: string) {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${prefix}-${Date.now()}`;
}

function outputMime(originalType: string): string {
  if (originalType === "image/png" || originalType === "image/webp") return originalType;
  return "image/jpeg";
}

export function AddPostOrReelDialog({ open, onOpenChange, kind, onSave }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [captionOrTitle, setCaptionOrTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [visibility, setVisibility] = useState<FeedPostVisibility>("public");
  /**
   * What the feed already has, once the share went through. A retry then only finishes the
   * profile, with these words and this audience: editing them would leave the feed post saying
   * one thing and the profile another.
   */
  const [published, setPublished] = useState<{ text: string; visibility: FeedPostVisibility } | null>(null);
  /** Nothing changes while a post is on its way, or after the feed has it. */
  const locked = saving || published != null;

  const [squareCrop, setSquareCrop] = useState(true);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const croppedPixelsRef = useRef<Area | null>(null);
  /**
   * How far this upload got. "Try again" picks up from there: the file is not uploaded twice,
   * the post does not reach the feed twice, and the profile does not get a second copy.
   */
  const progressRef = useRef<{
    file: File;
    uploaded?: { url: string; path: string | null; mediaKind: "image" | "video" };
    shared?: boolean;
  } | null>(null);

  const resetCropState = useCallback(() => {
    setSquareCrop(true);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    croppedPixelsRef.current = null;
  }, []);

  /**
   * Which opening of the dialog this is. A submission started in one (then cancelled) must not
   * reach into the next one: its late answers are ignored, whatever they say.
   */
  const sessionRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    sessionRef.current += 1;
    setFile(null);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setCaptionOrTitle("");
    setSaving(false);
    setError(null);
    setVisibility("public");
    resetCropState();
    progressRef.current = null;
    setPublished(null);
  }, [open, kind, resetCropState]);

  // A new crop is new pixels to upload — unless the post has already gone out with the old ones.
  useEffect(() => {
    const p = progressRef.current;
    if (p && !p.shared) p.uploaded = undefined;
  }, [crop, zoom, squareCrop]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setFile(null);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setCaptionOrTitle("");
      setError(null);
      resetCropState();
      progressRef.current = null;
      setPublished(null);
      sessionRef.current += 1;
    }
    onOpenChange(next);
  };

  const onCropComplete = useCallback((_area: Area, pixels: Area) => {
    croppedPixelsRef.current = pixels;
  }, []);

  const onPickFile = (list: FileList | null) => {
    const f = list?.[0];
    if (!f) return;
    if (!f.type.startsWith("image/") && !f.type.startsWith("video/")) {
      setError("Choose an image or video file.");
      return;
    }
    setError(null);
    resetCropState();
    setFile(f);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(f);
    });
  };

  const submit = async () => {
    if (!file || !previewUrl) {
      setError("Choose a file from your device.");
      return;
    }
    setError(null);
    setSaving(true);
    if (progressRef.current?.file !== file) progressRef.current = { file };
    const progress = progressRef.current;
    const session = sessionRef.current;
    const stale = () => sessionRef.current !== session;
    try {
      if (!progress.uploaded) {
        let uploadFile: File = file;

        if (file.type.startsWith("image/") && squareCrop) {
          if (!croppedPixelsRef.current) {
            setError("Wait a moment for the crop preview to finish loading, or turn off square crop.");
            setSaving(false);
            return;
          }
          uploadFile = await getCroppedImageFile(previewUrl, croppedPixelsRef.current, file.name, {
            maxEdge: 1920,
            mimeType: outputMime(file.type),
          });
        } else if (file.type.startsWith("image/")) {
          // Always downscale large images even without crop (avoids multi-MB uploads).
          uploadFile = await resizeImageFile(previewUrl, file.name, {
            maxEdge: 1600,
            mimeType: outputMime(file.type),
            quality: 0.82,
          });
        }

        const folder = kind === "post" ? "posts" : "reels";
        const { url, path, error: upErr } = await uploadProfileFeedMedia(uploadFile, folder);
        if (stale()) return;
        if (upErr || !url) throw new Error(upErr?.message ?? "Upload failed");
        progress.uploaded = {
          url,
          path: path ?? null,
          mediaKind: uploadFile.type.startsWith("video/") ? "video" : "image",
        };
      }

      const { url, path, mediaKind } = progress.uploaded;
      // After a feed share, the profile gets what the feed got.
      const text = published?.text ?? captionOrTitle.trim();

      // Publish to the shared feed (feed_media_posts) with the chosen audience. A failure is
      // said, not logged: the profile entry alone is no evidence the post is on the feed.
      if (path && !progress.shared) {
        const { error: feedErr } = await createFeedMediaPost({
          storagePath: path,
          body: text,
          visibility,
        });
        if (stale()) return;
        if (feedErr) throw new Error("Couldn't post it to the feed. Try again — it won't upload twice.");
        progress.shared = true;
        setPublished({ text, visibility });
      }

      try {
        if (kind === "post") {
          const post: ActivityPost = {
            id: newId("post"),
            caption: text,
            mediaUrl: url,
            mediaKind,
          };
          await onSave({ type: "post", post });
        } else {
          const highlight: HighlightEntry = {
            id: newId("reel"),
            kind: "clip",
            title: text,
            thumbUrl: url,
            mediaKind,
          };
          await onSave({ type: "reel", highlight });
        }
      } catch (e) {
        // The feed already has it: Try again finishes the profile, and posts nothing twice.
        if (progress.shared) throw new Error("It's on the feed, but couldn't be added to your profile. Try again.");
        throw e;
      }

      if (stale()) return;
      progressRef.current = null;
      handleOpenChange(false);
    } catch (e) {
      if (stale()) return;
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      if (!stale()) setSaving(false);
    }
  };

  const isPost = kind === "post";
  const isImage = Boolean(file?.type?.startsWith("image/"));
  const isVideo = Boolean(file?.type?.startsWith("video/"));

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className={cn(
          "bg-[#0c1222] border-white/10 text-slate-100 sm:max-w-lg",
          "max-h-[min(92vh,720px)] overflow-y-auto"
        )}
        aria-describedby={undefined}
      >
        <DialogHeader>
          <DialogTitle className="text-white pr-8">{isPost ? "New post" : "New reel"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <p className="text-xs text-slate-500">
            {isPost
              ? "Upload a photo or video. For photos you can square-crop and we resize long edges to max 1920px before upload."
              : "Upload a cover image or clip. Photos can be square-cropped and resized the same way."}
          </p>

          <label className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/15 bg-white/[0.03] px-4 py-8 cursor-pointer hover:bg-white/[0.06] transition-colors">
            <ImagePlus className="size-8 text-slate-500" />
            <span className="text-sm text-slate-400">Choose from files</span>
            <input
              type="file"
              accept="image/*,video/*"
              className="sr-only"
              disabled={locked}
              onChange={(e) => {
                onPickFile(e.target.files);
                e.target.value = "";
              }}
            />
          </label>

          {previewUrl && file && (
            <div className="space-y-3">
              {isImage && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white">Square crop &amp; resize</p>
                    <p className="text-[11px] text-slate-500">Off = upload the full image as-is.</p>
                  </div>
                  <Switch
                    checked={squareCrop}
                    disabled={locked}
                    onCheckedChange={setSquareCrop}
                    className="data-[state=checked]:bg-emerald-600"
                  />
                </div>
              )}

              {isImage && squareCrop ? (
                <>
                  <div
                    className={cn(
                      "relative h-56 w-full overflow-hidden rounded-xl border border-white/10 bg-black",
                      locked && "pointer-events-none opacity-80",
                    )}
                    aria-disabled={locked || undefined}
                  >
                    <Cropper
                      image={previewUrl}
                      crop={crop}
                      zoom={zoom}
                      aspect={1}
                      onCropChange={setCrop}
                      onZoomChange={setZoom}
                      onCropComplete={onCropComplete}
                      showGrid={false}
                      objectFit="contain"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-slate-400">Zoom</Label>
                    <Slider
                      disabled={locked}
                      min={100}
                      max={300}
                      step={1}
                      value={[Math.round(zoom * 100)]}
                      onValueChange={(v) => setZoom(v[0]! / 100)}
                      className="py-1"
                    />
                  </div>
                </>
              ) : (
                <div className="relative aspect-square w-full max-h-56 mx-auto overflow-hidden rounded-xl bg-slate-900 border border-white/10">
                  {isVideo ? (
                    <>
                      <video src={previewUrl} className="size-full object-cover" muted playsInline loop />
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none bg-black/25">
                        <Film className="size-8 text-white/90" />
                      </div>
                    </>
                  ) : (
                    <img src={previewUrl} alt="" className="size-full object-contain bg-black" />
                  )}
                </div>
              )}
            </div>
          )}

          <div className="space-y-2">
            <Label className="text-slate-400">{isPost ? "Caption" : "Title"}</Label>
            {isPost ? (
              <Textarea
                value={published?.text ?? captionOrTitle}
                disabled={locked}
                onChange={(e) => setCaptionOrTitle(e.target.value)}
                placeholder="Say something about this post…"
                rows={3}
                maxLength={500}
                className="bg-slate-900/80 border-white/10 text-white placeholder:text-slate-600 resize-none"
              />
            ) : (
              <Input
                value={published?.text ?? captionOrTitle}
                disabled={locked}
                onChange={(e) => setCaptionOrTitle(e.target.value)}
                placeholder="e.g. Game highlights"
                maxLength={120}
                className="bg-slate-900/80 border-white/10 text-white placeholder:text-slate-600"
              />
            )}
          </div>

          <div className="space-y-2">
            <Label className="text-slate-400">Audience</Label>
            <div className="grid grid-cols-3 gap-2">
              {(["public", "squad", "private"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  disabled={locked}
                  aria-pressed={(published?.visibility ?? visibility) === v}
                  onClick={() => setVisibility(v)}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-xs font-semibold capitalize transition-colors disabled:cursor-not-allowed",
                    (published?.visibility ?? visibility) === v
                      ? "border-emerald-500/60 bg-emerald-600/20 text-white"
                      : "border-white/10 bg-white/[0.03] text-slate-400 hover:bg-white/[0.06]",
                  )}
                >
                  {v}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">
              {visibility === "public"
                ? "Anyone — unless your profile is private, then just your squad."
                : visibility === "squad"
                  ? "Only your squad (mutual or approved follows)."
                  : "Only you."}
            </p>
          </div>

          {error && <p className="text-xs text-amber-400">{error}</p>}
        </div>

        <DialogFooter className="gap-2 sm:gap-2 flex-col sm:flex-row">
          <Button type="button" variant="ghost" className="text-slate-400" onClick={() => handleOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={saving || !file}
            className="bg-emerald-600 hover:bg-emerald-500 text-white"
            onClick={() => void submit()}
          >
            {saving ? (
              <>
                <Loader2 className="size-4 animate-spin mr-2" />
                Uploading…
              </>
            ) : isPost ? (
              "Post"
            ) : (
              "Add reel"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
