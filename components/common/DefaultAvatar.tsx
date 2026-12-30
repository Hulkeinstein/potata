type DefaultAvatarProps = {
  readonly label?: string;
  readonly className?: string;
};

export function DefaultAvatar({ label, className }: DefaultAvatarProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      <circle cx="12" cy="12" r="12" fill="#27272a" />
      <g fill="none" stroke="#d4d4d8" strokeWidth="1.6" strokeLinecap="round">
        <circle cx="12" cy="9" r="3.5" />
        <path d="M5.5 19a6.75 6.75 0 0 1 13 0" />
      </g>
    </svg>
  );
}
