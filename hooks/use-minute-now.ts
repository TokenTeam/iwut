import { useCallback, useState } from "react";

import { useVisibleEffect } from "@/hooks/use-visible-effect";
import { getNextShanghaiMidnight, getShanghaiDateIndex } from "@/lib/date";

/**
 * 返回按分钟刷新的当前时间戳，回到前台时立即刷新一次，用于倒计时等随时间变化的 UI
 */
export function useMinuteNow(): number {
  return useClock("minute");
}

export function useShanghaiDay() {
  return useClock("day");
}

function useClock(unit: "minute" | "day") {
  const [value, setValue] = useState(() =>
    unit === "day" ? getShanghaiDateIndex(Date.now()) : Date.now(),
  );
  useVisibleEffect(
    useCallback(() => {
      let timer: ReturnType<typeof setTimeout>;
      const tick = () => {
        const now = Date.now();
        if (unit === "day") {
          setValue(getShanghaiDateIndex(now));
          timer = setTimeout(tick, getNextShanghaiMidnight(now) - now);
        } else {
          setValue(now);
          timer = setTimeout(tick, 60_000 - (now % 60_000));
        }
      };
      tick();
      return () => clearTimeout(timer);
    }, [unit]),
  );
  return value;
}
