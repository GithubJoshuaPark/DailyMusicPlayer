import type { CSSProperties } from 'react';

/**
 * DmpEqualizer.tsx
 *
 * PR #19 — Daily Music 메인 재생 버튼 4바 미니 이퀄라이저.
 * 《Daily Bible Touch 60》 DmpPlayerCompact PR #32 · PR #33 과 같은 리듬을 그대로 옮겼다.
 *
 *  - `isPlaying === true` 일 때 메인 재생/일시정지 버튼(`play-btn`)의 `⏸` 아이콘 자리에
 *    이 4바 미니 이퀄라이저가 들어간다. `!isPlaying` 이면 기존 `▶` 아이콘 그대로.
 *  - 바: 폭 3px · 높이 24px · 갭 2.5px · rounded-full · `background: currentColor`
 *    → 버튼 글자색(`--on-accent` / 자켓 배경 `--jb-on-gold`)을 그대로 상속해
 *      라이트·다크에서 자동 고대비.
 *  - `@keyframes dmp-eq-bar` 가 `transform: scaleY(0.3 ~ 1)` = 실높이 7.2px ~ 24px 를 오간다.
 *    순수 CSS 키프레임(GPU 합성 · `will-change: transform`), JS `requestAnimationFrame` 0회.
 *  - 바마다 duration / delay(음수 = 시작 시점부터 위상 어긋남)를 달리해 자연스러운 리듬을 만든다.
 *  - `rest` 는 `prefers-reduced-motion: reduce` 에서 애니메이션을 멈추고 멈춰 설
 *    정적 균형 높이(0.4 / 0.85 / 0.55 / 0.75)다.
 *  - 버튼의 크기 · 그라디언트 · aria-label · 탭 시 Pause(일시정지 · currentTime 유지) 동작은
 *    전혀 바뀌지 않는다. 이 컴포넌트는 장식(`aria-hidden`)이므로 상태 안내는 버튼이 맡는다.
 */

export const DMP_EQUALIZER_BARS = [
  { duration: '0.9s', delay: '0s', rest: 0.4 },
  { duration: '1.1s', delay: '-0.25s', rest: 0.85 },
  { duration: '0.8s', delay: '-0.5s', rest: 0.55 },
  { duration: '1.0s', delay: '-0.15s', rest: 0.75 },
] as const;

interface DmpEqualizerProps {
  /** 추가 클래스(기본 모양은 그대로) */
  className?: string;
}

export function DmpEqualizer({ className }: DmpEqualizerProps) {
  return (
    <span
      data-dmp-equalizer="true"
      aria-hidden="true"
      className={`dmp-equalizer${className ? ` ${className}` : ''}`}
    >
      {DMP_EQUALIZER_BARS.map((bar, i) => (
        <span
          key={i}
          data-dmp-eq-bar={i}
          className="dmp-eq-bar"
          style={
            {
              '--dmp-eq-duration': bar.duration,
              '--dmp-eq-delay': bar.delay,
              '--dmp-eq-rest': String(bar.rest),
            } as CSSProperties
          }
        />
      ))}
    </span>
  );
}
