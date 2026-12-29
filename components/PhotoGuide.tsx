const STEPS = [
  {
    title: "Find good light",
    text: "Face a window or lamp. No flash: it shines on the card.",
    icon: (
      <>
        <circle cx="24" cy="24" r="8" />
        <path d="M24 6v5M24 37v5M6 24h5M37 24h5M11.3 11.3l3.5 3.5M33.2 33.2l3.5 3.5M36.7 11.3l-3.5 3.5M14.8 33.2l-3.5 3.5" />
      </>
    ),
  },
  {
    title: "Fill the frame",
    text: "Your whole face, or all four corners of the card.",
    icon: (
      <>
        <path d="M6 15V9h6M42 15V9h-6M6 33v6h6M42 33v6h-6" />
        <rect x="12" y="15" width="24" height="18" rx="2" />
        <circle cx="19" cy="22" r="3" />
        <path d="M14.5 29.5c1-3 8-3 9 0M27 21h6M27 26h6" />
      </>
    ),
  },
  {
    title: "Hold still and check",
    text: "Can you read the ID number yourself? Then so can the guard.",
    icon: (
      <>
        <rect x="14" y="5" width="20" height="38" rx="3" />
        <path d="M19 23l4 4 7-8M22 38h4" />
      </>
    ),
  },
];

/** Three steps to a photo that a guard can use. */
export default function PhotoGuide() {
  return (
    <ol aria-label="How to take a good photo" className="grid gap-3 sm:grid-cols-3">
      {STEPS.map(({ title, text, icon }, i) => (
        <li key={title} className="flex gap-3 rounded-card border border-ink/10 bg-paper p-3 sm:block">
          <svg
            width="40"
            height="40"
            viewBox="0 0 48 48"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="shrink-0 text-azure-dark"
          >
            {icon}
          </svg>
          <div className="sm:mt-2">
            <p className="text-sm font-medium text-ink">
              {i + 1}. {title}
            </p>
            <p className="mt-0.5 text-xs text-ink/70">{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
