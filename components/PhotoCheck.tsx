"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Modal from "@/components/ui/Modal";
import type { IdCheck } from "@/lib/visitor-photos";

const FLAGS: Record<string, string> = {
  no_text: "No ID number found on the photo",
  low_confidence: "Photo is hard to read",
  id_mismatch: "Number on the ID differs from the one typed in",
  ocr_failed: "Could not be read automatically",
};

type Loaded = { url: string; src: string | null };

/** Loads a private photo once, so that enlarging it does not open it again. */
function usePhoto(url: string | null) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    if (!url) return;
    const stop = new AbortController();
    let src: string | null = null;
    fetch(url, { signal: stop.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Photo: ${res.status}`);
        const blob = await res.blob();
        if (stop.signal.aborted) return;
        src = URL.createObjectURL(blob);
        setLoaded({ url, src });
      })
      .catch(() => {
        if (!stop.signal.aborted) setLoaded({ url, src: null });
      });
    return () => {
      stop.abort();
      if (src) URL.revokeObjectURL(src);
    };
  }, [url]);

  if (!url) return { state: "missing" as const };
  if (loaded?.url !== url) return { state: "loading" as const };
  return loaded.src ? { state: "ready" as const, src: loaded.src } : { state: "failed" as const };
}

/** The visitor's face next to their ID, for a guard who compares the two. */
export default function PhotoCheck({ name, check }: { name: string; check: IdCheck }) {
  const photos = [
    { label: "Selfie", alt: `Selfie of ${name}`, ...usePhoto(check.selfie_url) },
    { label: "ID photo", alt: `ID of ${name}`, ...usePhoto(check.id_document_url) },
  ];
  const [open, setOpen] = useState<number | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const shown = open === null ? null : photos[open];

  const show = (index: number | null) => {
    setZoomed(false);
    setOpen(index);
  };

  return (
    <section aria-label="Photo check" className="mt-5 border-t border-ink/10 pt-4">
      <div className="grid grid-cols-2 gap-3">
        {photos.map((photo, i) => (
          <div key={photo.label}>
            <p className="mb-1 text-sm font-medium text-ink">{photo.label}</p>
            {photo.state === "ready" ? (
              <button
                type="button"
                onClick={() => show(i)}
                aria-label={`Enlarge ${photo.label}`}
                className="focus-ring relative block aspect-[4/3] w-full cursor-zoom-in overflow-hidden rounded-card border border-ink/15 bg-ink/5"
              >
                <Image src={photo.src} alt={photo.alt} unoptimized fill sizes="50vw" className="object-contain" />
              </button>
            ) : (
              <div className="flex aspect-[4/3] items-center justify-center rounded-card border border-dashed border-ink/25 p-3 text-center text-sm text-ink/65">
                {photo.state === "loading"
                  ? "Loading…"
                  : photo.state === "missing"
                    ? "Not provided"
                    : "Could not be loaded"}
              </div>
            )}
          </div>
        ))}
      </div>

      <OcrBadges ocr={check.ocr} />

      <Modal open={!!shown} onClose={() => show(null)} title={shown?.label ?? "Photo"} wide>
        {shown?.state === "ready" && (
          <>
            <div className="flex gap-2">
              {photos.map((photo, i) => (
                <button
                  key={photo.label}
                  type="button"
                  disabled={photo.state !== "ready"}
                  aria-pressed={i === open}
                  onClick={() => show(i)}
                  className="focus-ring rounded-card border border-ink/20 px-4 py-2 text-sm text-ink aria-pressed:border-azure aria-pressed:bg-azure/10 disabled:opacity-60"
                >
                  {photo.label}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={zoomed}
                onClick={() => setZoomed(!zoomed)}
                className="focus-ring ml-auto rounded-card border border-ink/20 px-4 py-2 text-sm text-ink"
              >
                {zoomed ? "Zoom out" : "Zoom in"}
              </button>
            </div>
            {/* Zoomed in, the box scrolls, by finger as well. */}
            <div className="mt-3 h-[60vh] overflow-auto rounded-card bg-ink/5" tabIndex={0} role="group" aria-label="Enlarged photo">
              <div className={`relative ${zoomed ? "h-[250%] w-[250%]" : "h-full w-full"}`}>
                <Image src={shown.src} alt={shown.alt} unoptimized fill sizes="100vw" className="object-contain" />
              </div>
            </div>
          </>
        )}
      </Modal>
    </section>
  );
}

function OcrBadges({ ocr }: { ocr: IdCheck["ocr"] }) {
  if (ocr.status === "no_photo") {
    return <p className="mt-3 text-sm text-ink/70">There is no ID photo. Ask for the ID card itself.</p>;
  }
  const badge = "rounded-full border px-2.5 py-1 text-xs font-medium";
  const warn = `${badge} border-amber-300 bg-amber-50 text-amber-900`;
  return (
    <div className="mt-3">
      <ul className="flex flex-wrap gap-2">
        {ocr.confidence_score !== null && (
          <li
            className={
              ocr.confidence_score < 60 ? warn : `${badge} border-emerald-300 bg-emerald-50 text-emerald-900`
            }
          >
            ID text read with {Math.round(ocr.confidence_score)}% confidence
          </li>
        )}
        {ocr.status === "not_read" && <li className={warn}>Not read automatically</li>}
        {ocr.flags.map((flag) => (
          <li key={flag} className={warn}>
            {FLAGS[flag] ?? flag.replace(/_/g, " ")}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-ink/65">
        The computer only reads the text. Whether this is the same person is your decision.
      </p>
    </div>
  );
}
