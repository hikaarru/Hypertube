"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/components/I18n";
import { api } from "@/components/useApi";
import type { MessageKey } from "@/lib/i18n/dict";
import { LANGUAGE_NAMES } from "@/lib/i18n/languages";

type Status = {
  status: string;
  error: string | null;
  swarm: string | null;
  progress: number;
  downloadRate: number;
  peers: number;
  buffered: number;
  mode: "native" | "remux" | "transcode" | null;
  duration: number | null;
  subtitles: string[];
  qualities?: number[];
  complete: boolean;
};

const fmtTime = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  return `${h ? `${h}:` : ""}${String(m).padStart(h ? 2 : 1, "0")}:${String(sec).padStart(2, "0")}`;
};
const fmtRate = (b: number) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB/s` : `${Math.round(b / 1e3)} kB/s`);

export function Player({ movieId, title }: { movieId: string; title: string }) {
  const { t, lang } = useT();
  const [started, setStarted] = useState(false);
  const [st, setSt] = useState<Status | null>(null);
  const [failed, setFailed] = useState(false);
  const [offset, setOffset] = useState(0); // converted streams restart at ?t=offset
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [subChoice, setSubLang] = useState<string | null>(null);
  const [mediaStream, setMediaStream] = useState(false);
  const [quality, setQuality] = useState(0); // 0 = original; otherwise a lower height, re-encoded by the worker
  const resumeAt = useRef<number | null>(null); // where to continue after going back to the native file
  const video = useRef<HTMLVideoElement>(null);
  const mirror = useRef<HTMLVideoElement>(null);
  const markedWatched = useRef(false);

  const ready = st?.status === "ready";
  const converted = ready && (st?.mode !== "native" || quality > 0);

  const poll = useCallback(async () => {
    const r = await api<Status>(`/api/movies/${movieId}/play`, { method: "POST" });
    if (!r.ok) {
      setFailed(true);
      return null;
    }
    setSt(r.data);
    if (r.data.status === "error") setFailed(true);
    return r.data;
  }, [movieId]);

  // Follow buffering, then keep showing download progress while watching.
  useEffect(() => {
    if (!started || failed) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const s = await poll();
      if (stop || !s || s.status === "error") return;
      timer = setTimeout(tick, s.status === "ready" ? (s.complete ? 30000 : 3000) : 1000);
    };
    void tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [started, failed, poll]);

  // Default subtitle: the user's language when available (English stays selectable), until the user picks.
  const subLang = subChoice ?? (lang !== "en" && st?.subtitles?.includes(lang) ? lang : "");

  // Show the chosen text track.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    for (const track of Array.from(v.textTracks)) track.mode = track.language === subLang ? "showing" : "disabled";
  }, [subLang, offset, ready, st?.subtitles?.length]);

  const src = ready
    ? `/api/movies/${movieId}/stream${converted ? `?t=${offset.toFixed(3)}${quality ? `&h=${quality}` : ""}` : ""}`
    : undefined;

  function changeQuality(next: number) {
    const v = video.current;
    const at = converted ? offset + current : (v?.currentTime ?? 0);
    const wasPlaying = v ? !v.paused : false;
    setQuality(next);
    if (next === 0 && st?.mode === "native") {
      resumeAt.current = at; // native file: seek after its metadata is loaded
      setOffset(0);
    } else {
      setOffset(Math.max(0, Math.min(at, (st?.duration ?? 0) - 1)));
    }
    setCurrent(0);
    requestAnimationFrame(() => {
      if (wasPlaying) void video.current?.play().catch(() => {});
    });
  }

  function onPlay() {
    setPlaying(true);
    if (!markedWatched.current) {
      markedWatched.current = true;
      void api(`/api/movies/${movieId}/watched`, { method: "PUT" });
    }
  }

  function seekConverted(to: number) {
    const v = video.current;
    const was = v ? !v.paused : true;
    setOffset(Math.max(0, Math.min(to, (st?.duration ?? 0) - 1)));
    setCurrent(0);
    requestAnimationFrame(() => {
      if (was) void video.current?.play().catch(() => {});
    });
  }

  // Bonus: MediaStream mode. The decoded <video> is captured with captureStream() and the
  // resulting MediaStream is played by a second element through srcObject.
  useEffect(() => {
    const v = video.current as (HTMLVideoElement & { captureStream?: () => MediaStream; mozCaptureStream?: () => MediaStream }) | null;
    const m = mirror.current;
    if (!mediaStream || !v || !m || !ready) {
      if (m) m.srcObject = null;
      return;
    }
    const capture = v.captureStream ?? v.mozCaptureStream;
    if (!capture) return;
    const ms = capture.call(v);
    m.srcObject = ms;
    void m.play().catch(() => {});
    return () => {
      m.srcObject = null;
    };
  }, [mediaStream, ready, offset]);

  const duration = st?.duration ?? 0;
  const position = converted ? offset + current : current;
  const statusKey = (`movie.status.${st?.status ?? "starting"}` as MessageKey);

  return (
    <section className="player" aria-label={title}>
      {!ready && (
        <div className="placeholder">
          {!started ? (
            <button type="button" className="btn primary" onClick={() => setStarted(true)} data-testid="play">▶ {t("movie.play")}</button>
          ) : failed ? (
            <div role="alert">
              <p>{t("movie.status.error")}</p>
              <button type="button" className="btn" onClick={() => { setFailed(false); setSt(null); }}>{t("common.retry")}</button>
            </div>
          ) : (
            <div role="status" aria-live="polite">
              <div className="spinner" style={{ margin: "0 auto 12px" }} />
              <p>{t(statusKey)}{st?.status === "buffering" ? ` ${Math.round((st.buffered ?? 0) * 100)}%` : ""}</p>
              {st?.status === "buffering" && <div className="progress" style={{ margin: "0 auto" }}><span style={{ width: `${Math.round(st.buffered * 100)}%` }} /></div>}
            </div>
          )}
        </div>
      )}

      {ready && (
        <>
          <video
            ref={video}
            key={converted ? `c-${offset}-${quality}` : "native"}
            src={src}
            controls={!converted && !mediaStream}
            autoPlay={converted && offset > 0}
            playsInline
            preload="auto"
            onPlay={onPlay}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => {
              if (resumeAt.current !== null) {
                e.currentTarget.currentTime = resumeAt.current;
                resumeAt.current = null;
              }
            }}
            style={mediaStream ? { position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" } : undefined}
            data-testid="video"
          >
            {st?.subtitles.map((l) => (
              <track key={`${l}-${offset}`} kind="subtitles" srcLang={l} label={LANGUAGE_NAMES[l] ?? l}
                src={`/api/movies/${movieId}/subtitles/${l}${converted && offset > 0 ? `?offset=${offset.toFixed(3)}` : ""}`} />
            ))}
          </video>
          {mediaStream && <video ref={mirror} playsInline muted={false} data-testid="mediastream-video" />}
          {(converted || mediaStream) && (
            <div className="controls">
              <button type="button" className="btn sm" onClick={() => (playing ? video.current?.pause() : void video.current?.play())}
                aria-label={playing ? "Pause" : "Play"}>{playing ? "❚❚" : "▶"}</button>
              <input type="range" min={0} max={Math.max(1, Math.floor(duration))} step={1} value={Math.floor(position)}
                aria-label="Seek" onChange={(e) => (converted ? seekConverted(Number(e.target.value)) : video.current && (video.current.currentTime = Number(e.target.value)))} />
              <span className="time">{fmtTime(position)} / {fmtTime(duration)}</span>
              <button type="button" className="btn sm" onClick={() => void (mediaStream ? mirror.current : video.current)?.requestFullscreen?.()} aria-label="Fullscreen">⛶</button>
            </div>
          )}
        </>
      )}

      {started && st && (
        <div className="bar">
          <span>{t("movie.downloaded")}: {Math.round(st.progress * 100)}%</span>
          {!st.complete && <span>{fmtRate(st.downloadRate)} · {st.peers} {t("movie.peers")}</span>}
          {st.swarm && <span>{t("movie.swarm")}: {st.swarm === "pdt" ? "publicdomaintorrents" : "archive.org"}</span>}
          {converted && <span>{t("movie.converted")}</span>}
          {ready && st.subtitles.length > 0 && (
            <label>
              {t("movie.subtitles")}{" "}
              <select className="input" style={{ width: "auto", display: "inline-block", padding: "2px 6px" }} value={subLang}
                onChange={(e) => setSubLang(e.target.value)} data-testid="subtitles">
                <option value="">{t("movie.subtitlesOff")}</option>
                {st.subtitles.map((l) => <option key={l} value={l}>{LANGUAGE_NAMES[l] ?? l}</option>)}
              </select>
            </label>
          )}
          {ready && (st.qualities?.length ?? 0) > 0 && (
            <label>
              {t("movie.quality")}{" "}
              <select className="input" style={{ width: "auto", display: "inline-block", padding: "2px 6px" }} value={quality}
                onChange={(e) => changeQuality(Number(e.target.value))} data-testid="quality">
                <option value={0}>{t("movie.qualityOriginal")}</option>
                {[...(st.qualities ?? [])].reverse().map((h) => <option key={h} value={h}>{h}p</option>)}
              </select>
            </label>
          )}
          {ready && (
            <label>
              <input type="checkbox" checked={mediaStream} onChange={(e) => setMediaStream(e.target.checked)} /> {t("movie.mediastream")}
            </label>
          )}
        </div>
      )}
    </section>
  );
}
