import type { ReactElement } from "react";

export function CourseBackgroundBlur({
  children,
}: Readonly<{ children: ReactElement; headerHeight: number; height: number }>) {
  return children;
}
