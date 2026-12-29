"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { preparePhoto, SENT_SIDE } from "@/lib/photo-quality";

type Choice = { src: string; advice: string | null };

/** Takes or chooses one photo, shows it, and says when it could be better. */
export default function PhotoPicker({
  id,
  label,
  hint,
  camera,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  /** The camera a phone opens: the front one for a face, the back one for a card. */
  camera: "user" | "environment";
  onChange: (file: File | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [state, setState] = useState<"idle" | "checking" | "unreadable">("idle");
  useEffect(() => () => void (choice && URL.revokeObjectURL(choice.src)), [choice]);

  async function choose(file: File | undefined) {
    if (!file) return;
    setState("checking");
    try {
      const { file: ready, advice } = await preparePhoto(file, SENT_SIDE[camera]);
      setChoice({ src: URL.createObjectURL(ready), advice });
      onChange(ready);
      setState("idle");
    } catch {
      setChoice(null);
      onChange(null);
      setState("unreadable");
    }
  }

  function remove() {
    if (input.current) input.current.value = "";
    setChoice(null);
    onChange(null);
  }

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink/80">
        {label}
      </label>
      {choice && (
        <div className="relative mb-2 aspect-[4/3] overflow-hidden rounded-card border border-ink/15 bg-ink/5">
          <Image src={choice.src} alt={`Your ${label.toLowerCase()}`} unoptimized fill sizes="50vw" className="object-contain" />
        </div>
      )}
      <input
        ref={input}
        id={id}
        type="file"
        accept="image/*"
        capture={camera}
        aria-describedby={`${id}-help`}
        onChange={(e) => choose(e.target.files?.[0])}
        className="focus-ring w-full rounded-sm border border-ink/20 bg-paper px-3.5 py-2 text-sm text-ink file:mr-3 file:rounded file:border file:border-ink/20 file:bg-paper-dim file:px-3 file:py-1 file:text-xs file:font-medium file:text-ink"
      />
      <div id={`${id}-help`} role="status" className="mt-1.5 text-sm">
        {state === "checking" ? (
          <p className="text-ink/65">Checking the photo…</p>
        ) : state === "unreadable" ? (
          <p className="text-danger">This file is not a photo we can read. Take a new one.</p>
        ) : choice?.advice ? (
          <p className="rounded-card border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
            {choice.advice} You can also keep it.
          </p>
        ) : choice ? (
          <p className="text-sage-dim">The photo looks good.</p>
        ) : (
          <p className="text-ink/65">{hint}</p>
        )}
      </div>
      {choice && (
        <button type="button" onClick={remove} className="focus-ring mt-2 rounded-sm text-sm text-ink/70 underline underline-offset-2">
          Remove photo
        </button>
      )}
    </div>
  );
}
