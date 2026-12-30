import Image from "next/image";

const src = (shot: string) => `/screenshots/${shot}.png`;

/** A desktop screenshot in a plain browser window. */
export function BrowserFrame({
  shot,
  alt,
  address,
  eager = false,
}: {
  shot: string;
  alt: string;
  address: string;
  eager?: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-lp-line bg-white shadow-[0_24px_60px_-32px_rgb(17_24_39/0.35)]">
      <div className="flex h-9 items-center gap-3 border-b border-lp-line bg-lp-canvas px-3.5">
        <span aria-hidden="true" className="flex gap-1.5">
          {[0, 1, 2].map((i) => <i key={i} className="size-2.5 rounded-full bg-lp-line" />)}
        </span>
        <span className="truncate font-landing-mono text-[11px] text-lp-soft">{address}</span>
      </div>
      <Image
        src={src(shot)}
        alt={alt}
        width={2160}
        height={1350}
        sizes={eager ? "(min-width: 1024px) 960px, 100vw" : "(min-width: 1024px) 640px, 100vw"}
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : "auto"}
        className="block w-full"
      />
    </div>
  );
}

/** Phone screenshots in one plain bezel. With several, `active` is the one that shows. */
export function PhoneFrame({
  shots,
  active = 0,
  eager = false,
}: {
  shots: { shot: string; alt: string }[];
  active?: number;
  eager?: boolean;
}) {
  return (
    <div className="rounded-[2rem] bg-lp-ink p-2 shadow-[0_24px_50px_-20px_rgb(17_24_39/0.5)]">
      <div className="grid overflow-hidden rounded-[1.5rem] bg-white">
        {shots.map(({ shot, alt }, i) => (
          <Image
            key={shot}
            src={src(shot)}
            alt={alt}
            aria-hidden={i !== active}
            width={1170}
            height={1992}
            sizes="280px"
            loading={eager ? "eager" : "lazy"}
            className={`col-start-1 row-start-1 block w-full transition-opacity duration-300 ${i === active ? "opacity-100" : "opacity-0"}`}
          />
        ))}
      </div>
    </div>
  );
}
