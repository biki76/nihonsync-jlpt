"use client";

const LOOP_PATH =
  "M 140.35 174.00 L 72.48 174.00 A 54.00 54.00 0 1 1 72.48 66.00 L 80.33 66.00 A 28.08 28.08 0 0 1 100.19 74.22 L 144.44 118.47";

const CUT_POLYGON =
  "-15.00,-15.00 255.00,-15.00 255.00,144.30 84.73,144.30 168.43,228.00 -15.00,228.00";

export function BrandMark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 240 240"
      fill="none"
      aria-hidden="true"
      className={`${className} shrink-0`}
    >
      <defs>
        <clipPath id="ns-hdr-cut-l">
          <polygon points={CUT_POLYGON} />
        </clipPath>
        <clipPath id="ns-hdr-cut-r">
          <polygon points={CUT_POLYGON} />
        </clipPath>
      </defs>
      <g clipPath="url(#ns-hdr-cut-l)">
        <path
          d={LOOP_PATH}
          className="stroke-[#0F172A] dark:stroke-[#FAF8F4]"
          strokeWidth={25.92}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      <g transform="rotate(180 120 120)" clipPath="url(#ns-hdr-cut-r)">
        <path
          d={LOOP_PATH}
          stroke="#E04F33"
          strokeWidth={25.92}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}
