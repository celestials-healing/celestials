import React from 'react';

interface WaveBackdropProps {
  variant?: 'hero' | 'flowA' | 'flowB';
  bottomColor?: string;
}

export default function WaveBackdrop({
  variant = 'flowA',
  bottomColor,
}: WaveBackdropProps) {
  const topLeftOrb =
    variant === 'hero'
      ? 'absolute top-6 right-[6%] h-[28rem] w-[28rem] rounded-full bg-[#fffaf0]/55 blur-3xl'
      : variant === 'flowA'
        ? 'absolute top-10 -left-16 h-80 w-80 rounded-full bg-[#fffaf0]/60 blur-3xl'
        : 'absolute top-10 -right-12 h-80 w-80 rounded-full bg-[#fffaf0]/60 blur-3xl';

  const bottomOrb =
    variant === 'hero'
      ? 'absolute bottom-10 -left-12 h-[26rem] w-[26rem] rounded-full bg-[#f6cf92]/35 blur-3xl'
      : variant === 'flowA'
        ? 'absolute bottom-12 -right-12 h-96 w-96 rounded-full bg-[#f6cf92]/35 blur-3xl'
        : 'absolute bottom-12 -left-12 h-96 w-96 rounded-full bg-[#f6cf92]/35 blur-3xl';

  const bottomWavePath =
    variant === 'flowA'
      ? 'M 0 56 C 340 108, 760 18, 1160 72 C 1300 90, 1385 84, 1440 66 L 1440 120 L 0 120 Z'
      : variant === 'flowB'
        ? 'M 0 78 C 380 20, 740 106, 1120 44 C 1280 18, 1380 36, 1440 58 L 1440 120 L 0 120 Z'
        : 'M 0 74 C 320 26, 700 108, 1100 50 C 1280 24, 1380 38, 1440 56 L 1440 120 L 0 120 Z';

  const crestHighlightPath =
    variant === 'flowA'
      ? 'M 0 42 C 340 94, 760 4, 1160 58 C 1300 76, 1385 70, 1440 52 L 1440 120 L 0 120 Z'
      : variant === 'flowB'
        ? 'M 0 64 C 380 6, 740 92, 1120 30 C 1280 4, 1380 22, 1440 44 L 1440 120 L 0 120 Z'
        : 'M 0 60 C 320 12, 700 94, 1100 36 C 1280 10, 1380 24, 1440 42 L 1440 120 L 0 120 Z';

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <div className={topLeftOrb} />
      <div className={bottomOrb} />

      <svg
        viewBox="0 0 1440 800"
        className="block absolute inset-0 h-full w-full"
        preserveAspectRatio="none"
      >
        {variant === 'flowA' ? (
          <>
            <path
              d="M 0 110 C 360 20, 720 210, 1140 95 C 1290 54, 1385 72, 1440 105 L 1440 800 L 0 800 Z"
              fill="#fff8ec"
              fillOpacity="0.34"
            />
            <path
              d="M 0 380 C 310 470, 680 260, 1060 390 C 1250 455, 1365 415, 1440 370 L 1440 800 L 0 800 Z"
              fill="#fdf5e9"
              fillOpacity="0.36"
            />
            <path
              d="M 0 610 C 380 540, 780 690, 1180 580 C 1310 545, 1390 560, 1440 595 L 1440 800 L 0 800 Z"
              fill="#f6cf92"
              fillOpacity="0.2"
            />
          </>
        ) : (
          <>
            <path
              d="M 0 150 C 320 230, 680 40, 1080 140 C 1260 185, 1370 155, 1440 120 L 1440 800 L 0 800 Z"
              fill="#fff8ec"
              fillOpacity="0.34"
            />
            <path
              d="M 0 370 C 340 270, 710 460, 1110 310 C 1270 250, 1375 270, 1440 315 L 1440 800 L 0 800 Z"
              fill="#fdf5e9"
              fillOpacity="0.36"
            />
            <path
              d="M 0 600 C 340 665, 760 520, 1160 625 C 1300 660, 1385 640, 1440 605 L 1440 800 L 0 800 Z"
              fill="#f6cf92"
              fillOpacity="0.2"
            />
          </>
        )}
      </svg>

      {bottomColor ? (
        <svg
          viewBox="0 0 1440 120"
          className="block absolute -bottom-px left-0 right-0 h-14 sm:h-20 md:h-28 w-full"
          preserveAspectRatio="none"
        >
          <path d={crestHighlightPath} fill="#fff8ec" fillOpacity="0.48" />
          <path d={bottomWavePath} fill={bottomColor} />
        </svg>
      ) : null}
    </div>
  );
}
